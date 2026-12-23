-- Pre-onboarding security lock-down (23 Dec 2026).
-- 1) RLS on FNB alert movements and waiting bank payments.
-- 2) Company-scope audit_log, lock global admin_settings, usage events, applicant emails.
-- 3) is_platform_owner() is Johan's account only (johan@0800becool.co.za).
-- Safe to re-run. Does not rewrite historical audit rows.
-- Rollback: supabase/rollback/20261223060000_pre_onboarding_security_rollback.sql

-- ---------------------------------------------------------------------------
-- 4) Platform owner is Johan's login only. Massair CT company admin is not enough.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_platform_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
  SELECT auth.uid() IS NOT NULL
     AND (
       lower(coalesce(auth.jwt() ->> 'email', '')) = 'johan@0800becool.co.za'
       OR EXISTS (
         SELECT 1
           FROM auth.users u
          WHERE u.id = auth.uid()
            AND lower(u.email) = 'johan@0800becool.co.za'
       )
     );
$f$;
REVOKE ALL ON FUNCTION public.is_platform_owner() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Helper: bank office caller, or the backend / a trigger with no JWT.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._bank_caller_ok(p_company uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
  SELECT p_company IS NOT NULL AND (
    auth.uid() IS NULL
    OR public.is_platform_owner()
    OR public._acct_is_office(p_company)
    OR public.caller_company_id() = p_company
  );
$f$;
REVOKE ALL ON FUNCTION public._bank_caller_ok(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public._bank_caller_ok(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1) fnb_alert_movements + bank_waiting_payments
-- ---------------------------------------------------------------------------
ALTER TABLE public.fnb_alert_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_waiting_payments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.fnb_alert_movements FROM anon, authenticated, PUBLIC;
REVOKE ALL ON public.bank_waiting_payments FROM anon, authenticated, PUBLIC;
GRANT SELECT ON public.fnb_alert_movements TO authenticated;
GRANT SELECT ON public.bank_waiting_payments TO authenticated;
GRANT ALL ON public.fnb_alert_movements TO service_role;
GRANT ALL ON public.bank_waiting_payments TO service_role;

DROP POLICY IF EXISTS fnb_alert_movements_office_read ON public.fnb_alert_movements;
CREATE POLICY fnb_alert_movements_office_read ON public.fnb_alert_movements
  FOR SELECT TO authenticated
  USING (public._acct_is_office(company_id));

DROP POLICY IF EXISTS bank_waiting_payments_office_read ON public.bank_waiting_payments;
CREATE POLICY bank_waiting_payments_office_read ON public.bank_waiting_payments
  FOR SELECT TO authenticated
  USING (public._acct_is_office(company_id));

DROP POLICY IF EXISTS p4_company_scope ON public.fnb_alert_movements;
CREATE POLICY p4_company_scope ON public.fnb_alert_movements
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.p4_co_ok(company_id));

DROP POLICY IF EXISTS p4_company_scope ON public.bank_waiting_payments;
CREATE POLICY p4_company_scope ON public.bank_waiting_payments
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.p4_co_ok(company_id));

DROP POLICY IF EXISTS tech_lockdown_all ON public.fnb_alert_movements;
CREATE POLICY tech_lockdown_all ON public.fnb_alert_movements
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.is_field_tech_only(auth.uid()));

DROP POLICY IF EXISTS tech_lockdown_all ON public.bank_waiting_payments;
CREATE POLICY tech_lockdown_all ON public.bank_waiting_payments
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.is_field_tech_only(auth.uid()));

-- SECURITY DEFINER writers must still refuse a signed-in caller from another company.
CREATE OR REPLACE FUNCTION public.record_fnb_alert_movement(
  p_company uuid, p_alert_key text, p_txn_date date, p_amount numeric,
  p_account_ref text DEFAULT NULL, p_reference text DEFAULT NULL, p_subject text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_id uuid; v_line uuid; v_co uuid;
BEGIN
  IF NOT public._bank_caller_ok(p_company) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  SELECT id, bank_line_id, company_id INTO v_id, v_line, v_co
    FROM public.fnb_alert_movements WHERE alert_key = p_alert_key;
  IF v_id IS NOT NULL THEN
    IF v_co IS DISTINCT FROM p_company THEN
      RAISE EXCEPTION 'This FNB alert is already stored for another company. Massair CT and Massair Ind CC stay separate.';
    END IF;
    RETURN v_id;
  END IF;
  INSERT INTO public.fnb_alert_movements (company_id, alert_key, txn_date, amount, account_ref, reference, subject)
  VALUES (p_company, p_alert_key, p_txn_date, round(p_amount, 2), p_account_ref, p_reference, p_subject)
  ON CONFLICT (company_id, alert_key) DO UPDATE SET subject = excluded.subject
  RETURNING id, bank_line_id INTO v_id, v_line;
  IF v_line IS NULL THEN
    INSERT INTO public.bank_lines (
      company_id, account_label, txn_date, amount, description, reference, status,
      line_hash, import_batch, imported_by
    ) VALUES (
      p_company, coalesce(p_account_ref, 'FNB'), p_txn_date, round(p_amount, 2), p_subject, p_reference, 'new',
      md5(p_company::text || ':' || p_alert_key), gen_random_uuid(),
      coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
    )
    RETURNING id INTO v_line;
    UPDATE public.fnb_alert_movements SET bank_line_id = v_line WHERE id = v_id;
  END IF;
  RETURN v_id;
END $function$;
REVOKE ALL ON FUNCTION public.record_fnb_alert_movement(uuid, text, date, numeric, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_fnb_alert_movement(uuid, text, date, numeric, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ingest_fnb_alert_email(p_alert_key text, p_subject text, p_body text DEFAULT NULL::text, p_received_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  parsed jsonb;
  v_co uuid;
  v_alert uuid;
  v_line uuid;
  v_alloc jsonb;
  v_review uuid;
BEGIN
  parsed := public.parse_fnb_alert_email(p_subject, p_body);
  IF coalesce((parsed->>'ok')::boolean, false) IS NOT TRUE THEN
    v_co := public.company_for_fnb_account(parsed->>'account_ref');
    IF auth.uid() IS NOT NULL AND v_co IS NOT NULL AND NOT public._bank_caller_ok(v_co) THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    IF auth.uid() IS NOT NULL AND v_co IS NULL AND NOT public._acct_is_office(public.caller_company_id()) THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    v_review := public.store_fnb_alert_review(
      p_alert_key, p_subject, p_body, coalesce(parsed->>'reason', 'could not read alert'),
      parsed->>'account_ref', v_co, p_received_at
    );
    RETURN jsonb_build_object(
      'ok', true, 'kept_for_review', true, 'review_id', v_review,
      'reason', parsed->>'reason', 'company_id', v_co
    );
  END IF;
  v_co := public.company_for_fnb_account(parsed->>'account_ref');
  IF v_co IS NULL THEN
    IF auth.uid() IS NOT NULL AND NOT public._acct_is_office(public.caller_company_id()) THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    v_review := public.store_fnb_alert_review(
      p_alert_key, p_subject, p_body,
      'No single company owns this FNB account. Massair CT and Massair Ind CC stay separate.',
      parsed->>'account_ref', NULL, p_received_at
    );
    RETURN jsonb_build_object(
      'ok', true, 'kept_for_review', true, 'review_id', v_review,
      'reason', 'No single company owns this FNB account. Massair CT and Massair Ind CC stay separate.'
    );
  END IF;
  IF NOT public._bank_caller_ok(v_co) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  UPDATE public.fnb_alert_review SET resolved_at = now()
   WHERE alert_key = p_alert_key AND resolved_at IS NULL;
  v_alert := public.record_fnb_alert_movement(
    v_co,
    p_alert_key,
    coalesce((parsed->>'txn_date')::date, (p_received_at AT TIME ZONE 'Africa/Johannesburg')::date),
    (parsed->>'amount')::numeric,
    parsed->>'account_ref',
    parsed->>'reference',
    p_subject
  );
  SELECT bank_line_id INTO v_line FROM public.fnb_alert_movements WHERE id = v_alert;
  v_alloc := public.allocate_bank_line_if_clear(v_line);
  RETURN jsonb_build_object('ok', true, 'company_id', v_co, 'alert_id', v_alert, 'bank_line_id', v_line, 'allocation', v_alloc);
END $function$;
REVOKE ALL ON FUNCTION public.ingest_fnb_alert_email(text, text, text, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ingest_fnb_alert_email(text, text, text, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.queue_waiting_bank_payment(p_invoice_id uuid, p_amount numeric, p_payment_date date DEFAULT NULL::date, p_reference text DEFAULT NULL::text, p_bank_line_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v public.invoices%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO v FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  IF NOT public._bank_caller_ok(v.company_id) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(v.status, 'draft') <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft waits. This invoice is %', v.status;
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be greater than zero'; END IF;
  INSERT INTO public.bank_waiting_payments (company_id, invoice_id, amount, payment_date, reference, bank_line_id)
  VALUES (v.company_id, v.id, round(p_amount, 2), p_payment_date, p_reference, p_bank_line_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.allocate_waiting_bank_payments(p_invoice_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE w public.bank_waiting_payments%ROWTYPE; v public.invoices%ROWTYPE; v_pay uuid; n int := 0;
BEGIN
  SELECT * INTO v FROM public.invoices WHERE id = p_invoice_id;
  IF v.id IS NULL OR COALESCE(v.status, 'draft') IN ('draft', 'void', 'cancelled') THEN RETURN 0; END IF;
  IF NOT public._bank_caller_ok(v.company_id) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  FOR w IN
    SELECT * FROM public.bank_waiting_payments
     WHERE invoice_id = p_invoice_id AND status = 'waiting'
     ORDER BY created_at
     FOR UPDATE
  LOOP
    INSERT INTO public.payments (invoice_id, amount, method, reference, payment_date, gateway, status, company_id, bank_line_id)
    VALUES (w.invoice_id, w.amount, 'eft', w.reference, COALESCE(w.payment_date, CURRENT_DATE), 'manual', 'paid', w.company_id, w.bank_line_id)
    RETURNING id INTO v_pay;
    UPDATE public.bank_waiting_payments SET status = 'allocated', allocated_payment_id = v_pay WHERE id = w.id;
    IF w.bank_line_id IS NOT NULL THEN
      UPDATE public.bank_lines SET
        allocated_amount = round(COALESCE(allocated_amount, 0) + w.amount, 2),
        matched_payment_id = v_pay,
        created_record = true,
        status = CASE WHEN round(COALESCE(allocated_amount, 0) + w.amount, 2) >= amount - 0.01 THEN 'matched' ELSE 'new' END
      WHERE id = w.bank_line_id;
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

-- ---------------------------------------------------------------------------
-- 2a) audit_log: company admins see only their company. Null-company historical
--     rows stay visible to the platform owner and to Massair CT admins.
--     Direct client inserts are closed; SECURITY DEFINER writers still insert.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.audit_log FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_log FROM authenticated;
GRANT SELECT ON public.audit_log TO authenticated;

DROP POLICY IF EXISTS "Admins can view audit log" ON public.audit_log;
CREATE POLICY "Admins can view audit log" ON public.audit_log
  FOR SELECT TO authenticated
  USING (
    public.is_platform_owner()
    OR (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      AND company_id IS NOT NULL
      AND company_id = public.caller_company_id()
    )
    OR (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      AND company_id IS NULL
      AND public.caller_company_id() = '361bf031-9cdb-4d7f-9bde-9eb95fa4725e'::uuid
    )
  );

DROP POLICY IF EXISTS "Users can insert their own audit entries" ON public.audit_log;
DROP POLICY IF EXISTS "Authenticated users can insert audit log" ON public.audit_log;

DROP POLICY IF EXISTS p4_company_scope ON public.audit_log;
CREATE POLICY p4_company_scope ON public.audit_log
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (
    public.is_platform_owner()
    OR (company_id IS NOT NULL AND public.p4_co_ok(company_id))
    OR (
      company_id IS NULL
      AND public.caller_company_id() = '361bf031-9cdb-4d7f-9bde-9eb95fa4725e'::uuid
    )
    OR (user_id = auth.uid() AND company_id IS NOT NULL AND public.p4_co_ok(company_id))
  )
  WITH CHECK (
    public.is_platform_owner()
    OR (company_id IS NOT NULL AND public.p4_co_ok(company_id))
  );

-- ---------------------------------------------------------------------------
-- 2b) admin_settings: global keys. Writes are platform owner only.
--     Company admins may still read the three broadcast-radius keys used when
--     creating a lead. Edge functions keep reading via service_role.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.admin_settings FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.admin_settings FROM authenticated;
GRANT SELECT ON public.admin_settings TO authenticated;

DROP POLICY IF EXISTS "Admins can view settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Admins can create settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Admins can update settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Admins can delete settings" ON public.admin_settings;

CREATE POLICY "Platform owner can view settings" ON public.admin_settings
  FOR SELECT TO authenticated
  USING (public.is_platform_owner());

CREATE POLICY "Admins can view broadcast radius" ON public.admin_settings
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    AND setting_key IN ('broadcast_radius_sales', 'broadcast_radius_technical', 'broadcast_radius_default')
  );

CREATE POLICY "Platform owner can create settings" ON public.admin_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_owner());

CREATE POLICY "Platform owner can update settings" ON public.admin_settings
  FOR UPDATE TO authenticated
  USING (public.is_platform_owner())
  WITH CHECK (public.is_platform_owner());

CREATE POLICY "Platform owner can delete settings" ON public.admin_settings
  FOR DELETE TO authenticated
  USING (public.is_platform_owner());

-- ---------------------------------------------------------------------------
-- 2c) app_usage_events has no company_id. Reads are platform owner only.
--     Signed-in users may still insert their own events.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.app_usage_events FROM anon;
GRANT SELECT, INSERT ON public.app_usage_events TO authenticated;

DROP POLICY IF EXISTS "Admins can read usage events" ON public.app_usage_events;
CREATE POLICY "Platform owner can read usage events" ON public.app_usage_events
  FOR SELECT TO authenticated
  USING (public.is_platform_owner());

-- ---------------------------------------------------------------------------
-- 2d) Freelancer applicant emails: platform owner only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_applicant_email(_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT u.email::text FROM auth.users u
  JOIN public.profiles p ON p.id = u.id
  WHERE u.id = _id
    AND p.participant_type IN ('independent_sales','independent_tech')
    AND public.is_platform_owner();
$function$;
REVOKE ALL ON FUNCTION public.get_applicant_email(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_applicant_email(uuid) TO authenticated, service_role;

-- Rollback for 20261223060000_pre_onboarding_security.sql
-- Restores the live policies and function bodies as they were on 23 Dec 2026
-- before the pre-onboarding lock-down. Does not drop bank tables or audit rows.

-- Platform owner: Massair CT admin OR platform_super_admin / platform_ops.
CREATE OR REPLACE FUNCTION public.is_platform_owner()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT auth.uid() IS NOT NULL AND (
    public.p4_is_platform()
    OR (public.has_role(auth.uid(), 'admin'::app_role)
        AND public.get_user_company_id(auth.uid()) = '361bf031-9cdb-4d7f-9bde-9eb95fa4725e'::uuid))
$f$;
REVOKE ALL ON FUNCTION public.is_platform_owner() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated;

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
    AND public.has_role(auth.uid(), 'admin'::app_role);
$function$;

-- Bank tables: turn RLS off and restore the previous open grants.
DROP POLICY IF EXISTS fnb_alert_movements_office_read ON public.fnb_alert_movements;
DROP POLICY IF EXISTS p4_company_scope ON public.fnb_alert_movements;
DROP POLICY IF EXISTS tech_lockdown_all ON public.fnb_alert_movements;
DROP POLICY IF EXISTS bank_waiting_payments_office_read ON public.bank_waiting_payments;
DROP POLICY IF EXISTS p4_company_scope ON public.bank_waiting_payments;
DROP POLICY IF EXISTS tech_lockdown_all ON public.bank_waiting_payments;
ALTER TABLE public.fnb_alert_movements DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_waiting_payments DISABLE ROW LEVEL SECURITY;
GRANT ALL ON public.fnb_alert_movements TO anon, authenticated, service_role;
GRANT ALL ON public.bank_waiting_payments TO anon, authenticated, service_role;

-- Restore bank writers without the caller check (bodies from 20 Dec 2026 live defs).
CREATE OR REPLACE FUNCTION public.record_fnb_alert_movement(
  p_company uuid, p_alert_key text, p_txn_date date, p_amount numeric,
  p_account_ref text DEFAULT NULL, p_reference text DEFAULT NULL, p_subject text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_id uuid; v_line uuid; v_co uuid;
BEGIN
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

DROP FUNCTION IF EXISTS public._bank_caller_ok(uuid);

-- audit_log
DROP POLICY IF EXISTS "Admins can view audit log" ON public.audit_log;
CREATE POLICY "Admins can view audit log" ON public.audit_log
  FOR SELECT USING (has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Users can insert their own audit entries" ON public.audit_log;
CREATE POLICY "Users can insert their own audit entries" ON public.audit_log
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS p4_company_scope ON public.audit_log;
CREATE POLICY p4_company_scope ON public.audit_log
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (p4_co_ok(company_id) OR (user_id = auth.uid()))
  WITH CHECK (p4_co_ok(company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_log TO anon, authenticated;

-- admin_settings
DROP POLICY IF EXISTS "Platform owner can view settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Admins can view broadcast radius" ON public.admin_settings;
DROP POLICY IF EXISTS "Platform owner can create settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Platform owner can update settings" ON public.admin_settings;
DROP POLICY IF EXISTS "Platform owner can delete settings" ON public.admin_settings;
CREATE POLICY "Admins can view settings" ON public.admin_settings
  FOR SELECT USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can create settings" ON public.admin_settings
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can update settings" ON public.admin_settings
  FOR UPDATE USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can delete settings" ON public.admin_settings
  FOR DELETE USING (has_role(auth.uid(), 'admin'::app_role));
GRANT ALL ON public.admin_settings TO anon, authenticated;

-- app_usage_events
DROP POLICY IF EXISTS "Platform owner can read usage events" ON public.app_usage_events;
CREATE POLICY "Admins can read usage events" ON public.app_usage_events
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM user_roles
     WHERE user_roles.user_id = auth.uid() AND user_roles.role = 'admin'::app_role
  ));
GRANT ALL ON public.app_usage_events TO anon, authenticated;

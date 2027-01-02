-- ROLLBACK for 20270102094500_fnb_alert_year_from_received.sql
-- Restores parse_fnb_alert_email from 20261220233000_bank_allocate_existing_payment.sql
-- and ingest_fnb_alert_email from 20261223060000_pre_onboarding_security.sql.

DROP FUNCTION IF EXISTS public.parse_fnb_alert_email(text, text, timestamptz);
DROP FUNCTION IF EXISTS public.fnb_alert_txn_date(integer, integer, timestamptz);

CREATE OR REPLACE FUNCTION public.parse_fnb_alert_email(p_subject text, p_body text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $function$
DECLARE
  t text := concat_ws(' ', p_subject, p_body);
  v_amt numeric;
  v_sign int := 1;
  v_acct text;
  v_ref text;
  v_day text;
  v_mon text;
  v_year int := extract(year from CURRENT_DATE);
BEGIN
  v_acct := substring(t from 'a/c\.\.([0-9]{4,})');
  IF v_acct IS NULL THEN
    v_acct := substring(t from '([0-9]{6,})');
  END IF;
  IF t IS NULL OR btrim(t) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'empty alert', 'account_ref', v_acct);
  END IF;
  v_amt := NULLIF(substring(t from 'R([0-9]+(?:\.[0-9]{1,2})?)'), '')::numeric;
  IF v_amt IS NULL OR v_amt <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no amount', 'account_ref', v_acct);
  END IF;
  IF t ~* 'paid from|reserved for purchase|paid from Current|withdrawn|withdrawal' THEN
    v_sign := -1;
  ELSIF t ~* 'paid to' THEN
    v_sign := 1;
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'not a credit or debit alert', 'account_ref', v_acct);
  END IF;
  v_ref := NULLIF(btrim(substring(t from 'Ref\.([^.]+)')), '');
  v_day := substring(t from '([0-9]{1,2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)');
  v_mon := substring(t from '[0-9]{1,2}(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)');
  RETURN jsonb_build_object(
    'ok', true,
    'amount', round(v_amt * v_sign, 2),
    'account_ref', v_acct,
    'reference', v_ref,
    'txn_date', CASE
      WHEN v_day IS NULL OR v_mon IS NULL THEN CURRENT_DATE
      ELSE make_date(v_year,
        CASE v_mon WHEN 'Jan' THEN 1 WHEN 'Feb' THEN 2 WHEN 'Mar' THEN 3 WHEN 'Apr' THEN 4 WHEN 'May' THEN 5 WHEN 'Jun' THEN 6
                   WHEN 'Jul' THEN 7 WHEN 'Aug' THEN 8 WHEN 'Sep' THEN 9 WHEN 'Oct' THEN 10 WHEN 'Nov' THEN 11 ELSE 12 END,
        v_day::int)
    END,
    'subject', p_subject
  );
END $function$;
REVOKE ALL ON FUNCTION public.parse_fnb_alert_email(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.parse_fnb_alert_email(text, text) TO authenticated, service_role;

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

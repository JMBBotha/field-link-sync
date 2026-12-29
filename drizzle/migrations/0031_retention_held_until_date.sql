-- Retention-only leftovers stay held until the expected retention date.
-- reminder_due and the daily follow-up sweep skip a holdback whose date has not passed.
-- Housekeeping completed_unpaid follows the same rule: held retention is not an unpaid hole.
-- Preview only until applied. Rollback: supabase/rollback/20261229080000_retention_held_until_date_rollback.sql

CREATE OR REPLACE FUNCTION public._inv_retention_date(p_invoice uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    i.expected_retention_date,
    (SELECT pe.expected_on FROM public.pay_expect_invoice pe WHERE pe.invoice_id = i.id AND pe.part = 'retention' LIMIT 1),
    i.expected_final_date,
    CASE WHEN i.due_date_source = 'manual' THEN i.due_date END
  )
  FROM public.invoices i
  WHERE i.id = p_invoice
$$;

CREATE OR REPLACE FUNCTION public._inv_retention_waiting(p_invoice uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Johannesburg')::date;
  v_date date;
BEGIN
  IF NOT public._inv_retention_only(p_invoice) THEN
    RETURN false;
  END IF;
  v_date := public._inv_retention_date(p_invoice);
  -- No date, today, or a future date: still held. Chase only after the date has passed.
  RETURN v_date IS NULL OR v_date >= v_today;
END $$;

REVOKE ALL ON FUNCTION public._inv_retention_date(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._inv_retention_waiting(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._inv_retention_date(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._inv_retention_waiting(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.invoice_balance_info(p_invoice uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); i public.invoices; j public.jobs; v_paid numeric; v_dep_paid_at date; v_done date; v_eff date; v_bal numeric;
  v_today date := (now() at time zone 'Africa/Johannesburg')::date; v_admin boolean; v_rep boolean; v_f public.payment_followups; t record;
BEGIN
  if v_uid is null then return null; end if;
  select * into i from public.invoices where id = p_invoice;
  if i.id is null or i.company_id is distinct from public.get_user_company_id(v_uid) or public.is_field_tech_only(v_uid) then return null; end if;
  v_rep := public.is_sales_rep(v_uid);
  if v_rep and not coalesce(public.rep_can_see_invoice(v_uid, p_invoice), false) then return null; end if;
  v_admin := coalesce(public.is_company_owner(v_uid, i.company_id), false) or public.has_role(v_uid, 'admin')
             or exists (select 1 from company_members where user_id = v_uid and company_id = i.company_id and role = 'admin');
  select * into j from public.jobs where id = public._inv_install_job(p_invoice);
  select coalesce(sum(amount),0) into v_paid from public.payments where invoice_id = p_invoice and status in ('paid','succeeded','completed');
  select (min(coalesce(payment_date::timestamptz, created_at)) at time zone 'Africa/Johannesburg')::date into v_dep_paid_at
    from public.payments where invoice_id = p_invoice and status in ('paid','succeeded','completed');
  v_done := public._inv_job_done(p_invoice); v_eff := public._inv_due_eff(p_invoice);
  v_bal := greatest(round(coalesce(i.grand_total,0) - v_paid, 2), 0);
  select * into t from public._inv_terms(p_invoice);
  select * into v_f from public.payment_followups f where f.invoice_id = p_invoice and f.status in ('pending','approved') order by created_at desc limit 1;
  return jsonb_build_object(
    'invoice_id', i.id, 'invoice_number', i.invoice_number, 'status', i.status, 'total', i.grand_total,
    'is_balance', coalesce(i.deposit_amount,0) > 0 and coalesce(i.deposit_type,'') <> 'deposit_invoice',
    'deposit_amount', coalesce(i.deposit_amount,0), 'deposit_paid', least(v_paid, coalesce(i.deposit_amount,0)),
    'deposit_paid_at', case when v_paid > 0 then v_dep_paid_at end, 'paid_total', v_paid, 'balance', v_bal,
    'job_id', j.id, 'job_status', j.status, 'install_at', j.scheduled_for, 'job_done', v_done,
    'due', v_eff, 'due_manual', i.due_date_manual, 'waiting', v_eff is null, 'stored_due', i.due_date,
    'days', case when v_eff is not null then v_today - v_eff end,
    'terms_basis', t.basis, 'terms_days', t.days,
    'reminder_due', v_bal > 0 and v_done is not null and v_today - v_done >= 2
      and lower(coalesce(i.status,'')) not in ('paid','void','cancelled')
      and not public._inv_retention_waiting(p_invoice),
    'followup_id', v_f.id, 'followup_status', v_f.status, 'followup_step', v_f.step,
    'can_edit_install', v_admin or public.has_role(v_uid,'dispatcher') or v_rep, 'can_edit_due', v_admin or v_rep, 'is_admin', v_admin);
END $$;

CREATE OR REPLACE FUNCTION public.process_invoice_followups() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r record; v_today date := (now() at time zone 'Africa/Johannesburg')::date; v_days int; v_step text; v_due numeric; v_dd date; v_id uuid; n int := 0;
  v_users uuid[]; v_name text; v_bal boolean;
BEGIN
  FOR r IN SELECT i.*, c.name AS company_name, public._inv_due_eff(i.id) AS eff_due FROM public.invoices i JOIN public.companies c ON c.id = i.company_id
    WHERE coalesce(i.notes,'') NOT LIKE 'DEPOSIT%' AND coalesce(i.deposit_type,'') <> 'deposit_invoice'
      AND lower(coalesce(i.status,'')) NOT IN ('paid','draft','cancelled','void','archived') LOOP
    IF public._inv_retention_waiting(r.id) THEN CONTINUE; END IF;
    v_dd := r.eff_due;
    IF v_dd IS NULL OR v_dd > v_today + 14 OR v_dd <= v_today - 120 THEN CONTINUE; END IF;
    IF NOT public._pf_invoice_sent(r.sent_at, r.sent_method, r.status) THEN CONTINUE; END IF;
    v_days := v_today - v_dd;
    v_bal := coalesce(r.deposit_amount,0) > 0 AND NOT r.due_date_manual;
    IF v_bal THEN
      v_step := CASE WHEN v_days < 2 THEN NULL WHEN v_days < 7 THEN 'plus2' ELSE public._inv_step(r.company_id, v_days) END;
    ELSE
      v_step := public._inv_step(r.company_id, v_days);
    END IF;
    IF v_step IS NULL THEN CONTINUE; END IF;
    v_due := public._pf_amount_due(r.id);
    IF v_due <= 0 THEN CONTINUE; END IF;
    v_name := coalesce(nullif(btrim(r.customer_name),''), r.invoice_number, 'Client');
    v_users := public._hb_admins(r.company_id) || ARRAY[public._inv_rep(r.id)];
    IF v_step <> 'plus14' AND NOT EXISTS (SELECT 1 FROM public.payment_followups f WHERE f.invoice_id = r.id AND f.step = v_step) THEN
      UPDATE public.payment_followups SET status = 'cancelled', decision_note = 'superseded by a later step' WHERE invoice_id = r.id AND status = 'pending';
      INSERT INTO public.payment_followups (company_id, invoice_id, customer_id, customer_name, customer_phone, invoice_number, amount_due, due_date, days_late, stage, step, channel, subject, proposed_message)
        VALUES (r.company_id, r.id, r.customer_id, r.customer_name, r.customer_phone, r.invoice_number, v_due, v_dd, v_days,
          CASE v_step WHEN 'pre' THEN -3 WHEN 'due' THEN 0 WHEN 'plus2' THEN 2 WHEN 'plus3' THEN 3 ELSE 7 END, v_step, 'email',
          public._inv_subject(v_step, r.invoice_number), public._inv_message(v_step, r.customer_name, r.invoice_number, v_due, v_dd, r.company_name))
        ON CONFLICT DO NOTHING RETURNING id INTO v_id;
      IF v_id IS NOT NULL THEN n := n + 1; END IF;
    END IF;
    PERFORM public._hb_nudge(r.company_id, 'invoice', r.id, 'inv_'||v_step, 1,
      CASE WHEN v_step IN ('plus14','plus2') THEN public._hb_admins(r.company_id) ELSE v_users END,
      CASE v_step WHEN 'pre' THEN 'Invoice due soon' WHEN 'due' THEN 'Invoice due today' WHEN 'plus2' THEN 'Balance unpaid after completion'
        WHEN 'plus3' THEN 'Call about overdue invoice' WHEN 'plus7' THEN 'Invoice a week overdue' ELSE 'Owner: phone the client' END,
      CASE v_step WHEN 'pre' THEN v_name||' · R'||to_char(v_due,'FM999G999G990')||' due '||to_char(v_dd,'DD Mon')||'. Review the friendly reminder.'
        WHEN 'due' THEN v_name||' · R'||to_char(v_due,'FM999G999G990')||' due today. Review the reminder.'
        WHEN 'plus2' THEN v_name||' · R'||to_char(v_due,'FM999G999G990')||' still unpaid '||v_days||' days after the job was completed ('||to_char(v_dd,'DD Mon')||'). Preview and send the payment reminder.'
        WHEN 'plus3' THEN v_name||' · R'||to_char(v_due,'FM999G999G990')||' '||v_days||' days late. Phone the client and review the reminder.'
        WHEN 'plus7' THEN v_name||' · R'||to_char(v_due,'FM999G999G990')||' '||v_days||' days late. Review the urgent reminder.'
        ELSE v_name||' · R'||to_char(v_due,'FM999G999G990')||' '||v_days||' days late. Please phone the client personally.' END);
  END LOOP;
  RETURN n;
END $function$;

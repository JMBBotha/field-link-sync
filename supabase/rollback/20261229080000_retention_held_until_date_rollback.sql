-- ROLLBACK for 20261229080000_retention_held_until_date.sql
-- Restores invoice_balance_info and process_invoice_followups from 20261031100000_balance_due_on_completion.sql.

create or replace function public.invoice_balance_info(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); i public.invoices; j public.jobs; v_paid numeric; v_dep_paid_at date; v_done date; v_eff date; v_bal numeric;
  v_today date := (now() at time zone 'Africa/Johannesburg')::date; v_admin boolean; v_rep boolean; v_f public.payment_followups; t record;
begin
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
    'reminder_due', v_bal > 0 and v_done is not null and v_today - v_done >= 2 and lower(coalesce(i.status,'')) not in ('paid','void','cancelled'),
    'followup_id', v_f.id, 'followup_status', v_f.status, 'followup_step', v_f.step,
    'can_edit_install', v_admin or public.has_role(v_uid,'dispatcher') or v_rep, 'can_edit_due', v_admin or v_rep, 'is_admin', v_admin);
end $$;

create or replace function public.process_invoice_followups() returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare r record; v_today date := (now() at time zone 'Africa/Johannesburg')::date; v_days int; v_step text; v_due numeric; v_dd date; v_id uuid; n int := 0;
  v_users uuid[]; v_name text; v_bal boolean;
begin
  for r in select i.*, c.name as company_name, public._inv_due_eff(i.id) as eff_due from public.invoices i join public.companies c on c.id = i.company_id
    where coalesce(i.notes,'') not like 'DEPOSIT%' and coalesce(i.deposit_type,'') <> 'deposit_invoice'
      and lower(coalesce(i.status,'')) not in ('paid','draft','cancelled','void','archived') loop
    v_dd := r.eff_due;
    if v_dd is null or v_dd > v_today + 14 or v_dd <= v_today - 120 then continue; end if;
    if not public._pf_invoice_sent(r.sent_at, r.sent_method, r.status) then continue; end if;
    v_days := v_today - v_dd;
    v_bal := coalesce(r.deposit_amount,0) > 0 and not r.due_date_manual;
    if v_bal then
      v_step := case when v_days < 2 then null when v_days < 7 then 'plus2' else public._inv_step(r.company_id, v_days) end;
    else
      v_step := public._inv_step(r.company_id, v_days);
    end if;
    if v_step is null then continue; end if;
    v_due := public._pf_amount_due(r.id);
    if v_due <= 0 then continue; end if;
    v_name := coalesce(nullif(btrim(r.customer_name),''), r.invoice_number, 'Client');
    v_users := public._hb_admins(r.company_id) || array[public._inv_rep(r.id)];
    if v_step <> 'plus14' and not exists (select 1 from public.payment_followups f where f.invoice_id = r.id and f.step = v_step) then
      update public.payment_followups set status = 'cancelled', decision_note = 'superseded by a later step' where invoice_id = r.id and status = 'pending';
      insert into public.payment_followups (company_id, invoice_id, customer_id, customer_name, customer_phone, invoice_number, amount_due, due_date, days_late, stage, step, channel, subject, proposed_message)
        values (r.company_id, r.id, r.customer_id, r.customer_name, r.customer_phone, r.invoice_number, v_due, v_dd, v_days,
          case v_step when 'pre' then -3 when 'due' then 0 when 'plus2' then 2 when 'plus3' then 3 else 7 end, v_step, 'email',
          public._inv_subject(v_step, r.invoice_number), public._inv_message(v_step, r.customer_name, r.invoice_number, v_due, v_dd, r.company_name))
        on conflict do nothing returning id into v_id;
      if v_id is not null then n := n + 1; end if;
    end if;
    perform public._hb_nudge(r.company_id, 'invoice', r.id, 'inv_'||v_step, 1,
      case when v_step in ('plus14','plus2') then public._hb_admins(r.company_id) else v_users end,
      case v_step when 'pre' then 'Invoice due soon' when 'due' then 'Invoice due today' when 'plus2' then 'Balance unpaid after completion'
        when 'plus3' then 'Call about overdue invoice' when 'plus7' then 'Invoice a week overdue' else 'Owner: phone the client' end,
      case v_step when 'pre' then v_name||' · R'||to_char(v_due,'FM999G999G990')||' due '||to_char(v_dd,'DD Mon')||'. Review the friendly reminder.'
        when 'due' then v_name||' · R'||to_char(v_due,'FM999G999G990')||' due today. Review the reminder.'
        when 'plus2' then v_name||' · R'||to_char(v_due,'FM999G999G990')||' still unpaid '||v_days||' days after the job was completed ('||to_char(v_dd,'DD Mon')||'). Preview and send the payment reminder.'
        when 'plus3' then v_name||' · R'||to_char(v_due,'FM999G999G990')||' '||v_days||' days late. Phone the client and review the reminder.'
        when 'plus7' then v_name||' · R'||to_char(v_due,'FM999G999G990')||' '||v_days||' days late. Review the urgent reminder.'
        else v_name||' · R'||to_char(v_due,'FM999G999G990')||' '||v_days||' days late. Please phone the client personally.' end);
  end loop;
  return n;
end $function$;

DROP FUNCTION IF EXISTS public._inv_retention_waiting(uuid);
DROP FUNCTION IF EXISTS public._inv_retention_date(uuid);

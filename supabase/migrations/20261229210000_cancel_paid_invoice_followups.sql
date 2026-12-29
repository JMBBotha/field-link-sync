-- Cancel pending/approved payment reminder drafts when the invoice is paid, void,
-- cancelled, archived, or has nothing left due. Preview only until applied.
-- Apply this file separately; do not treat a preview deploy as having run it.
-- Rollback: supabase/rollback/20261229210000_cancel_paid_invoice_followups_rollback.sql
--
-- No client emails are sent. Existing declined rows (WildePaardeJacht 0010024,
-- Raymond Kark 0010020) are left as they are. Remaining pending/approved drafts
-- for settled invoices are cancelled the next time process_invoice_followups runs,
-- or immediately when a payment or invoice status/amount change fires the triggers.
--
-- Manual check after apply (read-only, then one dry sweep that sends nothing):
--   SELECT f.id, f.company_id, f.invoice_number, f.status, i.status AS invoice_status,
--          public._pf_amount_due(f.invoice_id) AS amount_due
--     FROM public.payment_followups f
--     JOIN public.invoices i ON i.id = f.invoice_id AND i.company_id = f.company_id
--    WHERE f.status IN ('pending','approved')
--      AND (lower(coalesce(i.status,'')) IN ('paid','void','cancelled','archived')
--           OR i.archived_at IS NOT NULL
--           OR public._pf_amount_due(f.invoice_id) <= 0);
--   -- Expect zero rows after: SELECT public.process_invoice_followups();
--   -- That sweep only writes payment_followups / internal nudges; it does not email clients.

CREATE OR REPLACE FUNCTION public._pf_invoice_settled(p_invoice uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT lower(coalesce(i.status, '')) IN ('paid', 'void', 'cancelled', 'archived')
        OR i.archived_at IS NOT NULL
        OR coalesce(public._pf_amount_due(i.id), 0) <= 0
      FROM public.invoices i
     WHERE i.id = p_invoice
  ), true)
$$;

-- Cancel open drafts for one invoice, or every settled invoice when p_invoice is null.
-- Always matches payment_followups.company_id to invoices.company_id so Massair CT
-- and Massair Ind CC never cancel each other's rows.
CREATE OR REPLACE FUNCTION public._pf_cancel_settled_followups(p_invoice uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE n int := 0;
BEGIN
  UPDATE public.payment_followups f
     SET status = 'cancelled',
         decision_note = 'invoice paid or void'
    FROM public.invoices i
   WHERE f.invoice_id = i.id
     AND f.company_id IS NOT DISTINCT FROM i.company_id
     AND f.status IN ('pending', 'approved')
     AND (p_invoice IS NULL OR f.invoice_id = p_invoice)
     AND (
       lower(coalesce(i.status, '')) IN ('paid', 'void', 'cancelled', 'archived')
       OR i.archived_at IS NOT NULL
       OR public._pf_amount_due(i.id) <= 0
     );
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public._pf_invoice_settled(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._pf_cancel_settled_followups(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._pf_invoice_settled(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public._pf_cancel_settled_followups(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public._pf_trg_cancel_on_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.invoice_id IS NOT NULL THEN
      PERFORM public._pf_cancel_settled_followups(OLD.invoice_id);
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.invoice_id IS NOT NULL THEN
    PERFORM public._pf_cancel_settled_followups(NEW.invoice_id);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.invoice_id IS DISTINCT FROM NEW.invoice_id AND OLD.invoice_id IS NOT NULL THEN
    PERFORM public._pf_cancel_settled_followups(OLD.invoice_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._pf_trg_cancel_on_invoice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._pf_cancel_settled_followups(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._pf_trg_cancel_on_payment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._pf_trg_cancel_on_invoice() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_pf_cancel_on_payment ON public.payments;
CREATE TRIGGER trg_pf_cancel_on_payment
  AFTER INSERT OR UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public._pf_trg_cancel_on_payment();

DROP TRIGGER IF EXISTS trg_pf_cancel_on_invoice ON public.invoices;
CREATE TRIGGER trg_pf_cancel_on_invoice
  AFTER UPDATE OF status, grand_total, archived_at ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public._pf_trg_cancel_on_invoice();

-- Latest body from 20261229080000_retention_held_until_date.sql, with a settled-draft
-- cancel at the start. Retention hold and stages -3, 0, 2, 3, 7, 14 are unchanged.
CREATE OR REPLACE FUNCTION public.process_invoice_followups() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r record; v_today date := (now() at time zone 'Africa/Johannesburg')::date; v_days int; v_step text; v_due numeric; v_dd date; v_id uuid; n int := 0;
  v_users uuid[]; v_name text; v_bal boolean;
BEGIN
  PERFORM public._pf_cancel_settled_followups(NULL);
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

-- Latest pf_decide from 20261020130000_invoice_followups.sql. Approving a draft whose
-- invoice is paid, void, cancelled, archived, or has nothing due cancels it and returns
-- a clear refusal. The cancel is returned (not raised) so the UPDATE is kept: an
-- exception would roll the cancel back with the rest of the statement.
CREATE OR REPLACE FUNCTION public.pf_decide(p_id uuid, p_approve boolean, p_message text default null, p_note text default null, p_subject text default null)
returns text language plpgsql security definer set search_path = public as $$
declare f public.payment_followups; inv public.invoices; v_msg text; v_sub text;
begin
  select * into f from public.payment_followups where id = p_id for update;
  if not found or not public._pf_owner(f.company_id) then raise exception 'Only the company owner can approve follow-ups' using errcode = '42501'; end if;
  if f.status <> 'pending' then raise exception 'Already %', f.status; end if;
  if p_approve then
    select * into inv from public.invoices where id = f.invoice_id;
    if inv.id is null
       or inv.company_id is distinct from f.company_id
       or public._pf_invoice_settled(f.invoice_id) then
      update public.payment_followups
         set status = 'cancelled', decision_note = 'invoice paid or void',
             decided_by = auth.uid(), decided_at = now()
       where id = f.id and status = 'pending' and company_id = f.company_id;
      return 'This invoice is paid or void, so this reminder was cancelled.';
    end if;
  end if;
  v_msg := coalesce(nullif(btrim(p_message),''), f.proposed_message);
  v_sub := coalesce(nullif(btrim(p_subject),''), f.subject, 'Invoice '||coalesce(f.invoice_number,''));
  if p_approve and (not public._pf_tone_ok(v_msg) or not public._pf_tone_ok(v_sub)) then raise exception 'Please keep the message friendly: no legal, penalty or blacklist wording.'; end if;
  update public.payment_followups set status = case when p_approve then 'approved' else 'declined' end,
    approved_message = case when p_approve then v_msg end, subject = case when p_approve then v_sub else subject end,
    proposed_message = case when p_approve then proposed_message else v_msg end,
    decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_id;
  return case when p_approve then 'approved' else 'declined' end;
end $$;
grant execute on function public.pf_decide(uuid, boolean, text, text, text) to authenticated;

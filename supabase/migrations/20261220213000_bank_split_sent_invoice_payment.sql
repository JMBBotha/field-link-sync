-- A combined client receipt can pay more than one invoice.
-- When a clear payment is received against a draft, the invoice is marked sent with no client email and the payment is booked at once.
-- FNB alert emails live in Gmail (inContact@fnb.co.za). Field Lynk does not read that mailbox. This file can store an alert once it is written in.
-- Nothing in this file inserts the missing Cape Estates payments or schedules a production job.
-- Rollback: supabase/rollback/20261220213000_bank_split_sent_invoice_payment_rollback.sql

ALTER TABLE public.bank_lines ADD COLUMN IF NOT EXISTS allocated_amount numeric NOT NULL DEFAULT 0;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS bank_line_id uuid REFERENCES public.bank_lines(id) ON DELETE SET NULL;

UPDATE public.bank_lines
   SET allocated_amount = amount
 WHERE status = 'matched' AND matched_payment_id IS NOT NULL AND allocated_amount = 0;

CREATE OR REPLACE FUNCTION public._bank_line_remaining(p_line public.bank_lines)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT round(coalesce(p_line.amount, 0) - coalesce(p_line.allocated_amount, 0), 2)
$$;


CREATE OR REPLACE FUNCTION public.mark_draft_invoice_sent_no_email(p_invoice uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_prev text;
BEGIN
  v_prev := current_setting('app.invoice_skip_email', true);
  PERFORM set_config('app.invoice_skip_email', 'on', true);
  UPDATE public.invoices
     SET status = 'sent',
         sent_method = 'external',
         sent_channel = 'other',
         sent_note = 'marked sent because a payment was received',
         sent_at = coalesce(sent_at, now()),
         updated_at = now()
   WHERE id = p_invoice AND coalesce(status, 'draft') = 'draft';
  PERFORM set_config('app.invoice_skip_email', coalesce(v_prev, ''), true);
END $function$;

CREATE TABLE IF NOT EXISTS public.fnb_alert_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  alert_key text NOT NULL,
  txn_date date NOT NULL,
  amount numeric NOT NULL,
  account_ref text,
  reference text,
  subject text,
  bank_line_id uuid REFERENCES public.bank_lines(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, alert_key)
);

-- Stores one FNB alert that was already seen. Field Lynk does not read the Gmail mailbox itself.
CREATE OR REPLACE FUNCTION public.record_fnb_alert_movement(
  p_company uuid, p_alert_key text, p_txn_date date, p_amount numeric,
  p_account_ref text DEFAULT NULL, p_reference text DEFAULT NULL, p_subject text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_id uuid; v_line uuid;
BEGIN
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

CREATE OR REPLACE FUNCTION public.walda_record_payment(p_invoice_id uuid, p_amount numeric, p_method text DEFAULT 'eft', p_reference text DEFAULT NULL,
  p_payment_date date DEFAULT CURRENT_DATE, p_bank_line_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE co uuid := public._walda_co(); v public.invoices%ROWTYPE; l public.bank_lines%ROWTYPE; v_out numeric; v_amt numeric := p_amount; v_id uuid; v_left numeric;
BEGIN
  SELECT * INTO v FROM invoices WHERE id=p_invoice_id FOR UPDATE;
  IF v.id IS NULL OR v.company_id IS DISTINCT FROM co THEN RAISE EXCEPTION 'not allowed' USING ERRCODE='42501'; END IF;
  IF coalesce(v.status,'draft') IN ('void','cancelled') THEN RAISE EXCEPTION 'Invoice % is %', v.invoice_number, coalesce(v.status,'draft'); END IF;
  -- A clear payment on a draft marks that invoice sent, with no client email, then books the payment.
  IF coalesce(v.status,'draft') = 'draft' THEN
    PERFORM public.mark_draft_invoice_sent_no_email(v.id);
    SELECT * INTO v FROM invoices WHERE id = p_invoice_id;
  END IF;
  IF p_bank_line_id IS NOT NULL THEN
    SELECT * INTO l FROM bank_lines WHERE id=p_bank_line_id AND company_id=co FOR UPDATE;
    IF l.id IS NULL THEN RAISE EXCEPTION 'Bank line not found'; END IF;
    IF l.status NOT IN ('new') THEN RAISE EXCEPTION 'This bank line is already %', l.status; END IF;
    IF l.amount <= 0 THEN RAISE EXCEPTION 'Only money in can pay an invoice'; END IF;
    v_left := public._bank_line_remaining(l);
    -- Keep the caller's slice. A combined receipt must not be forced onto one invoice in full.
    IF v_amt IS NULL OR v_amt <= 0 THEN v_amt := v_left; END IF;
    IF v_amt > v_left + 0.01 THEN RAISE EXCEPTION 'Amount R% is more than the R% still unmatched on this bank line', v_amt, v_left; END IF;
  END IF;
  IF v_amt IS NULL OR v_amt <= 0 THEN RAISE EXCEPTION 'Payment amount must be greater than zero'; END IF;
  IF coalesce(p_method,'eft') NOT IN ('cash','eft','card','other') THEN RAISE EXCEPTION 'method must be cash, eft, card or other'; END IF;
  v_out := round(coalesce(v.grand_total,0) - coalesce((SELECT sum(amount) FROM payments WHERE invoice_id=v.id AND status IN ('paid','succeeded','completed')),0) - public.invoice_amount_credited(v.id), 2);
  IF v_amt > v_out + 0.01 THEN RAISE EXCEPTION 'Amount R% is more than the R% outstanding on %', v_amt, v_out, v.invoice_number; END IF;
  INSERT INTO payments(invoice_id, amount, method, reference, payment_date, gateway, status, company_id, created_by, bank_line_id)
  VALUES (v.id, v_amt, coalesce(p_method,'eft'), left(coalesce(p_reference, concat_ws(' ','Bank',l.reference,l.description)),200),
          coalesce(l.txn_date, p_payment_date, CURRENT_DATE), 'manual', 'paid', co, auth.uid(), l.id) RETURNING id INTO v_id;
  IF l.id IS NOT NULL THEN
    UPDATE bank_lines SET
      allocated_amount = round(coalesce(allocated_amount,0) + v_amt, 2),
      matched_payment_id = v_id,
      created_record = true,
      matched_by = auth.uid(),
      matched_at = now(),
      note = coalesce(note,'WALDA'),
      status = CASE WHEN round(coalesce(allocated_amount,0) + v_amt, 2) >= amount - 0.01 THEN 'matched' ELSE 'new' END
    WHERE id=l.id;
  END IF;
  PERFORM public._bot_audit(co, 'payment_record', 'payments', v_id, NULL,
    jsonb_build_object('invoice_id',v.id,'invoice_number',v.invoice_number,'amount',v_amt,'bank_line_id',l.id,'outstanding_before',v_out));
  RETURN jsonb_build_object('payment_id', v_id, 'amount', v_amt, 'outstanding_after', v_out - v_amt);
END $$;

CREATE OR REPLACE FUNCTION public.bank_match_suggestions(p_line uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE; v_text text; r jsonb; v_left numeric;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Line not found'; END IF;
  PERFORM public._acct_office_check(l.company_id);
  v_text := public._bank_norm(concat_ws(' ', l.description, l.reference));
  v_left := public._bank_line_remaining(l);
  IF l.amount > 0 THEN
    WITH inv AS (
      SELECT i.id, i.invoice_number, i.customer_name, i.grand_total, i.issue_date, i.due_date,
             ROUND(COALESCE(i.grand_total, 0) - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
                   - public.invoice_amount_credited(i.id), 2) outstanding
        FROM public.invoices i
       WHERE i.company_id = l.company_id AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled')
    ), cand AS (
      SELECT 'invoice' kind, inv.id target, inv.invoice_number label, inv.customer_name who, inv.outstanding amount, inv.issue_date dt,
             (CASE WHEN ABS(inv.outstanding - v_left) < 0.01 THEN 50 WHEN ABS(COALESCE(inv.grand_total, 0) - v_left) < 0.01 THEN 25 ELSE 0 END
              + CASE WHEN inv.outstanding <= v_left + 0.01 AND inv.outstanding > 0.005 THEN 20 ELSE 0 END
              + CASE WHEN length(public._bank_norm(inv.invoice_number)) >= 3 AND (v_text LIKE '%' || public._bank_norm(inv.invoice_number) || '%'
                       OR (regexp_replace(inv.invoice_number, '\D', '', 'g') <> '' AND v_text ~ ('(INV|INVOICE)0*' || ltrim(regexp_replace(inv.invoice_number, '\D', '', 'g'), '0') || '(?![0-9])'))) THEN 40 ELSE 0 END
              + CASE WHEN length(public._bank_norm(inv.customer_name)) >= 4 AND v_text LIKE '%' || public._bank_norm(inv.customer_name) || '%' THEN 25 ELSE 0 END
              + CASE WHEN v_text LIKE '%cape%' AND public._bank_norm(inv.customer_name) LIKE '%cape%' THEN 25 ELSE 0 END
              + CASE WHEN ABS(COALESCE(inv.due_date, inv.issue_date) - l.txn_date) <= 21 OR ABS(inv.issue_date - l.txn_date) <= 21 THEN 10 ELSE 0 END) score
        FROM inv WHERE inv.outstanding > 0.005
      UNION ALL
      SELECT 'payment', p.id, i.invoice_number, i.customer_name, p.amount, p.payment_date,
             50 + CASE WHEN ABS(p.payment_date - l.txn_date) <= 5 THEN 30 ELSE 0 END
               + CASE WHEN v_text LIKE '%' || public._bank_norm(i.invoice_number) || '%' THEN 20 ELSE 0 END
        FROM public.payments p JOIN public.invoices i ON i.id = p.invoice_id
       WHERE i.company_id = l.company_id AND p.status IN ('paid','succeeded','completed') AND ABS(p.amount - l.amount) < 0.01
         AND ABS(p.payment_date - l.txn_date) <= 5
         AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_payment_id = p.id)
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.score DESC, c.dt DESC NULLS LAST), '[]'::jsonb) INTO r
      FROM (SELECT * FROM cand WHERE score >= 40 ORDER BY score DESC LIMIT 8) c;
  ELSE
    SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.score DESC), '[]'::jsonb) INTO r FROM (
      SELECT 'expense' kind, e.id target, COALESCE(e.supplier_name, e.description, e.category) label, e.category who, e.amount_incl amount, e.expense_date dt,
             50 + CASE WHEN ABS(e.expense_date - l.txn_date) <= 5 THEN 30 ELSE 0 END
               + CASE WHEN length(public._bank_norm(e.reference)) >= 3 AND v_text LIKE '%' || public._bank_norm(e.reference) || '%' THEN 20 ELSE 0 END score
        FROM public.expenses e
       WHERE e.company_id = l.company_id AND e.status = 'active' AND ABS(e.amount_incl + l.amount) < 0.01
         AND ABS(e.expense_date - l.txn_date) <= 5
         AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_expense_id = e.id)
       ORDER BY 7 DESC LIMIT 8) c;
  END IF;
  RETURN r;
END $function$;

DROP FUNCTION IF EXISTS public.confirm_bank_line(uuid, text, uuid, text, boolean, text);
CREATE OR REPLACE FUNCTION public.confirm_bank_line(p_line uuid, p_kind text, p_target uuid DEFAULT NULL, p_category text DEFAULT 'other', p_vat_claimable boolean DEFAULT true, p_note text DEFAULT NULL, p_amount numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE; v_id uuid; v_out numeric; v_inv record; v_left numeric; v_amt numeric;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Line not found'; END IF;
  -- A scheduled tick has no signed-in user. Office staff still have to pass the office check.
  IF auth.uid() IS NOT NULL THEN
    PERFORM public._acct_office_check(l.company_id);
  END IF;
  IF l.status <> 'new' THEN RAISE EXCEPTION 'This bank line is already %', l.status USING ERRCODE = '23505'; END IF;
  v_left := public._bank_line_remaining(l);

  IF p_kind = 'invoice' THEN
    IF l.amount <= 0 THEN RAISE EXCEPTION 'Only money in can pay an invoice'; END IF;
    SELECT * INTO v_inv FROM public.invoices WHERE id = p_target AND company_id = l.company_id FOR UPDATE;
    IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invoice not found'; END IF;
    IF COALESCE(v_inv.status, 'draft') IN ('void', 'cancelled') THEN RAISE EXCEPTION 'Invoice is %', v_inv.status; END IF;
    IF COALESCE(v_inv.status, 'draft') = 'draft' THEN
      PERFORM public.mark_draft_invoice_sent_no_email(v_inv.id);
      SELECT * INTO v_inv FROM public.invoices WHERE id = p_target;
    END IF;
    v_out := ROUND(COALESCE(v_inv.grand_total, 0) - COALESCE((SELECT SUM(amount) FROM public.payments WHERE invoice_id = v_inv.id AND status IN ('paid','succeeded','completed')), 0) - public.invoice_amount_credited(v_inv.id), 2);
    v_amt := COALESCE(p_amount, LEAST(v_left, v_out));
    IF v_amt IS NULL OR v_amt <= 0 THEN RAISE EXCEPTION 'Payment amount must be greater than zero'; END IF;
    IF v_amt > v_left + 0.01 THEN RAISE EXCEPTION 'Amount R% is more than the R% still unmatched on this bank line', v_amt, v_left; END IF;
    IF v_amt > v_out + 0.01 THEN RAISE EXCEPTION 'Amount R% is more than the R% outstanding on %', v_amt, v_out, v_inv.invoice_number; END IF;
    INSERT INTO public.payments (invoice_id, amount, method, reference, payment_date, gateway, status, company_id, created_by, bank_line_id)
    VALUES (v_inv.id, v_amt, 'eft', left(concat_ws(' ', 'Bank', l.reference, l.description), 200), l.txn_date, 'manual', 'paid', l.company_id, auth.uid(), l.id)
    RETURNING id INTO v_id;
    UPDATE public.bank_lines SET
      allocated_amount = round(coalesce(allocated_amount,0) + v_amt, 2),
      matched_payment_id = v_id,
      created_record = true,
      matched_by = auth.uid(),
      matched_at = now(),
      note = p_note,
      status = CASE WHEN round(coalesce(allocated_amount,0) + v_amt, 2) >= amount - 0.01 THEN 'matched' ELSE 'new' END
    WHERE id = l.id;
  ELSIF p_kind = 'payment' THEN
    IF NOT EXISTS (SELECT 1 FROM public.payments p JOIN public.invoices i ON i.id = p.invoice_id WHERE p.id = p_target AND i.company_id = l.company_id
                   AND p.status IN ('paid','succeeded','completed') AND ABS(p.amount - l.amount) < 0.01) THEN
      RAISE EXCEPTION 'Payment not found or amount differs'; END IF;
    UPDATE public.bank_lines SET status = 'matched', matched_payment_id = p_target, allocated_amount = amount, matched_by = auth.uid(), matched_at = now(), note = p_note WHERE id = l.id;
  ELSIF p_kind = 'expense' THEN
    IF NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = p_target AND e.company_id = l.company_id AND e.status = 'active' AND ABS(e.amount_incl + l.amount) < 0.01) THEN
      RAISE EXCEPTION 'Expense not found or amount differs'; END IF;
    UPDATE public.bank_lines SET status = 'matched', matched_expense_id = p_target, matched_by = auth.uid(), matched_at = now(), note = p_note WHERE id = l.id;
  ELSIF p_kind = 'new_expense' THEN
    IF l.amount >= 0 THEN RAISE EXCEPTION 'Only money out can become an expense'; END IF;
    INSERT INTO public.expenses (company_id, expense_date, supplier_name, category, description, amount_incl, vat_claimable, reference, source, source_id, created_by)
    VALUES (l.company_id, l.txn_date, left(COALESCE(l.description, 'Bank'), 120), COALESCE(p_category, 'other'), p_note, -l.amount, COALESCE(p_vat_claimable, true), l.reference, 'bank', l.id, auth.uid())
    RETURNING id INTO v_id;
    UPDATE public.bank_lines SET status = 'matched', matched_expense_id = v_id, created_record = true, matched_by = auth.uid(), matched_at = now(), note = p_note WHERE id = l.id;
  ELSIF p_kind = 'ignore' THEN
    UPDATE public.bank_lines SET status = 'ignored', matched_by = auth.uid(), matched_at = now(), note = p_note WHERE id = l.id;
  ELSE
    RAISE EXCEPTION 'Unknown match type %', p_kind;
  END IF;
  RETURN jsonb_build_object('line', l.id, 'kind', p_kind, 'record', v_id, 'amount', v_amt);
END $function$;

CREATE OR REPLACE FUNCTION public.unmatch_bank_line(p_line uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Line not found'; END IF;
  PERFORM public._acct_office_check(l.company_id);
  IF l.created_record THEN
    UPDATE public.payments SET status = 'cancelled', reference = left(concat_ws(' ', reference, '(bank match undone)'), 200)
     WHERE bank_line_id = l.id AND status IN ('paid','succeeded','completed');
    IF l.matched_payment_id IS NOT NULL THEN
      UPDATE public.payments SET status = 'cancelled', reference = left(concat_ws(' ', reference, '(bank match undone)'), 200)
       WHERE id = l.matched_payment_id AND bank_line_id IS NULL;
    END IF;
  END IF;
  IF l.created_record AND l.matched_expense_id IS NOT NULL THEN
    UPDATE public.expenses SET status = 'archived' WHERE id = l.matched_expense_id;
  END IF;
  UPDATE public.bank_lines SET status = 'new', matched_payment_id = NULL, matched_expense_id = NULL, created_record = false, matched_by = NULL, matched_at = NULL, allocated_amount = 0 WHERE id = l.id;
END $function$;

-- Retry allocation for invoices that were drafts when the money arrived and were marked sent later.
-- Unique amount matches only. A combined receipt that covers several invoices is left for a person to split.
-- This function does not import a bank statement. Lines still have to be stored first.
CREATE OR REPLACE FUNCTION public.bank_allocate_tick(p_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE; v_left numeric; v_inv uuid; v_matches int; n int := 0; skipped int := 0;
BEGIN
  FOR l IN
    SELECT * FROM public.bank_lines
     WHERE amount > 0 AND status = 'new'
       AND (p_company IS NULL OR company_id = p_company)
     ORDER BY txn_date
  LOOP
    v_left := public._bank_line_remaining(l);
    IF v_left <= 0.005 THEN CONTINUE; END IF;
    SELECT count(*) INTO v_matches
      FROM public.invoices i
     WHERE i.company_id = l.company_id
       AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled', 'paid')
       AND ABS(ROUND(COALESCE(i.grand_total, 0)
             - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
             - public.invoice_amount_credited(i.id), 2) - v_left) < 0.01;
    IF v_matches <> 1 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT i.id INTO v_inv
      FROM public.invoices i
     WHERE i.company_id = l.company_id
       AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled', 'paid')
       AND ABS(ROUND(COALESCE(i.grand_total, 0)
             - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
             - public.invoice_amount_credited(i.id), 2) - v_left) < 0.01
     LIMIT 1;
    PERFORM public.confirm_bank_line(l.id, 'invoice', v_inv, NULL, true, 'bank_allocate_tick', v_left);
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('allocated', n, 'left_unmatched', skipped);
END $function$;

REVOKE ALL ON FUNCTION public.confirm_bank_line(uuid, text, uuid, text, boolean, text, numeric) FROM public, anon;
REVOKE ALL ON FUNCTION public.bank_allocate_tick(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.confirm_bank_line(uuid, text, uuid, text, boolean, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_match_suggestions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unmatch_bank_line(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_allocate_tick(uuid) TO authenticated, service_role;

-- A payment that arrives while the invoice is still a draft waits here. It is not a payment row yet.
CREATE TABLE IF NOT EXISTS public.bank_waiting_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  amount numeric NOT NULL,
  payment_date date,
  reference text,
  bank_line_id uuid REFERENCES public.bank_lines(id),
  status text NOT NULL DEFAULT 'waiting',
  created_at timestamptz NOT NULL DEFAULT now(),
  allocated_payment_id uuid
);

CREATE OR REPLACE FUNCTION public.queue_waiting_bank_payment(
  p_invoice_id uuid, p_amount numeric, p_payment_date date DEFAULT NULL, p_reference text DEFAULT NULL, p_bank_line_id uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE OR REPLACE FUNCTION public.invoices_allocate_waiting_on_sent()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF COALESCE(OLD.status, 'draft') = 'draft' AND NEW.status = 'sent' THEN
    PERFORM public.allocate_waiting_bank_payments(NEW.id);
  END IF;
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS invoices_allocate_waiting_on_sent ON public.invoices;
CREATE TRIGGER invoices_allocate_waiting_on_sent
  AFTER UPDATE OF status ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.invoices_allocate_waiting_on_sent();

-- Unallocated money in and money out stay on the bank list until a person or the tick allocates them.
CREATE OR REPLACE FUNCTION public.unallocated_bank_movements(p_company uuid)
RETURNS TABLE (
  id uuid, txn_date date, amount numeric, allocated_amount numeric, remaining numeric,
  description text, reference text, status text, kind text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT b.id, b.txn_date, b.amount, COALESCE(b.allocated_amount, 0),
         public._bank_line_remaining(b), b.description, b.reference, b.status,
         CASE WHEN b.amount > 0 THEN 'payment' ELSE 'spend' END
    FROM public.bank_lines b
   WHERE b.company_id = p_company
     AND b.status = 'new'
     AND public._bank_line_remaining(b) > 0.005
  UNION ALL
  SELECT w.id, w.payment_date, w.amount, 0, w.amount, w.reference, w.reference, w.status, 'waiting_payment'
    FROM public.bank_waiting_payments w
   WHERE w.company_id = p_company AND w.status = 'waiting';
$function$;

CREATE OR REPLACE FUNCTION public.bank_allocate_tick(p_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE; w record; v_left numeric; v_inv uuid; v_matches int; n int := 0; skipped int := 0; waiting int := 0;
BEGIN
  FOR w IN
    SELECT DISTINCT invoice_id FROM public.bank_waiting_payments wp
     JOIN public.invoices i ON i.id = wp.invoice_id
     WHERE wp.status = 'waiting'
       AND COALESCE(i.status, 'draft') NOT IN ('draft', 'void', 'cancelled')
       AND (p_company IS NULL OR wp.company_id = p_company)
  LOOP
    waiting := waiting + public.allocate_waiting_bank_payments(w.invoice_id);
  END LOOP;

  FOR l IN
    SELECT * FROM public.bank_lines
     WHERE status = 'new'
       AND (p_company IS NULL OR company_id = p_company)
     ORDER BY txn_date
  LOOP
    v_left := public._bank_line_remaining(l);
    IF v_left <= 0.005 THEN CONTINUE; END IF;
    IF l.amount < 0 THEN
      -- Spends stay visible. Match only an existing expense of the same amount, and only when that match is unique.
      SELECT count(*) INTO v_matches
        FROM public.expenses e
       WHERE e.company_id = l.company_id AND e.status = 'active'
         AND ABS(e.amount_incl + l.amount) < 0.01
         AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_expense_id = e.id);
      IF v_matches <> 1 THEN skipped := skipped + 1; CONTINUE; END IF;
      SELECT e.id INTO v_inv
        FROM public.expenses e
       WHERE e.company_id = l.company_id AND e.status = 'active'
         AND ABS(e.amount_incl + l.amount) < 0.01
         AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_expense_id = e.id)
       LIMIT 1;
      PERFORM public.confirm_bank_line(l.id, 'expense', v_inv, NULL, true, 'bank_allocate_tick', NULL);
      n := n + 1;
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_matches
      FROM public.invoices i
     WHERE i.company_id = l.company_id
       AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled', 'paid')
       AND ABS(ROUND(COALESCE(i.grand_total, 0)
             - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
             - public.invoice_amount_credited(i.id), 2) - v_left) < 0.01;
    IF v_matches <> 1 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT i.id INTO v_inv
      FROM public.invoices i
     WHERE i.company_id = l.company_id
       AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled', 'paid')
       AND ABS(ROUND(COALESCE(i.grand_total, 0)
             - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
             - public.invoice_amount_credited(i.id), 2) - v_left) < 0.01
     LIMIT 1;
    PERFORM public.confirm_bank_line(l.id, 'invoice', v_inv, NULL, true, 'bank_allocate_tick', v_left);
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('allocated', n, 'waiting_allocated', waiting, 'left_unmatched', skipped);
END $function$;

REVOKE ALL ON FUNCTION public.queue_waiting_bank_payment(uuid, numeric, date, text, uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.allocate_waiting_bank_payments(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.unallocated_bank_movements(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.queue_waiting_bank_payment(uuid, numeric, date, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_waiting_bank_payments(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unallocated_bank_movements(uuid) TO authenticated;


-- Office payment recording: a clear payment on a draft marks the invoice sent with no client email, then books the payment.
CREATE OR REPLACE FUNCTION public.record_invoice_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method text,
  p_reference text DEFAULT NULL,
  p_payment_date date DEFAULT CURRENT_DATE,
  p_allow_overpay boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_total numeric;
  v_status text;
  v_paid numeric;
  v_cred numeric := 0;
  v_outstanding numeric;
  v_payment_id uuid;
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('record_invoice_payment:' || p_invoice_id::text, 0));

  SELECT company_id, grand_total, status INTO v_company_id, v_total, v_status
    FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF v_company_id IS NOT NULL
     AND v_company_id IS DISTINCT FROM public.get_user_company_id(auth.uid())
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorised for this invoice';
  END IF;

  IF coalesce(v_status, 'draft') IN ('void', 'cancelled') THEN
    RAISE EXCEPTION 'Invoice is %', v_status;
  END IF;
  IF coalesce(v_status, 'draft') = 'draft' THEN
    PERFORM public.mark_draft_invoice_sent_no_email(p_invoice_id);
  END IF;

  IF v_key IS NOT NULL THEN
    SELECT id INTO v_payment_id
      FROM public.payments
     WHERE invoice_id = p_invoice_id AND dedupe_key = v_key
     LIMIT 1;
    IF v_payment_id IS NOT NULL THEN
      RETURN v_payment_id;
    END IF;
  END IF;

  IF nullif(btrim(coalesce(p_reference, '')), '') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.payments
        WHERE invoice_id = p_invoice_id
          AND gateway = 'manual'
          AND status IN ('paid', 'succeeded', 'completed')
          AND lower(btrim(reference)) = lower(btrim(p_reference))
     ) THEN
    RAISE EXCEPTION 'A payment with this reference is already on this invoice. It was not recorded again.'
      USING ERRCODE = 'P0001';
  END IF;

  v_paid := public.invoice_amount_paid(p_invoice_id);
  IF to_regclass('public.credit_notes') IS NOT NULL THEN
    SELECT coalesce(sum(total), 0) INTO v_cred
      FROM public.credit_notes
     WHERE invoice_id = p_invoice_id AND coalesce(status, '') <> 'void';
  END IF;
  v_outstanding := round(coalesce(v_total, 0) - coalesce(v_paid, 0) - coalesce(v_cred, 0), 2);
  IF v_outstanding < 0 THEN
    v_outstanding := 0;
  END IF;
  IF round(p_amount, 2) > v_outstanding + 0.01 AND NOT coalesce(p_allow_overpay, false) THEN
    RAISE EXCEPTION 'This payment is more than the amount still outstanding. It was not recorded.'
      USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    INSERT INTO public.payments (
      invoice_id, amount, method, reference, payment_date,
      gateway, status, company_id, created_by, dedupe_key
    ) VALUES (
      p_invoice_id, p_amount, p_method, p_reference,
      COALESCE(p_payment_date, CURRENT_DATE)::timestamptz,
      'manual', 'paid', v_company_id, auth.uid(), v_key
    )
    RETURNING id INTO v_payment_id;
  EXCEPTION WHEN unique_violation THEN
    IF v_key IS NOT NULL THEN
      SELECT id INTO v_payment_id
        FROM public.payments
       WHERE invoice_id = p_invoice_id AND dedupe_key = v_key
       LIMIT 1;
      IF v_payment_id IS NOT NULL THEN
        RETURN v_payment_id;
      END IF;
    END IF;
    RAISE EXCEPTION 'A payment with this reference is already on this invoice. It was not recorded again.'
      USING ERRCODE = 'P0001';
  END;

  RETURN v_payment_id;
END;
$$;


-- Data step for Johan to approve after this migration is live. This file does not call it.
-- Books the 2 Dec Cape Estates slices onto Massair CT invoices 0010029, 0010030 and 0010031 only.
-- 90% of each total: R10,728.59 + R59,755.15 + R50,801.94 = R121,285.68. Massair Ind CC invoices are left alone.
CREATE OR REPLACE FUNCTION public.book_cape_estates_dec2_ct_slices()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_ct uuid;
  v_inv public.invoices%ROWTYPE;
  v_id uuid;
  v_paid numeric;
  r record;
  v_out jsonb := '[]'::jsonb;
BEGIN
  SELECT id INTO v_ct FROM public.companies WHERE name = 'Massair CT (Pty) Ltd' LIMIT 1;
  IF v_ct IS NULL THEN RAISE EXCEPTION 'Massair CT company not found'; END IF;
  FOR r IN
    SELECT * FROM (VALUES
      ('0010029', 10728.59::numeric),
      ('0010030', 59755.15::numeric),
      ('0010031', 50801.94::numeric)
    ) AS t(invoice_number, amount)
  LOOP
    SELECT * INTO v_inv FROM public.invoices
     WHERE company_id = v_ct AND invoice_number = r.invoice_number
     FOR UPDATE;
    IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Massair CT invoice % not found', r.invoice_number; END IF;
    IF coalesce(v_inv.status, 'draft') IN ('void', 'cancelled') THEN
      RAISE EXCEPTION 'Invoice % is %', v_inv.invoice_number, v_inv.status;
    END IF;
    SELECT coalesce(sum(amount), 0) INTO v_paid
      FROM public.payments
     WHERE invoice_id = v_inv.id AND status IN ('paid', 'succeeded', 'completed');
    IF v_paid > 0.005 THEN
      v_out := v_out || jsonb_build_object('invoice_number', r.invoice_number, 'skipped', 'already has payments', 'paid', v_paid);
      CONTINUE;
    END IF;
    INSERT INTO public.payments (invoice_id, amount, method, reference, payment_date, gateway, status, company_id)
    VALUES (v_inv.id, r.amount, 'eft', 'Cape Estates 2 Dec – Claim 2 final less 10% retention', DATE '2026-12-02', 'manual', 'paid', v_ct)
    RETURNING id INTO v_id;
    v_out := v_out || jsonb_build_object('invoice_number', r.invoice_number, 'payment_id', v_id, 'amount', r.amount);
  END LOOP;
  RETURN v_out;
END $function$;

GRANT EXECUTE ON FUNCTION public.mark_draft_invoice_sent_no_email(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_fnb_alert_movement(uuid, text, date, numeric, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.book_cape_estates_dec2_ct_slices() TO authenticated;

-- Proposed schedule, not applied to production by this draft: twice a day, 7 days a week, including weekends.
-- Times: 08:00 and 18:00 Africa/Johannesburg (06:00 and 16:00 UTC).
-- The tick can run without a signed-in user. It allocates bank_lines, including lines created from stored FNB alerts.
-- It cannot read Gmail. Until alerts are written into Field Lynk, bank_lines stays the only live source and it is empty.
-- SELECT cron.schedule('bank-allocate-tick', '0 6,16 * * *', 'SELECT public.bank_allocate_tick()');

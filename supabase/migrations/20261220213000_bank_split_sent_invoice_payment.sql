-- A combined client receipt can pay more than one invoice, including an invoice that was a draft
-- when the money arrived and was marked sent later. Drafts still cannot take a WALDA or bank payment.
-- One bank line can be allocated in parts. Nothing in this file inserts the missing Cape Estates payments.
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

CREATE OR REPLACE FUNCTION public.walda_record_payment(p_invoice_id uuid, p_amount numeric, p_method text DEFAULT 'eft', p_reference text DEFAULT NULL,
  p_payment_date date DEFAULT CURRENT_DATE, p_bank_line_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE co uuid := public._walda_co(); v public.invoices%ROWTYPE; l public.bank_lines%ROWTYPE; v_out numeric; v_amt numeric := p_amount; v_id uuid; v_left numeric;
BEGIN
  SELECT * INTO v FROM invoices WHERE id=p_invoice_id FOR UPDATE;
  IF v.id IS NULL OR v.company_id IS DISTINCT FROM co THEN RAISE EXCEPTION 'not allowed' USING ERRCODE='42501'; END IF;
  -- Drafts stay closed. After mark-as-sent the same invoice can take the payment that arrived earlier.
  IF coalesce(v.status,'draft') IN ('draft','void','cancelled') THEN RAISE EXCEPTION 'Invoice % is %', v.invoice_number, coalesce(v.status,'draft'); END IF;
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
       WHERE i.company_id = l.company_id AND COALESCE(i.status, 'draft') NOT IN ('draft', 'void', 'cancelled')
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
  PERFORM public._acct_office_check(l.company_id);
  IF l.status <> 'new' THEN RAISE EXCEPTION 'This bank line is already %', l.status USING ERRCODE = '23505'; END IF;
  v_left := public._bank_line_remaining(l);

  IF p_kind = 'invoice' THEN
    IF l.amount <= 0 THEN RAISE EXCEPTION 'Only money in can pay an invoice'; END IF;
    SELECT * INTO v_inv FROM public.invoices WHERE id = p_target AND company_id = l.company_id FOR UPDATE;
    IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invoice not found'; END IF;
    -- A draft cannot take the bank payment. Mark it sent first; the same line can then be allocated.
    IF COALESCE(v_inv.status, 'draft') IN ('draft', 'void', 'cancelled') THEN RAISE EXCEPTION 'Invoice is %', v_inv.status; END IF;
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
       AND COALESCE(i.status, 'draft') NOT IN ('draft', 'void', 'cancelled', 'paid')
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
       AND COALESCE(i.status, 'draft') NOT IN ('draft', 'void', 'cancelled', 'paid')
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
       AND COALESCE(i.status, 'draft') NOT IN ('draft', 'void', 'cancelled', 'paid')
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
       AND COALESCE(i.status, 'draft') NOT IN ('draft', 'void', 'cancelled', 'paid')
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

-- Proposed schedule, not applied to production by this draft: every 15 minutes, every day, including nights and weekends.
-- SELECT cron.schedule('bank-allocate-tick', '*/15 * * * *', 'SELECT public.bank_allocate_tick()');

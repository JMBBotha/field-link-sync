-- Link a money-in bank line when it equals one unlinked recorded payment plus an
-- overpayment credit already applied on another invoice of the same customer and company.
-- The Walter Warner receipt of R8,500.00 is R8,427.82 on invoice 0010032 plus the
-- R72.18 credit on invoice 0010036. Linking does not insert a payment and does not
-- change invoice totals. Massair CT and Massair Ind CC stay separate.
-- This file does not apply itself to production.
-- Rollback: supabase/rollback/20261220240000_bank_allocate_payment_plus_credit_rollback.sql

ALTER TABLE public.bank_lines ADD COLUMN IF NOT EXISTS matched_credit_invoice_id uuid REFERENCES public.invoices(id);
ALTER TABLE public.bank_lines ADD COLUMN IF NOT EXISTS matched_credit_amount numeric;

DROP FUNCTION IF EXISTS public._bank_credit_incl(numeric, numeric, numeric);

-- Prefer the inclusive amount written on the credit line ("R 72.18 incl VAT").
-- Otherwise use the stored VAT amount, then excl amount plus VAT.
-- 62.77 * 1.15 rounds to 72.19, which is not the R72.18 credit on invoice 0010036.
CREATE OR REPLACE FUNCTION public._bank_credit_incl(
  p_amount numeric, p_vat_rate numeric, p_vat_amount numeric, p_text text DEFAULT NULL
) RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $function$
DECLARE v_stated text;
BEGIN
  IF p_amount IS NULL OR p_amount >= 0 THEN
    RETURN NULL;
  END IF;
  v_stated := substring(coalesce(p_text, '') from '(?i)R[[:space:]]*([0-9]+(?:[.,][0-9]{1,2})?)[[:space:]]*incl\.?[[:space:]]*VAT');
  IF v_stated IS NOT NULL THEN
    RETURN round(replace(v_stated, ',', '.')::numeric, 2);
  END IF;
  IF p_vat_amount IS NOT NULL THEN
    RETURN round(abs(p_amount) + abs(p_vat_amount), 2);
  END IF;
  RETURN round(abs(p_amount) + round(abs(p_amount) * coalesce(p_vat_rate, 15) / 100.0, 2), 2);
END $function$;

-- Credit lines live on invoice_items when that invoice has rows, otherwise on invoices.line_items.
CREATE OR REPLACE FUNCTION public._bank_overpayment_credit_lines(p_company uuid)
RETURNS TABLE (
  invoice_id uuid,
  invoice_number text,
  customer_id uuid,
  customer_name text,
  credit_incl numeric,
  credit_text text
) LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT i.id, i.invoice_number, i.customer_id, i.customer_name,
         public._bank_credit_incl(ii.amount, ii.vat_rate, ii.vat_amount, concat_ws(' ', ii.line_name, ii.description)),
         concat_ws(' ', ii.line_name, ii.description)
    FROM public.invoices i
    JOIN public.invoice_items ii ON ii.invoice_id = i.id
   WHERE i.company_id = p_company
     AND coalesce(i.status, 'draft') NOT IN ('void', 'cancelled')
     AND ii.amount < 0
     AND concat_ws(' ', ii.line_name, ii.description) ~* 'overpay'
  UNION ALL
  SELECT i.id, i.invoice_number, i.customer_id, i.customer_name,
         public._bank_credit_incl(
           (elem->>'amount')::numeric,
           coalesce((elem->>'vat_rate')::numeric, i.tax_rate, 15),
           (elem->>'vat_amount')::numeric,
           concat_ws(' ', elem->>'line_name', elem->>'name', elem->>'description')
         ),
         concat_ws(' ', elem->>'line_name', elem->>'name', elem->>'description')
    FROM public.invoices i
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(i.line_items) = 'array' THEN i.line_items ELSE '[]'::jsonb END
    ) elem
   WHERE i.company_id = p_company
     AND coalesce(i.status, 'draft') NOT IN ('void', 'cancelled')
     AND NOT EXISTS (SELECT 1 FROM public.invoice_items ii WHERE ii.invoice_id = i.id)
     AND coalesce((elem->>'amount')::numeric, 0) < 0
     AND concat_ws(' ', elem->>'line_name', elem->>'name', elem->>'description') ~* 'overpay'
$$;

CREATE OR REPLACE FUNCTION public.bank_payment_credit_matches(p_line uuid)
RETURNS TABLE (
  payment_id uuid,
  payment_amount numeric,
  payment_invoice_id uuid,
  payment_invoice_number text,
  credit_invoice_id uuid,
  credit_invoice_number text,
  credit_amount numeric,
  customer_name text
) LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line;
  IF l.id IS NULL OR l.amount <= 0 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT p.id, p.amount, src.id, src.invoice_number, cred.invoice_id, cred.invoice_number,
         round(cred.credit_incl, 2), src.customer_name
    FROM public.payments p
    JOIN public.invoices src ON src.id = p.invoice_id
    JOIN public._bank_overpayment_credit_lines(l.company_id) cred
      ON cred.invoice_id <> src.id
     AND cred.credit_text ILIKE '%' || src.invoice_number || '%'
     AND (
       (src.customer_id IS NOT NULL AND cred.customer_id IS NOT DISTINCT FROM src.customer_id)
       OR (src.customer_id IS NULL AND cred.customer_id IS NULL
           AND cred.customer_name IS NOT DISTINCT FROM src.customer_name)
     )
   WHERE src.company_id = l.company_id
     AND p.status IN ('paid','succeeded','completed')
     AND p.amount < l.amount - 0.005
     AND ABS(p.payment_date::date - l.txn_date) <= 5
     AND p.bank_line_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_payment_id = p.id)
     AND ABS(p.amount + cred.credit_incl - l.amount) < 0.01;
END $function$;

CREATE OR REPLACE FUNCTION public._bank_payment_credit_note(
  p_payment_amount numeric, p_payment_invoice text, p_credit_amount numeric, p_credit_invoice text
) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT 'Linked to payment of R' || trim(to_char(p_payment_amount, 'FM999999990.00'))
      || ' on invoice ' || p_payment_invoice
      || ', plus credit of R' || trim(to_char(p_credit_amount, 'FM999999990.00'))
      || ' on invoice ' || p_credit_invoice || '.'
$$;

CREATE OR REPLACE FUNCTION public.allocate_bank_line_if_clear(p_line uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  l public.bank_lines%ROWTYPE;
  v_left numeric;
  v_matches int;
  v_target uuid;
  v_cat text;
  v_pay uuid;
  v_pay_amt numeric;
  v_pay_inv text;
  v_cred_inv uuid;
  v_cred_no text;
  v_cred_amt numeric;
  v_note text;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Line not found'; END IF;
  IF l.status <> 'new' THEN
    RETURN jsonb_build_object('allocated', false, 'reason', 'already ' || l.status);
  END IF;
  v_left := public._bank_line_remaining(l);
  IF v_left <= 0.005 AND l.amount > 0 THEN
    RETURN jsonb_build_object('allocated', false, 'reason', 'nothing left on this line');
  END IF;

  IF l.amount > 0 THEN
    -- A payment already booked by hand is linked. A second payment is never inserted.
    SELECT count(*) INTO v_matches
      FROM public.payments p
      JOIN public.invoices i ON i.id = p.invoice_id
     WHERE i.company_id = l.company_id
       AND p.status IN ('paid','succeeded','completed')
       AND ABS(p.amount - l.amount) < 0.01
       AND ABS(p.payment_date::date - l.txn_date) <= 5
       AND p.bank_line_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_payment_id = p.id);
    IF v_matches = 1 THEN
      SELECT p.id INTO v_target
        FROM public.payments p
        JOIN public.invoices i ON i.id = p.invoice_id
       WHERE i.company_id = l.company_id
         AND p.status IN ('paid','succeeded','completed')
         AND ABS(p.amount - l.amount) < 0.01
         AND ABS(p.payment_date::date - l.txn_date) <= 5
         AND p.bank_line_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_payment_id = p.id)
       LIMIT 1;
      PERFORM public.confirm_bank_line(l.id, 'payment', v_target, NULL, true, 'fnb_alert', NULL);
      UPDATE public.bank_lines SET unmatched_reason = NULL WHERE id = l.id;
      RETURN jsonb_build_object('allocated', true, 'kind', 'payment', 'target', v_target);
    END IF;
    IF v_matches > 1 THEN
      UPDATE public.bank_lines SET unmatched_reason =
        'More than one recorded payment matches this receipt. It stays unallocated until a person chooses.'
      WHERE id = l.id;
      RETURN jsonb_build_object('allocated', false, 'reason', (SELECT unmatched_reason FROM public.bank_lines WHERE id = l.id));
    END IF;

    -- One recorded payment plus an overpayment credit already applied on another invoice
    -- of the same customer. Link the payment and show the credit. Insert nothing.
    SELECT count(*) INTO v_matches FROM public.bank_payment_credit_matches(l.id);
    IF v_matches = 1 THEN
      SELECT m.payment_id, m.payment_amount, m.payment_invoice_number,
             m.credit_invoice_id, m.credit_invoice_number, m.credit_amount
        INTO v_pay, v_pay_amt, v_pay_inv, v_cred_inv, v_cred_no, v_cred_amt
        FROM public.bank_payment_credit_matches(l.id) m
       LIMIT 1;
      v_note := public._bank_payment_credit_note(v_pay_amt, v_pay_inv, v_cred_amt, v_cred_no);
      PERFORM public.confirm_bank_line(l.id, 'payment', v_pay, NULL, true, v_note, NULL);
      UPDATE public.bank_lines
         SET unmatched_reason = NULL,
             matched_credit_invoice_id = v_cred_inv,
             matched_credit_amount = v_cred_amt,
             note = v_note
       WHERE id = l.id;
      RETURN jsonb_build_object(
        'allocated', true, 'kind', 'payment', 'target', v_pay,
        'credit_invoice_id', v_cred_inv, 'credit_amount', v_cred_amt, 'note', v_note
      );
    END IF;
    IF v_matches > 1 THEN
      UPDATE public.bank_lines SET unmatched_reason =
        'This receipt equals more than one recorded payment plus an overpayment credit. It stays unallocated until a person chooses.'
      WHERE id = l.id;
      RETURN jsonb_build_object('allocated', false, 'reason', (SELECT unmatched_reason FROM public.bank_lines WHERE id = l.id));
    END IF;

    SELECT count(*) INTO v_matches
      FROM public.invoices i
     WHERE i.company_id = l.company_id
       AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled', 'paid')
       AND ABS(ROUND(COALESCE(i.grand_total, 0)
             - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
             - public.invoice_amount_credited(i.id), 2) - v_left) < 0.01;
    IF v_matches = 1 THEN
      SELECT i.id INTO v_target
        FROM public.invoices i
       WHERE i.company_id = l.company_id
         AND COALESCE(i.status, 'draft') NOT IN ('void', 'cancelled', 'paid')
         AND ABS(ROUND(COALESCE(i.grand_total, 0)
               - COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.invoice_id = i.id AND p.status IN ('paid','succeeded','completed')), 0)
               - public.invoice_amount_credited(i.id), 2) - v_left) < 0.01
       LIMIT 1;
      PERFORM public.confirm_bank_line(l.id, 'invoice', v_target, NULL, true, 'fnb_alert', v_left);
      UPDATE public.bank_lines SET unmatched_reason = NULL WHERE id = l.id;
      RETURN jsonb_build_object('allocated', true, 'kind', 'invoice', 'target', v_target);
    END IF;
    UPDATE public.bank_lines SET unmatched_reason = CASE
      WHEN v_matches > 1 THEN 'This receipt can pay more than one invoice. It stays unallocated until a person splits it.'
      ELSE 'No invoice on this company matches the amount still left on this receipt.'
    END WHERE id = l.id;
    RETURN jsonb_build_object('allocated', false, 'reason', (SELECT unmatched_reason FROM public.bank_lines WHERE id = l.id));
  END IF;

  -- Spend: unique existing expense, else unique unpaid supplier bill, else a clear bank-charge category.
  -- Ambiguous spends, ATM cash, and anything that could be personal stay unallocated.
  SELECT count(*) INTO v_matches
    FROM public.expenses e
   WHERE e.company_id = l.company_id AND e.status = 'active'
     AND ABS(e.amount_incl + l.amount) < 0.01
     AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_expense_id = e.id);
  IF v_matches = 1 THEN
    SELECT e.id INTO v_target
      FROM public.expenses e
     WHERE e.company_id = l.company_id AND e.status = 'active'
       AND ABS(e.amount_incl + l.amount) < 0.01
       AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_expense_id = e.id)
     LIMIT 1;
    PERFORM public.confirm_bank_line(l.id, 'expense', v_target, NULL, true, 'fnb_alert', NULL);
    UPDATE public.bank_lines SET unmatched_reason = NULL WHERE id = l.id;
    RETURN jsonb_build_object('allocated', true, 'kind', 'expense', 'target', v_target);
  END IF;

  IF to_regclass('public.supplier_bills') IS NOT NULL THEN
    SELECT count(*) INTO v_matches
      FROM public.supplier_bills b
     WHERE b.company_id = l.company_id AND coalesce(b.status, '') NOT IN ('void', 'paid')
       AND ABS(round(coalesce(b.amount_incl, 0) - coalesce(b.amount_paid, 0), 2) + l.amount) < 0.01;
    IF v_matches = 1 THEN
      SELECT b.id INTO v_target
        FROM public.supplier_bills b
       WHERE b.company_id = l.company_id AND coalesce(b.status, '') NOT IN ('void', 'paid')
         AND ABS(round(coalesce(b.amount_incl, 0) - coalesce(b.amount_paid, 0), 2) + l.amount) < 0.01
       LIMIT 1;
      PERFORM public.confirm_bank_line(l.id, 'supplier_bill', v_target, NULL, true, 'fnb_alert', NULL);
      UPDATE public.bank_lines SET unmatched_reason = NULL WHERE id = l.id;
      RETURN jsonb_build_object('allocated', true, 'kind', 'supplier_bill', 'target', v_target);
    END IF;
  END IF;

  v_cat := CASE
    WHEN concat_ws(' ', l.description, l.reference) ~* 'bank charge|service fee|monthly (account )?fee|account fee' THEN 'bank_charges'
    ELSE NULL
  END;
  IF v_cat IS NOT NULL THEN
    PERFORM public.confirm_bank_line(l.id, 'new_expense', NULL, v_cat, true, 'fnb_alert', NULL);
    UPDATE public.bank_lines SET unmatched_reason = NULL WHERE id = l.id;
    RETURN jsonb_build_object('allocated', true, 'kind', 'new_expense', 'category', v_cat);
  END IF;

  SELECT count(*) INTO v_matches
    FROM public.expenses e
   WHERE e.company_id = l.company_id AND e.status = 'active'
     AND ABS(e.amount_incl + l.amount) < 0.01
     AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_expense_id = e.id);
  UPDATE public.bank_lines SET unmatched_reason = CASE
    WHEN v_matches > 1 THEN 'More than one expense matches this spend. It stays unallocated until a person chooses.'
    ELSE 'No expense, supplier bill, or clear category matches this spend.'
  END WHERE id = l.id;
  RETURN jsonb_build_object('allocated', false, 'reason', (SELECT unmatched_reason FROM public.bank_lines WHERE id = l.id));
END $function$;

CREATE OR REPLACE FUNCTION public.confirm_bank_line(p_line uuid, p_kind text, p_target uuid DEFAULT NULL, p_category text DEFAULT 'other', p_vat_claimable boolean DEFAULT true, p_note text DEFAULT NULL, p_amount numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE; v_id uuid; v_out numeric; v_inv record; v_left numeric; v_amt numeric; v_bill public.supplier_bills%ROWTYPE; v_cat text; v_vat boolean;
        v_credit_matches int; v_cred_inv uuid; v_cred_amt numeric; v_pay_amt numeric; v_pay_inv text; v_cred_no text; v_note text;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Line not found'; END IF;
  IF auth.uid() IS NOT NULL THEN
    PERFORM public._acct_office_check(l.company_id);
  END IF;
  IF l.status <> 'new' THEN
    IF l.status = 'matched' AND (
         (p_kind = 'payment' AND l.matched_payment_id IS NOT DISTINCT FROM p_target)
      OR (p_kind = 'expense' AND l.matched_expense_id IS NOT DISTINCT FROM p_target)
      OR (p_kind = 'new_expense' AND l.matched_expense_id IS NOT NULL)
      OR (p_kind = 'invoice' AND l.matched_payment_id IS NOT NULL)
      OR (p_kind = 'supplier_bill' AND l.matched_bill_payment_id IS NOT NULL)
    ) THEN
      RETURN jsonb_build_object('line', l.id, 'kind', p_kind, 'record', coalesce(l.matched_payment_id, l.matched_expense_id, l.matched_bill_payment_id), 'already', true);
    END IF;
    IF l.status = 'ignored' AND p_kind = 'ignore' THEN
      RETURN jsonb_build_object('line', l.id, 'kind', p_kind, 'already', true);
    END IF;
    RAISE EXCEPTION 'This bank line is already %', l.status USING ERRCODE = '23505';
  END IF;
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
    IF EXISTS (
      SELECT 1 FROM public.payments p
      JOIN public.invoices i ON i.id = p.invoice_id
     WHERE i.company_id = l.company_id
       AND p.status IN ('paid','succeeded','completed')
       AND ABS(p.amount - v_amt) < 0.01
       AND ABS(p.payment_date::date - l.txn_date) <= 5
       AND p.bank_line_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_payment_id = p.id)
    ) THEN
      RAISE EXCEPTION 'This receipt matches a payment already recorded. Link that payment instead of booking it again.';
    END IF;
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
      unmatched_reason = NULL,
      status = CASE WHEN round(coalesce(allocated_amount,0) + v_amt, 2) >= amount - 0.01 THEN 'matched' ELSE 'new' END
    WHERE id = l.id;
  ELSIF p_kind = 'payment' THEN
    IF l.amount <= 0 THEN RAISE EXCEPTION 'Only money in can link to a payment'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.payments p JOIN public.invoices i ON i.id = p.invoice_id WHERE p.id = p_target AND i.company_id = l.company_id
                   AND p.status IN ('paid','succeeded','completed')) THEN
      RAISE EXCEPTION 'Payment not found or amount differs';
    END IF;
    SELECT p.amount, i.invoice_number INTO v_pay_amt, v_pay_inv
      FROM public.payments p JOIN public.invoices i ON i.id = p.invoice_id
     WHERE p.id = p_target;
    IF ABS(v_pay_amt - l.amount) >= 0.01 THEN
      SELECT count(*) INTO v_credit_matches
        FROM public.bank_payment_credit_matches(l.id) m
       WHERE m.payment_id = p_target;
      IF v_credit_matches <> 1 THEN
        RAISE EXCEPTION 'Payment not found or amount differs';
      END IF;
      SELECT m.credit_invoice_id, m.credit_amount, m.credit_invoice_number
        INTO v_cred_inv, v_cred_amt, v_cred_no
        FROM public.bank_payment_credit_matches(l.id) m
       WHERE m.payment_id = p_target
       LIMIT 1;
    END IF;
    IF EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_payment_id = p_target AND bl.id <> l.id) THEN
      RAISE EXCEPTION 'That payment is already linked to another bank line';
    END IF;
    IF EXISTS (SELECT 1 FROM public.payments p WHERE p.id = p_target AND p.bank_line_id IS NOT NULL AND p.bank_line_id <> l.id) THEN
      RAISE EXCEPTION 'That payment is already linked to another bank line';
    END IF;
    v_note := coalesce(
      p_note,
      CASE WHEN v_cred_inv IS NOT NULL THEN public._bank_payment_credit_note(v_pay_amt, v_pay_inv, v_cred_amt, v_cred_no) END
    );
    UPDATE public.payments SET bank_line_id = l.id WHERE id = p_target;
    UPDATE public.bank_lines SET
      status = 'matched',
      matched_payment_id = p_target,
      allocated_amount = amount,
      created_record = false,
      matched_by = auth.uid(),
      matched_at = now(),
      note = v_note,
      unmatched_reason = NULL,
      matched_credit_invoice_id = v_cred_inv,
      matched_credit_amount = v_cred_amt
    WHERE id = l.id;
  ELSIF p_kind = 'expense' THEN
    IF NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = p_target AND e.company_id = l.company_id AND e.status = 'active' AND ABS(e.amount_incl + l.amount) < 0.01) THEN
      RAISE EXCEPTION 'Expense not found or amount differs'; END IF;
    IF EXISTS (SELECT 1 FROM public.bank_lines bl WHERE bl.matched_expense_id = p_target AND bl.id <> l.id) THEN
      RAISE EXCEPTION 'That expense is already linked to another bank line';
    END IF;
    UPDATE public.bank_lines SET status = 'matched', matched_expense_id = p_target, matched_by = auth.uid(), matched_at = now(), note = p_note, unmatched_reason = NULL WHERE id = l.id;
  ELSIF p_kind = 'supplier_bill' THEN
    IF l.amount >= 0 THEN RAISE EXCEPTION 'Only money out can pay a supplier bill'; END IF;
    SELECT * INTO v_bill FROM public.supplier_bills WHERE id = p_target AND company_id = l.company_id FOR UPDATE;
    IF v_bill.id IS NULL THEN RAISE EXCEPTION 'Bill not found'; END IF;
    IF coalesce(v_bill.status, '') = 'void' THEN RAISE EXCEPTION 'Bill is void'; END IF;
    v_out := round(coalesce(v_bill.amount_incl, 0) - coalesce(v_bill.amount_paid, 0), 2);
    IF -l.amount > v_out + 0.01 THEN RAISE EXCEPTION 'Amount R% is more than the R% still owed', -l.amount, v_out; END IF;
    INSERT INTO public.supplier_bill_payments (bill_id, company_id, amount, paid_date, method, reference, bank_line_id, created_by)
    VALUES (v_bill.id, l.company_id, -l.amount, l.txn_date, 'eft', left(concat_ws(' ', l.reference, l.description), 200), l.id, auth.uid())
    RETURNING id INTO v_id;
    UPDATE public.bank_lines SET status = 'matched', matched_bill_payment_id = v_id, created_record = true, matched_by = auth.uid(), matched_at = now(),
      note = coalesce(p_note, 'Supplier bill ' || coalesce(v_bill.bill_number, '')), unmatched_reason = NULL WHERE id = l.id;
  ELSIF p_kind = 'new_expense' THEN
    IF l.amount >= 0 THEN RAISE EXCEPTION 'Only money out can become an expense'; END IF;
    v_cat := COALESCE(NULLIF(btrim(p_category), ''), 'other');
    IF v_cat NOT IN ('materials','equipment','subcontractor','fuel_travel','vehicle','tools','rent','utilities','telecoms','insurance','professional_fees','bank_charges','marketing','office','other','owner_drawings') THEN
      RAISE EXCEPTION 'Unknown expense category %', v_cat;
    END IF;
    v_vat := CASE WHEN v_cat = 'owner_drawings' THEN false ELSE COALESCE(p_vat_claimable, true) END;
    SELECT id INTO v_id FROM public.expenses WHERE source = 'bank' AND source_id = l.id LIMIT 1;
    IF v_id IS NOT NULL THEN
      UPDATE public.expenses
         SET status = 'active', category = v_cat, vat_claimable = v_vat, description = coalesce(p_note, description)
       WHERE id = v_id;
    ELSE
      INSERT INTO public.expenses (company_id, expense_date, supplier_name, category, description, amount_incl, vat_claimable, reference, source, source_id, created_by)
      VALUES (l.company_id, l.txn_date, left(COALESCE(l.description, 'Bank'), 120), v_cat, p_note, -l.amount, v_vat, l.reference, 'bank', l.id, auth.uid())
      RETURNING id INTO v_id;
    END IF;
    UPDATE public.bank_lines SET status = 'matched', matched_expense_id = v_id, created_record = true, matched_by = auth.uid(), matched_at = now(), note = p_note, unmatched_reason = NULL WHERE id = l.id;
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
  ELSE
    UPDATE public.payments SET bank_line_id = NULL
     WHERE bank_line_id = l.id OR id = l.matched_payment_id;
  END IF;
  IF l.created_record AND l.matched_expense_id IS NOT NULL THEN
    UPDATE public.expenses SET status = 'archived' WHERE id = l.matched_expense_id;
  END IF;
  UPDATE public.bank_lines SET status = 'new', matched_payment_id = NULL, matched_expense_id = NULL, matched_bill_payment_id = NULL,
    matched_credit_invoice_id = NULL, matched_credit_amount = NULL, created_record = false, matched_by = NULL, matched_at = NULL, allocated_amount = 0
  WHERE id = l.id;
END $function$;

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
      UNION ALL
      SELECT 'payment', m.payment_id,
             m.payment_invoice_number || ' + credit on ' || m.credit_invoice_number,
             m.customer_name, l.amount, NULL::date, 90
        FROM public.bank_payment_credit_matches(l.id) m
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

REVOKE ALL ON FUNCTION public._bank_credit_incl(numeric, numeric, numeric, text) FROM public, anon;
REVOKE ALL ON FUNCTION public._bank_overpayment_credit_lines(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.bank_payment_credit_matches(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public._bank_payment_credit_note(numeric, text, numeric, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.allocate_bank_line_if_clear(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.confirm_bank_line(uuid, text, uuid, text, boolean, text, numeric) FROM public, anon;
REVOKE ALL ON FUNCTION public.unmatch_bank_line(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.bank_match_suggestions(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.allocate_bank_line_if_clear(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_bank_line(uuid, text, uuid, text, boolean, text, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unmatch_bank_line(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_match_suggestions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_payment_credit_matches(uuid) TO authenticated, service_role;

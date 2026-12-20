-- Rollback for 20261220233000_bank_allocate_existing_payment.sql
-- Restores the previous ingest, allocate, confirm and unmatch functions.
-- Does not delete payment or expense rows. Does not drop owner_drawings expenses already recorded.

DROP POLICY IF EXISTS fnb_alert_review_office_read ON public.fnb_alert_review;
DROP TABLE IF EXISTS public.fnb_alert_review;
DROP FUNCTION IF EXISTS public.store_fnb_alert_review(text, text, text, text, text, uuid, timestamptz);
DROP INDEX IF EXISTS public.fnb_alert_movements_alert_key_uq;

ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_category_check;
ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_category_check CHECK (category IN (
    'materials','equipment','subcontractor','fuel_travel','vehicle','tools','rent','utilities',
    'telecoms','insurance','professional_fees','bank_charges','marketing','office','other'
  ));

-- Restore the previous function bodies.
-- parse / allocate / ingest / confirm come from 20261220220000_fnb_alert_ingest.sql
-- record_fnb_alert_movement and unmatch come from 20261220213000_bank_split_sent_invoice_payment.sql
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
  IF t IS NULL OR btrim(t) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'empty alert');
  END IF;
  v_amt := NULLIF(substring(t from 'R([0-9]+(?:\.[0-9]{1,2})?)'), '')::numeric;
  IF v_amt IS NULL OR v_amt <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no amount');
  END IF;
  IF t ~* 'paid from|reserved for purchase|paid from Current' THEN
    v_sign := -1;
  ELSIF t ~* 'paid to' THEN
    v_sign := 1;
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'not a credit or debit alert');
  END IF;
  v_acct := substring(t from 'a/c\.\.([0-9]{4,})');
  IF v_acct IS NULL THEN
    v_acct := substring(t from '([0-9]{6,})');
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

CREATE OR REPLACE FUNCTION public.allocate_bank_line_if_clear(p_line uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  l public.bank_lines%ROWTYPE;
  v_left numeric;
  v_matches int;
  v_target uuid;
  v_cat text;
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
  SELECT count(*) INTO v_matches
    FROM public.expenses e
   WHERE e.company_id = l.company_id AND e.status = 'active'
     AND ABS(e.amount_incl + l.amount) < 0.01
     AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_expense_id = e.id);
  IF v_matches = 1 THEN
    SELECT e.id INTO v_target
      FROM public.expenses e
     WHERE e.company_id = l.company_id AND e.status = 'active'
       AND ABS(e.amount_incl + l.amount) < 0.01
       AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_expense_id = e.id)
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
     AND NOT EXISTS (SELECT 1 FROM public.bank_lines b WHERE b.matched_expense_id = e.id);
  UPDATE public.bank_lines SET unmatched_reason = CASE
    WHEN v_matches > 1 THEN 'More than one expense matches this spend. It stays unallocated until a person chooses.'
    ELSE 'No expense, supplier bill, or clear category matches this spend.'
  END WHERE id = l.id;
  RETURN jsonb_build_object('allocated', false, 'reason', (SELECT unmatched_reason FROM public.bank_lines WHERE id = l.id));
END $function$;

CREATE OR REPLACE FUNCTION public.ingest_fnb_alert_email(
  p_alert_key text, p_subject text, p_body text DEFAULT NULL, p_received_at timestamptz DEFAULT now()
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  parsed jsonb;
  v_co uuid;
  v_alert uuid;
  v_line uuid;
  v_alloc jsonb;
BEGIN
  parsed := public.parse_fnb_alert_email(p_subject, p_body);
  IF coalesce((parsed->>'ok')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'reason', parsed->>'reason');
  END IF;
  v_co := public.company_for_fnb_account(parsed->>'account_ref');
  IF v_co IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'No single company owns this FNB account. Massair CT and Massair Ind CC stay separate.');
  END IF;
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

CREATE OR REPLACE FUNCTION public.confirm_bank_line(p_line uuid, p_kind text, p_target uuid DEFAULT NULL, p_category text DEFAULT 'other', p_vat_claimable boolean DEFAULT true, p_note text DEFAULT NULL, p_amount numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l public.bank_lines%ROWTYPE; v_id uuid; v_out numeric; v_inv record; v_left numeric; v_amt numeric; b public.supplier_bills%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.bank_lines WHERE id = p_line FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Line not found'; END IF;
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
      unmatched_reason = NULL,
      status = CASE WHEN round(coalesce(allocated_amount,0) + v_amt, 2) >= amount - 0.01 THEN 'matched' ELSE 'new' END
    WHERE id = l.id;
  ELSIF p_kind = 'payment' THEN
    IF NOT EXISTS (SELECT 1 FROM public.payments p JOIN public.invoices i ON i.id = p.invoice_id WHERE p.id = p_target AND i.company_id = l.company_id
                   AND p.status IN ('paid','succeeded','completed') AND ABS(p.amount - l.amount) < 0.01) THEN
      RAISE EXCEPTION 'Payment not found or amount differs'; END IF;
    UPDATE public.bank_lines SET status = 'matched', matched_payment_id = p_target, allocated_amount = amount, matched_by = auth.uid(), matched_at = now(), note = p_note, unmatched_reason = NULL WHERE id = l.id;
  ELSIF p_kind = 'expense' THEN
    IF NOT EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = p_target AND e.company_id = l.company_id AND e.status = 'active' AND ABS(e.amount_incl + l.amount) < 0.01) THEN
      RAISE EXCEPTION 'Expense not found or amount differs'; END IF;
    UPDATE public.bank_lines SET status = 'matched', matched_expense_id = p_target, matched_by = auth.uid(), matched_at = now(), note = p_note, unmatched_reason = NULL WHERE id = l.id;
  ELSIF p_kind = 'supplier_bill' THEN
    IF l.amount >= 0 THEN RAISE EXCEPTION 'Only money out can pay a supplier bill'; END IF;
    SELECT * INTO b FROM public.supplier_bills WHERE id = p_target AND company_id = l.company_id FOR UPDATE;
    IF b.id IS NULL THEN RAISE EXCEPTION 'Bill not found'; END IF;
    IF coalesce(b.status, '') = 'void' THEN RAISE EXCEPTION 'Bill is void'; END IF;
    v_out := round(coalesce(b.amount_incl, 0) - coalesce(b.amount_paid, 0), 2);
    IF -l.amount > v_out + 0.01 THEN RAISE EXCEPTION 'Amount R% is more than the R% still owed', -l.amount, v_out; END IF;
    INSERT INTO public.supplier_bill_payments (bill_id, company_id, amount, paid_date, method, reference, bank_line_id, created_by)
    VALUES (b.id, l.company_id, -l.amount, l.txn_date, 'eft', left(concat_ws(' ', l.reference, l.description), 200), l.id, auth.uid())
    RETURNING id INTO v_id;
    UPDATE public.bank_lines SET status = 'matched', matched_bill_payment_id = v_id, created_record = true, matched_by = auth.uid(), matched_at = now(),
      note = coalesce(p_note, 'Supplier bill ' || coalesce(b.bill_number, '')), unmatched_reason = NULL WHERE id = l.id;
  ELSIF p_kind = 'new_expense' THEN
    IF l.amount >= 0 THEN RAISE EXCEPTION 'Only money out can become an expense'; END IF;
    INSERT INTO public.expenses (company_id, expense_date, supplier_name, category, description, amount_incl, vat_claimable, reference, source, source_id, created_by)
    VALUES (l.company_id, l.txn_date, left(COALESCE(l.description, 'Bank'), 120), COALESCE(p_category, 'other'), p_note, -l.amount, COALESCE(p_vat_claimable, true), l.reference, 'bank', l.id, auth.uid())
    RETURNING id INTO v_id;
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
  END IF;
  IF l.created_record AND l.matched_expense_id IS NOT NULL THEN
    UPDATE public.expenses SET status = 'archived' WHERE id = l.matched_expense_id;
  END IF;
  UPDATE public.bank_lines SET status = 'new', matched_payment_id = NULL, matched_expense_id = NULL, created_record = false, matched_by = NULL, matched_at = NULL, allocated_amount = 0 WHERE id = l.id;
END $function$;


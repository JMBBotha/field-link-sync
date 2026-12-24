-- Separate expected date for retention. Does not change payment amounts or statuses.
-- Deposit stays on invoices.expected_deposit_date. Retention does not reuse that column.
-- pay_expect_invoice may store part 'retention' so Home can keep its own override.
-- A still-expected cash-flow receipt keeps its status and amount; only expected_date may move.
-- Not applied to the live database from this draft. Rollback: supabase/rollback/20261220220000_expected_retention_date_rollback.sql

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS expected_retention_date date;

ALTER TABLE public.pay_expect_invoice DROP CONSTRAINT IF EXISTS pay_expect_invoice_part_check;
ALTER TABLE public.pay_expect_invoice
  ADD CONSTRAINT pay_expect_invoice_part_check CHECK (part IN ('deposit', 'final', 'retention'));

CREATE OR REPLACE FUNCTION public.save_pay_expect_invoice(
  p_invoice uuid, p_part text, p_expected_on date DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE v_co uuid; v_part text := lower(btrim(coalesce(p_part, '')));
BEGIN
  SELECT company_id INTO v_co FROM public.invoices WHERE id = p_invoice;
  IF v_co IS NULL THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE = '42501'; END IF;
  PERFORM public._pay_expect_admin(v_co);
  IF v_part NOT IN ('deposit', 'final', 'retention') THEN RAISE EXCEPTION 'Kind must be deposit, final or retention' USING ERRCODE = '22023'; END IF;
  IF p_expected_on IS NULL THEN
    DELETE FROM public.pay_expect_invoice WHERE invoice_id = p_invoice AND part = v_part;
    RETURN jsonb_build_object('cleared', true);
  END IF;
  INSERT INTO public.pay_expect_invoice (invoice_id, part, company_id, expected_on, updated_by)
  VALUES (p_invoice, v_part, v_co, p_expected_on, auth.uid())
  ON CONFLICT (invoice_id, part) DO UPDATE SET expected_on = EXCLUDED.expected_on, updated_by = auth.uid(), updated_at = now();
  RETURN jsonb_build_object('invoice_id', p_invoice, 'part', v_part, 'expected_on', p_expected_on);
END
$fn$;

-- One tap-save for a deposit, final, or retention expected date.
-- Writes only date columns. Amounts, invoice status, and payment rows stay as they are.
CREATE OR REPLACE FUNCTION public.set_invoice_expected_part_date(
  p_invoice uuid, p_part text, p_date date
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_co uuid;
  v_part text := lower(btrim(coalesce(p_part, '')));
  v_dep date;
  v_ret date;
BEGIN
  SELECT company_id, expected_deposit_date, expected_retention_date
    INTO v_co, v_dep, v_ret
    FROM public.invoices WHERE id = p_invoice;
  IF v_co IS NULL THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE = '42501'; END IF;
  PERFORM public._pay_expect_admin(v_co);
  IF v_part NOT IN ('deposit', 'final', 'retention') THEN
    RAISE EXCEPTION 'Kind must be deposit, final or retention' USING ERRCODE = '22023';
  END IF;
  IF p_date IS NULL OR p_date < DATE '2000-01-01' OR p_date > (CURRENT_DATE + INTERVAL '5 years') THEN
    RAISE EXCEPTION 'Expected date is required' USING ERRCODE = '22023';
  END IF;

  IF v_part = 'deposit' THEN
    UPDATE public.invoices SET expected_deposit_date = p_date WHERE id = p_invoice;
  ELSIF v_part = 'retention' THEN
    -- Retention has its own date. The deposit date is left alone.
    UPDATE public.invoices SET expected_retention_date = p_date WHERE id = p_invoice;
  ELSE
    UPDATE public.invoices SET expected_final_date = p_date WHERE id = p_invoice;
  END IF;

  IF to_regclass('public.pay_expect_invoice') IS NOT NULL THEN
    INSERT INTO public.pay_expect_invoice (invoice_id, part, company_id, expected_on, updated_by)
    VALUES (p_invoice, v_part, v_co, p_date, auth.uid())
    ON CONFLICT (invoice_id, part) DO UPDATE SET expected_on = EXCLUDED.expected_on, updated_by = auth.uid(), updated_at = now();
  END IF;

  -- Cash-flow dates only. Status, amount, and received fields stay unchanged.
  IF to_regclass('public.cf_receipts') IS NOT NULL THEN
    IF v_part = 'deposit' THEN
      UPDATE public.cf_receipts
         SET expected_date = p_date, dates_edited = true
       WHERE invoice_id = p_invoice AND company_id = v_co AND part = 'deposit' AND status = 'expected';
    ELSIF v_part = 'retention' THEN
      UPDATE public.cf_receipts
         SET expected_date = p_date, dates_edited = true
       WHERE invoice_id = p_invoice AND company_id = v_co AND part = 'final' AND status = 'expected';
    ELSE
      UPDATE public.cf_receipts
         SET expected_date = p_date, dates_edited = true
       WHERE invoice_id = p_invoice AND company_id = v_co AND part IN ('final', 'full') AND status = 'expected';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'invoice_id', p_invoice,
    'part', v_part,
    'expected_on', p_date,
    'expected_deposit_date', CASE WHEN v_part = 'deposit' THEN p_date ELSE v_dep END,
    'expected_retention_date', CASE WHEN v_part = 'retention' THEN p_date ELSE v_ret END
  );
END
$fn$;

REVOKE ALL ON FUNCTION public.set_invoice_expected_part_date(uuid, text, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_invoice_expected_part_date(uuid, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_pay_expect_invoice(uuid, text, date) TO authenticated;

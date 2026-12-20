-- Rollback for 20261220220000_expected_retention_date.sql
-- Drops the retention date column. Does not change payment amounts or statuses.

DROP FUNCTION IF EXISTS public.set_invoice_expected_part_date(uuid, text, date);

DELETE FROM public.pay_expect_invoice WHERE part = 'retention';
ALTER TABLE public.pay_expect_invoice DROP CONSTRAINT IF EXISTS pay_expect_invoice_part_check;
ALTER TABLE public.pay_expect_invoice
  ADD CONSTRAINT pay_expect_invoice_part_check CHECK (part IN ('deposit', 'final'));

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
  IF v_part NOT IN ('deposit', 'final') THEN RAISE EXCEPTION 'Kind must be deposit or final' USING ERRCODE = '22023'; END IF;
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

ALTER TABLE public.invoices DROP COLUMN IF EXISTS expected_retention_date;

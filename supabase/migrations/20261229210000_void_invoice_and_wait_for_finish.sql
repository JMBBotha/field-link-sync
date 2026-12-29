-- Void invoice (keep the number) and per-user Mandy "Don't interrupt me".
-- Does not void any existing invoice. Apply this file, then redeploy mandy-realtime.

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS void_reason text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS voided_at timestamptz;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS voided_by uuid;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS mandy_wait_for_finish boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.set_mandy_wait_for_finish(p_on boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  UPDATE public.profiles
     SET mandy_wait_for_finish = coalesce(p_on, false), updated_at = now()
   WHERE id = auth.uid();
  RETURN coalesce(p_on, false);
END;
$$;
REVOKE ALL ON FUNCTION public.set_mandy_wait_for_finish(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_mandy_wait_for_finish(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.void_invoice(p_invoice_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  inv public.invoices;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_paid numeric := 0;
  v_followups int := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Give a reason for voiding this invoice'; END IF;
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can void invoices'; END IF;

  SELECT * INTO inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  IF inv.company_id IS DISTINCT FROM public.caller_company_id() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF lower(coalesce(inv.status, '')) IN ('void', 'cancelled', 'canceled') THEN
    RAISE EXCEPTION 'Invoice % is already void', coalesce(inv.invoice_number, '');
  END IF;
  IF lower(coalesce(inv.status, '')) IN ('paid', 'partially_paid', 'part_paid') THEN
    RAISE EXCEPTION 'This invoice has payments. Use a credit note instead of voiding.';
  END IF;
  IF lower(coalesce(inv.status, '')) NOT IN ('draft', 'sent', 'overdue', 'viewed') THEN
    RAISE EXCEPTION 'Only draft and sent invoices with no payments can be voided';
  END IF;

  SELECT coalesce(sum(amount), 0) INTO v_paid
    FROM public.payments
   WHERE invoice_id = inv.id
     AND coalesce(amount, 0) > 0
     AND (status IN ('paid', 'succeeded', 'completed') OR (status IS NULL AND gateway = 'manual') OR status IS NULL);
  IF v_paid > 0.005 OR EXISTS (SELECT 1 FROM public.payments WHERE invoice_id = inv.id AND coalesce(amount, 0) > 0) THEN
    RAISE EXCEPTION 'This invoice has payments. Use a credit note instead of voiding.';
  END IF;

  UPDATE public.invoices
     SET status = 'void',
         void_reason = v_reason,
         voided_at = now(),
         voided_by = auth.uid(),
         updated_at = now()
   WHERE id = inv.id;

  UPDATE public.payment_followups
     SET status = 'cancelled', decision_note = 'invoice voided'
   WHERE invoice_id = inv.id AND status IN ('pending', 'approved');
  GET DIAGNOSTICS v_followups = ROW_COUNT;

  INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES (
    'invoices', inv.id, 'update',
    jsonb_build_object('status', inv.status, 'invoice_number', inv.invoice_number),
    jsonb_build_object('event', 'void', 'status', 'void', 'reason', v_reason, 'invoice_number', inv.invoice_number),
    auth.uid(), inv.company_id
  );

  RETURN jsonb_build_object(
    'voided', true,
    'invoice_id', inv.id,
    'invoice_number', inv.invoice_number,
    'status', 'void',
    'reason', v_reason,
    'followups_cancelled', v_followups
  );
END;
$$;
REVOKE ALL ON FUNCTION public.void_invoice(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_invoice(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.recalc_invoice_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_invoice_id uuid;
  v_total numeric;
  v_paid numeric;
  v_status text;
BEGIN
  v_invoice_id := COALESCE(NEW.invoice_id, OLD.invoice_id);
  IF v_invoice_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT grand_total, status INTO v_total, v_status FROM public.invoices WHERE id = v_invoice_id;
  IF v_total IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF lower(coalesce(v_status, '')) IN ('void', 'cancelled', 'canceled') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
  FROM public.payments
  WHERE invoice_id = v_invoice_id
    AND status IN ('paid', 'succeeded', 'completed');

  UPDATE public.invoices
  SET status = CASE
        WHEN v_paid + 0.005 >= v_total AND v_total > 0 THEN 'paid'
        WHEN v_paid > 0 THEN 'partially_paid'
        WHEN status IN ('paid', 'partially_paid') THEN 'sent'
        ELSE status
      END,
      paid_date = CASE WHEN v_paid + 0.005 >= v_total AND v_total > 0 THEN COALESCE(paid_date, CURRENT_DATE) ELSE NULL END,
      updated_at = now()
  WHERE id = v_invoice_id;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_void_invoice_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM public.invoices WHERE id = NEW.invoice_id;
  IF lower(coalesce(v_status, '')) IN ('void', 'cancelled', 'canceled') THEN
    RAISE EXCEPTION 'This invoice is void. Use a credit note instead of recording a payment.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_void_invoice_payment ON public.payments;
CREATE TRIGGER trg_guard_void_invoice_payment
  BEFORE INSERT OR UPDATE OF invoice_id, amount, status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_void_invoice_payment();

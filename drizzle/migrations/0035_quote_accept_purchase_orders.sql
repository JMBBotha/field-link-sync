-- 0035: Purchase order on quote accept (Johan 14 Dec 2026 07:47 SAST).
-- "I would like a purchase order to be created for that quote with a PO number, and that purchase order should go
--  into our liabilities until that unit has been purchased and is in stock."
-- PREVIEW (branch preview/purchase-orders-2026-12-14). NOT APPLIED. Apply only after Johan's go-live word.
--
-- Extends the existing purchase_orders feature (0012/20261012, 20261123). Nothing parallel is built.
--  1. When a quote becomes accepted, a DRAFT purchase order is made per supplier from the quote's catalogue lines
--     (units and materials, supplier cost price). Number: PO-<quote number>-01, -02 … (same style as the job POs).
--     Labour lines and our own fixed-price lists (MASSAIR …) are left out. Nothing is emailed. Acceptance never fails
--     because of this: any error is caught and the quote is still accepted.
--  2. create_draft_pos_for_quote(quote) lets the office make the same draft for a quote that was accepted before this
--     went live (office roles only, same rule as the other PO functions).
--  3. The PO is linked to the quote's invoice and job as soon as they exist (now or later), so Cash-flow health uses
--     the PO lines instead of its estimate and the job page sees the PO (no duplicate job-shortage PO).
--  4. Status changes keep Cash-flow health in step: Ordered/Sent -> that line is "Ordered", Received -> "In stock".
--     Received stamps received_at; the live trigger trg_po_received_bill already adds a draft supplier bill.
--     A received PO cannot be moved back.
-- Stock ledger rule (WALDA, 5 Nov) is unchanged: stock_movements 'receive' rows still come from the supplier
-- invoice in Supplier docs. This migration writes no stock_movements.
-- Rollback: drizzle/rollback/0035_quote_accept_purchase_orders_rollback.sql

ALTER TABLE public.purchase_orders ADD COLUMN IF NOT EXISTS received_at timestamptz;
COMMENT ON COLUMN public.purchase_orders.received_at IS 'Set when the PO is marked Received (goods in). Null before that.';

ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_source_chk;
ALTER TABLE public.purchase_orders
  ADD CONSTRAINT purchase_orders_source_chk
  CHECK (source IS NULL OR source IN ('job_shortage', 'invoice', 'quote_accept'));

CREATE INDEX IF NOT EXISTS purchase_orders_company_status_idx ON public.purchase_orders(company_id, status);

-- Which catalogue lines go on a supplier PO: not labour, not our own fixed install price list.
CREATE OR REPLACE FUNCTION public._po_line_orderable(p_product_type text, p_supplier_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(p_product_type, '') <> 'labour'
     AND coalesce(p_supplier_name, '') !~* '^\s*massair';
$$;
REVOKE ALL ON FUNCTION public._po_line_orderable(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._po_line_orderable(text, text) TO authenticated;

-- Internal. Draft POs for one quote, one per supplier. Idempotent: a quote that already has a live PO is skipped.
CREATE OR REPLACE FUNCTION public._po_drafts_for_quote(p_quote uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q public.quotes%ROWTYPE;
  v_job uuid;
  v_inv uuid;
  v_client text;
  v_deliver text;
  s record;
  v_po uuid;
  v_n int;
  v_seq int;
  v_num text;
  v_ref text;
  v_sub numeric;
  v_try int;
  v_made jsonb := '[]'::jsonb;
  v_nocost int := 0;
BEGIN
  SELECT * INTO v_q FROM public.quotes WHERE id = p_quote;
  IF v_q.id IS NULL OR v_q.company_id IS NULL THEN
    RETURN jsonb_build_object('created', '[]'::jsonb, 'skipped', 'quote not found');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('unit-po'), hashtext(v_q.company_id::text));
  IF EXISTS (SELECT 1 FROM public.purchase_orders
              WHERE quote_id = v_q.id AND company_id = v_q.company_id AND status <> 'cancelled') THEN
    RETURN jsonb_build_object('created', '[]'::jsonb, 'skipped', 'quote already has a purchase order');
  END IF;

  SELECT id INTO v_job FROM public.jobs
   WHERE quote_id = v_q.id AND company_id = v_q.company_id AND coalesce(status, '') <> 'cancelled'
   ORDER BY created_at LIMIT 1;
  SELECT id INTO v_inv FROM public.invoices
   WHERE quote_id = v_q.id AND company_id = v_q.company_id
     AND coalesce(status, '') NOT IN ('cancelled', 'void') AND archived_at IS NULL
   ORDER BY created_at LIMIT 1;
  SELECT c.name INTO v_client FROM public.customers c WHERE c.id = v_q.customer_id;
  SELECT nullif(array_to_string(p.address_lines, ', '), '') INTO v_deliver
    FROM public.company_profiles p WHERE p.id = public.default_company_profile(v_q.company_id);
  v_ref := regexp_replace(coalesce(v_q.quote_number, 'QUOTE'), '[^A-Za-z0-9-]', '', 'g');

  FOR s IN
    SELECT sp.supplier_id, min(coalesce(qi.sort_order, 0)) AS first_sort
      FROM public.quote_items qi
      JOIN public.supplier_products sp ON sp.id = qi.product_id
      JOIN public.suppliers su ON su.id = sp.supplier_id
     WHERE qi.quote_id = v_q.id
       AND coalesce(qi.quantity, 0) > 0
       AND public._po_line_orderable(sp.product_type, su.name)
     GROUP BY sp.supplier_id
     ORDER BY 2, 1
  LOOP
    SELECT count(*) INTO v_n FROM public.purchase_orders WHERE quote_id = v_q.id AND company_id = v_q.company_id;
    v_po := NULL;
    FOR v_try IN 1..20 LOOP
      BEGIN
        SELECT coalesce(max(seq), 0) + 1 INTO v_seq FROM public.purchase_orders WHERE company_id = v_q.company_id;
        v_num := 'PO-' || v_ref || '-' || lpad((v_n + v_try)::text, 2, '0');
        INSERT INTO public.purchase_orders (
          company_id, supplier_id, po_number, seq, status, source, quote_id, invoice_id, job_id, customer_id,
          client_name, job_reference, supplier_account_number, supplier_emails, deliver_to, notes
        )
        SELECT v_q.company_id, su.id, v_num, v_seq, 'draft', 'quote_accept', v_q.id, v_inv, v_job, v_q.customer_id,
               coalesce(v_client, v_q.customer_name), v_q.quote_number,
               su.our_account_number,
               CASE WHEN cardinality(su.order_emails) > 0 THEN su.order_emails
                    WHEN su.main_email IS NOT NULL AND length(trim(su.main_email)) > 0 THEN ARRAY[lower(trim(su.main_email))]
                    ELSE '{}'::text[] END,
               v_deliver,
               'Send invoices and delivery notes to: accounts@0800becool.co.za'
          FROM public.suppliers su WHERE su.id = s.supplier_id
        RETURNING id INTO v_po;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        v_po := NULL;
      END;
    END LOOP;
    IF v_po IS NULL THEN RAISE EXCEPTION 'Could not number the purchase order for %', v_q.quote_number; END IF;

    INSERT INTO public.purchase_order_items (
      po_id, product_id, quote_item_id, model_code, description, qty, unit_cost_excl_vat, line_total_excl_vat, sort_order
    )
    SELECT v_po, sp.id, qi.id, sp.product_code,
           coalesce(nullif(sp.short_name, ''), nullif(sp.description, ''), qi.item_name),
           qi.quantity, round(coalesce(sp.cost_price, 0), 2), round(coalesce(sp.cost_price, 0) * qi.quantity, 2),
           coalesce(qi.sort_order, 0)
      FROM public.quote_items qi
      JOIN public.supplier_products sp ON sp.id = qi.product_id
      JOIN public.suppliers su ON su.id = sp.supplier_id
     WHERE qi.quote_id = v_q.id
       AND sp.supplier_id = s.supplier_id
       AND coalesce(qi.quantity, 0) > 0
       AND public._po_line_orderable(sp.product_type, su.name);
    v_nocost := v_nocost + (SELECT count(*) FROM public.purchase_order_items WHERE po_id = v_po AND unit_cost_excl_vat = 0);

    SELECT coalesce(sum(line_total_excl_vat), 0) INTO v_sub FROM public.purchase_order_items WHERE po_id = v_po;
    UPDATE public.purchase_orders
       SET subtotal = v_sub, vat_amount = round(v_sub * 0.15, 2), total = v_sub + round(v_sub * 0.15, 2), updated_at = now()
     WHERE id = v_po;
    v_made := v_made || jsonb_build_object('id', v_po, 'po_number', v_num);
  END LOOP;

  IF jsonb_array_length(v_made) > 0 AND v_job IS NOT NULL THEN
    UPDATE public.jobs SET awaiting_stock = true WHERE id = v_job AND company_id = v_q.company_id;
  END IF;
  RETURN jsonb_build_object('created', v_made, 'lines_without_cost', v_nocost);
END $$;
REVOKE ALL ON FUNCTION public._po_drafts_for_quote(uuid) FROM PUBLIC, anon, authenticated;

-- Office button: same draft for a quote accepted before this went live.
CREATE OR REPLACE FUNCTION public.create_draft_pos_for_quote(p_quote uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_q public.quotes%ROWTYPE;
BEGIN
  SELECT * INTO v_q FROM public.quotes WHERE id = p_quote;
  IF v_q.id IS NULL THEN RAISE EXCEPTION 'Quote not found'; END IF;
  IF NOT public.po_office_ok(v_q.company_id) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT (v_q.status = 'accepted' OR v_q.accepted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Purchase orders are for an accepted quote';
  END IF;
  RETURN public._po_drafts_for_quote(v_q.id);
END $$;
REVOKE ALL ON FUNCTION public.create_draft_pos_for_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_draft_pos_for_quote(uuid) TO authenticated;

-- Quote accepted -> draft PO. Never blocks the acceptance.
CREATE OR REPLACE FUNCTION public.trg_po_on_quote_accept()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted' AND NEW.company_id IS NOT NULL THEN
    BEGIN
      PERFORM public._po_drafts_for_quote(NEW.id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Draft purchase order for quote % not created: %', NEW.quote_number, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_po_on_quote_accept() FROM PUBLIC, anon, authenticated;
-- zz: runs after on_quote_accepted (which makes the invoice), so the PO links to it straight away.
DROP TRIGGER IF EXISTS trg_zz_po_on_quote_accept ON public.quotes;
CREATE TRIGGER trg_zz_po_on_quote_accept AFTER UPDATE OF status ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.trg_po_on_quote_accept();

-- Invoice or job made later for the quote -> link the quote's POs to it.
CREATE OR REPLACE FUNCTION public.trg_po_link_quote_invoice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.quote_id IS NOT NULL AND coalesce(NEW.status, '') NOT IN ('cancelled', 'void') THEN
    UPDATE public.purchase_orders SET invoice_id = NEW.id, updated_at = now()
     WHERE quote_id = NEW.quote_id AND company_id = NEW.company_id AND invoice_id IS NULL AND status <> 'cancelled';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_po_link_quote_invoice() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_po_link_quote_invoice ON public.invoices;
CREATE TRIGGER trg_po_link_quote_invoice AFTER INSERT OR UPDATE OF quote_id ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_po_link_quote_invoice();

CREATE OR REPLACE FUNCTION public.trg_po_link_quote_job()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  IF NEW.quote_id IS NOT NULL AND coalesce(NEW.status, '') <> 'cancelled' THEN
    UPDATE public.purchase_orders SET job_id = NEW.id, updated_at = now()
     WHERE quote_id = NEW.quote_id AND company_id = NEW.company_id AND job_id IS NULL AND status <> 'cancelled';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 AND EXISTS (SELECT 1 FROM public.purchase_orders WHERE job_id = NEW.id AND status NOT IN ('received', 'cancelled'))
       AND NOT coalesce(NEW.awaiting_stock, false) THEN
      UPDATE public.jobs SET awaiting_stock = true WHERE id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_po_link_quote_job() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_po_link_quote_job ON public.jobs;
CREATE TRIGGER trg_po_link_quote_job AFTER INSERT OR UPDATE OF quote_id ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.trg_po_link_quote_job();

-- Status stamps + guard: Received is final.
CREATE OR REPLACE FUNCTION public.trg_po_status_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'received' THEN
      RAISE EXCEPTION 'Purchase order % is already received', OLD.po_number;
    END IF;
    IF NEW.status IN ('sent', 'ordered') THEN NEW.sent_at := coalesce(NEW.sent_at, now()); END IF;
    IF NEW.status = 'received' THEN
      NEW.sent_at := coalesce(NEW.sent_at, now());
      NEW.received_at := coalesce(NEW.received_at, now());
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_po_status_stamp ON public.purchase_orders;
CREATE TRIGGER trg_po_status_stamp BEFORE UPDATE OF status ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_po_status_stamp();

-- Status -> Cash-flow health lines (cf_commitments 'po:<item id>') and the job's waiting-for-stock flag.
CREATE OR REPLACE FUNCTION public.trg_po_status_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status IN ('sent', 'ordered') THEN
    UPDATE public.cf_commitments c SET status = 'ordered_paid', updated_at = now()
      FROM public.purchase_order_items it
     WHERE it.po_id = NEW.id AND c.company_id = NEW.company_id AND c.source_key = 'po:' || it.id AND c.status = 'needed';
  ELSIF NEW.status = 'received' THEN
    UPDATE public.cf_commitments c SET status = 'in_stock', updated_at = now()
      FROM public.purchase_order_items it
     WHERE it.po_id = NEW.id AND c.company_id = NEW.company_id AND c.source_key = 'po:' || it.id
       AND c.status IN ('needed', 'ordered_paid');
  END IF;
  IF NEW.job_id IS NOT NULL AND NEW.status IN ('received', 'cancelled')
     AND NOT EXISTS (SELECT 1 FROM public.purchase_orders
                      WHERE job_id = NEW.job_id AND id <> NEW.id AND status NOT IN ('received', 'cancelled')) THEN
    UPDATE public.jobs SET awaiting_stock = false WHERE id = NEW.job_id AND awaiting_stock;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_po_status_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_po_status_sync ON public.purchase_orders;
CREATE TRIGGER trg_po_status_sync AFTER UPDATE OF status ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_po_status_sync();

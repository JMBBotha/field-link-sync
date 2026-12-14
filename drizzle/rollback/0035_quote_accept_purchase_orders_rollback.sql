-- Rollback for 0035_quote_accept_purchase_orders.sql. Purchase orders already made stay (they are records); only the
-- automation is removed. received_at and the 'quote_accept' source stay too so existing rows remain valid.
DROP TRIGGER IF EXISTS trg_zz_po_on_quote_accept ON public.quotes;
DROP TRIGGER IF EXISTS trg_po_link_quote_invoice ON public.invoices;
DROP TRIGGER IF EXISTS trg_po_link_quote_job ON public.jobs;
DROP TRIGGER IF EXISTS trg_po_status_stamp ON public.purchase_orders;
DROP TRIGGER IF EXISTS trg_po_status_sync ON public.purchase_orders;
DROP FUNCTION IF EXISTS public.trg_po_on_quote_accept();
DROP FUNCTION IF EXISTS public.trg_po_link_quote_invoice();
DROP FUNCTION IF EXISTS public.trg_po_link_quote_job();
DROP FUNCTION IF EXISTS public.trg_po_status_stamp();
DROP FUNCTION IF EXISTS public.trg_po_status_sync();
DROP FUNCTION IF EXISTS public.create_draft_pos_for_quote(uuid);
DROP FUNCTION IF EXISTS public._po_drafts_for_quote(uuid);
DROP FUNCTION IF EXISTS public._po_line_orderable(text, text);
DROP INDEX IF EXISTS public.purchase_orders_company_status_idx;

-- Evaluate master-catalogue read RLS once per statement, not once per row.
-- live_supplier_products is a security_invoker view over supplier_products
-- (and filters pdf_uploads; the quote builder also embeds suppliers).
-- can_read_master_catalog() looks up companies / company_network_members, so a
-- per-row policy made a ~791-row catalog read take 1.6–4s and starved
-- quote_items, quotes, quote_lock_state and get_my_earnings (57014).
-- Rollback: supabase/manual/20261207143000_catalog_rls_initplan_rollback.sql

DROP POLICY IF EXISTS "Master catalogue read" ON public.supplier_products;
CREATE POLICY "Master catalogue read" ON public.supplier_products
  FOR SELECT TO authenticated
  USING ((SELECT public.can_read_master_catalog(auth.uid())));

DROP POLICY IF EXISTS "Master catalogue read" ON public.pdf_uploads;
CREATE POLICY "Master catalogue read" ON public.pdf_uploads
  FOR SELECT TO authenticated
  USING ((SELECT public.can_read_master_catalog(auth.uid())));

DROP POLICY IF EXISTS "Master catalogue read" ON public.suppliers;
CREATE POLICY "Master catalogue read" ON public.suppliers
  FOR SELECT TO authenticated
  USING ((SELECT public.can_read_master_catalog(auth.uid())));

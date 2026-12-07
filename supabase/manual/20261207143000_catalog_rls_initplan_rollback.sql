-- MANUAL ROLLBACK - DO NOT RUN AS A MIGRATION
-- Restores unwrapped can_read_master_catalog() on the three catalogue read policies.

DROP POLICY IF EXISTS "Master catalogue read" ON public.supplier_products;
CREATE POLICY "Master catalogue read" ON public.supplier_products
  FOR SELECT TO authenticated
  USING (can_read_master_catalog(auth.uid()));

DROP POLICY IF EXISTS "Master catalogue read" ON public.pdf_uploads;
CREATE POLICY "Master catalogue read" ON public.pdf_uploads
  FOR SELECT TO authenticated
  USING (can_read_master_catalog(auth.uid()));

DROP POLICY IF EXISTS "Master catalogue read" ON public.suppliers;
CREATE POLICY "Master catalogue read" ON public.suppliers
  FOR SELECT TO authenticated
  USING (can_read_master_catalog(auth.uid()));

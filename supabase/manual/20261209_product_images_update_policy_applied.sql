-- Re-uploading a product photo (upsert) overwrites an existing file, which needs an UPDATE policy. The bucket only had INSERT/SELECT/DELETE.
-- Staff of the master company (admin or dispatcher) only. Function calls wrapped in (SELECT ...) so they run once per query.
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
DROP POLICY IF EXISTS "Staff can update product images" ON storage.objects;
CREATE POLICY "Staff can update product images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (SELECT public.is_master_company_user(auth.uid()))
    AND ((SELECT public.has_role(auth.uid(), 'admin'::public.app_role)) OR (SELECT public.has_role(auth.uid(), 'dispatcher'::public.app_role)))
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND (SELECT public.is_master_company_user(auth.uid()))
    AND ((SELECT public.has_role(auth.uid(), 'admin'::public.app_role)) OR (SELECT public.has_role(auth.uid(), 'dispatcher'::public.app_role)))
  );
COMMIT;

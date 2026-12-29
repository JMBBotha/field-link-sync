DROP TRIGGER IF EXISTS mandy_design_jobs_guard_t ON public.mandy_design_jobs;
DROP FUNCTION IF EXISTS public.mandy_design_jobs_guard();
DROP TABLE IF EXISTS public.mandy_design_jobs;
DROP POLICY IF EXISTS mandy_attach_select ON storage.objects;
DROP POLICY IF EXISTS mandy_attach_insert ON storage.objects;
DROP POLICY IF EXISTS mandy_attach_update ON storage.objects;
DROP POLICY IF EXISTS mandy_attach_delete ON storage.objects;
DROP FUNCTION IF EXISTS public.mandy_attachment_path_ok(text);
DELETE FROM storage.buckets WHERE id = 'mandy-attachments'
  AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'mandy-attachments');

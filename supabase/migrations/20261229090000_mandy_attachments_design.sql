-- Mandy chat attachments and design-desk jobs.
-- Private bucket, company + user folder, RLS by company.
-- Design jobs survive reloads. Massair CT and Massair Ind stay separate.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'mandy-attachments',
  'mandy-attachments',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.mandy_attachment_path_ok(_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.caller_company_id() IS NOT NULL
    AND split_part(_name, '/', 1) = public.caller_company_id()::text
    AND split_part(_name, '/', 2) = auth.uid()::text
    AND split_part(_name, '/', 3) <> ''
    AND position('/' in substr(_name, length(split_part(_name, '/', 1)) + length(split_part(_name, '/', 2)) + 3)) = 0;
$$;

REVOKE ALL ON FUNCTION public.mandy_attachment_path_ok(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mandy_attachment_path_ok(text) TO authenticated;

DROP POLICY IF EXISTS mandy_attach_select ON storage.objects;
DROP POLICY IF EXISTS mandy_attach_insert ON storage.objects;
DROP POLICY IF EXISTS mandy_attach_update ON storage.objects;
DROP POLICY IF EXISTS mandy_attach_delete ON storage.objects;

CREATE POLICY mandy_attach_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'mandy-attachments' AND public.mandy_attachment_path_ok(name));

CREATE POLICY mandy_attach_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'mandy-attachments' AND public.mandy_attachment_path_ok(name));

CREATE POLICY mandy_attach_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'mandy-attachments' AND public.mandy_attachment_path_ok(name))
  WITH CHECK (bucket_id = 'mandy-attachments' AND public.mandy_attachment_path_ok(name));

CREATE POLICY mandy_attach_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'mandy-attachments' AND public.mandy_attachment_path_ok(name));

CREATE TABLE IF NOT EXISTS public.mandy_design_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'reading', 'sizing', 'drawing', 'checking', 'ready', 'failed')),
  brief text NOT NULL DEFAULT '',
  client_name text,
  inputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  revisions jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_revision text,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  announced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mandy_design_jobs_company_user_idx
  ON public.mandy_design_jobs (company_id, user_id, updated_at DESC);

ALTER TABLE public.mandy_design_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mandy_design_jobs FROM anon;

CREATE POLICY mandy_design_select ON public.mandy_design_jobs
  FOR SELECT TO authenticated
  USING (company_id = public.caller_company_id() AND user_id = auth.uid());

CREATE POLICY mandy_design_insert ON public.mandy_design_jobs
  FOR INSERT TO authenticated
  WITH CHECK (company_id = public.caller_company_id() AND user_id = auth.uid());

CREATE POLICY mandy_design_update ON public.mandy_design_jobs
  FOR UPDATE TO authenticated
  USING (company_id = public.caller_company_id() AND user_id = auth.uid())
  WITH CHECK (company_id = public.caller_company_id() AND user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.mandy_design_jobs_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.company_id := OLD.company_id;
    NEW.user_id := OLD.user_id;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS mandy_design_jobs_guard_t ON public.mandy_design_jobs;
CREATE TRIGGER mandy_design_jobs_guard_t
  BEFORE INSERT OR UPDATE ON public.mandy_design_jobs
  FOR EACH ROW EXECUTE FUNCTION public.mandy_design_jobs_guard();

-- Rollback for 20261227230000_lifecycle_housekeeping.sql
-- Preview only. Do not apply to production from this preview PR.

DROP TRIGGER IF EXISTS jobs_unit_doc_gate ON public.jobs;
DROP TRIGGER IF EXISTS house_step_unit_doc_gate ON public.project_house_steps;
DROP TRIGGER IF EXISTS resolve_docs_to_follow_link ON public.supplier_job_document_links;
DROP TRIGGER IF EXISTS resolve_docs_to_follow_line ON public.supplier_job_document_lines;

DROP FUNCTION IF EXISTS public.admin_housekeeping_snapshot();
DROP FUNCTION IF EXISTS public.admin_housekeeping_summary();
DROP FUNCTION IF EXISTS public.sjd_pair_documents(uuid, uuid);
DROP FUNCTION IF EXISTS public.sjd_link_house(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.record_paid_in_full_review(uuid, text, int);
DROP FUNCTION IF EXISTS public.resolve_step_doc_exception(uuid, uuid);
DROP FUNCTION IF EXISTS public.log_step_doc_exception(text, uuid, uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.unit_docs_on_file(uuid, uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public.job_needs_unit_docs(uuid);
DROP FUNCTION IF EXISTS public._inv_settled_paid(uuid);
DROP FUNCTION IF EXISTS public._unit_doc_type_ok(text);
DROP FUNCTION IF EXISTS public._jobs_unit_doc_gate();
DROP FUNCTION IF EXISTS public._house_step_unit_doc_gate();
DROP FUNCTION IF EXISTS public._resolve_docs_to_follow();

DROP POLICY IF EXISTS housekeeping_snapshots_office ON public.housekeeping_snapshots;
DROP POLICY IF EXISTS paid_in_full_reviews_office ON public.paid_in_full_reviews;
DROP POLICY IF EXISTS step_doc_exceptions_office ON public.step_doc_exceptions;

DROP TABLE IF EXISTS public.housekeeping_snapshots;
DROP TABLE IF EXISTS public.paid_in_full_reviews;
DROP TABLE IF EXISTS public.step_doc_exceptions;

ALTER TABLE public.supplier_job_documents DROP COLUMN IF EXISTS paired_document_id;
DROP INDEX IF EXISTS public.sjd_paired_idx;

ALTER TABLE public.supplier_job_document_links DROP CONSTRAINT IF EXISTS supplier_job_document_links_target_chk;
DROP INDEX IF EXISTS public.sjdk_uq;
CREATE UNIQUE INDEX IF NOT EXISTS sjdk_uq ON public.supplier_job_document_links(
  document_id,
  coalesce(job_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(customer_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
ALTER TABLE public.supplier_job_document_links DROP COLUMN IF EXISTS project_house_id;
DROP INDEX IF EXISTS public.sjdk_house_idx;

-- Restore the original child-company guard (job + customer only).
CREATE OR REPLACE FUNCTION public.sjd_child_company() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  SELECT company_id INTO NEW.company_id FROM public.supplier_job_documents WHERE id=NEW.document_id;
  IF NEW.job_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobs WHERE id=NEW.job_id AND company_id=NEW.company_id) THEN
    RAISE EXCEPTION 'job not in this company'; END IF;
  IF TG_TABLE_NAME='supplier_job_document_links' THEN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.customers WHERE id=NEW.customer_id AND company_id=NEW.company_id) THEN
      RAISE EXCEPTION 'client not in this company'; END IF;
  END IF;
  RETURN NEW;
END $$;

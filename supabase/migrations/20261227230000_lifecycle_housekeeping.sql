-- Field Lynk lifecycle reconciliation, supplier-document linking, and No Open Holes housekeeping.
-- Preview only until applied. Do not apply to production from this preview PR.
-- Rollback: supabase/rollback/20261227230000_lifecycle_housekeeping_rollback.sql
-- Every table, RPC, and policy is scoped to the caller's company_id. Massair CT and Massair Ind stay separate.

-- ---------------------------------------------------------------------------
-- Phase 2: project-house links + delivery-note / supplier-invoice pairing
-- ---------------------------------------------------------------------------
ALTER TABLE public.supplier_job_document_links
  ADD COLUMN IF NOT EXISTS project_house_id uuid REFERENCES public.project_houses(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sjdk_house_idx ON public.supplier_job_document_links(project_house_id);

ALTER TABLE public.supplier_job_document_links DROP CONSTRAINT IF EXISTS supplier_job_document_links_check;
ALTER TABLE public.supplier_job_document_links DROP CONSTRAINT IF EXISTS supplier_job_document_links_job_id_check;
DO $$ BEGIN
  ALTER TABLE public.supplier_job_document_links
    ADD CONSTRAINT supplier_job_document_links_target_chk
    CHECK (job_id IS NOT NULL OR customer_id IS NOT NULL OR project_house_id IS NOT NULL OR quote_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DROP INDEX IF EXISTS public.sjdk_uq;
CREATE UNIQUE INDEX IF NOT EXISTS sjdk_uq ON public.supplier_job_document_links(
  document_id,
  coalesce(job_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(customer_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(project_house_id, '00000000-0000-0000-0000-000000000000'::uuid)
);

ALTER TABLE public.supplier_job_documents
  ADD COLUMN IF NOT EXISTS paired_document_id uuid REFERENCES public.supplier_job_documents(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sjd_paired_idx ON public.supplier_job_documents(paired_document_id);

CREATE OR REPLACE FUNCTION public.sjd_child_company() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  SELECT company_id INTO NEW.company_id FROM public.supplier_job_documents WHERE id=NEW.document_id;
  IF NEW.job_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobs WHERE id=NEW.job_id AND company_id=NEW.company_id) THEN
    RAISE EXCEPTION 'job not in this company'; END IF;
  IF TG_TABLE_NAME='supplier_job_document_links' THEN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.customers WHERE id=NEW.customer_id AND company_id=NEW.company_id) THEN
      RAISE EXCEPTION 'client not in this company'; END IF;
    IF NEW.project_house_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.project_houses WHERE id=NEW.project_house_id AND company_id=NEW.company_id) THEN
      RAISE EXCEPTION 'house not in this company'; END IF;
    IF NEW.quote_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.quotes WHERE id=NEW.quote_id AND company_id=NEW.company_id) THEN
      RAISE EXCEPTION 'quote not in this company'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Phase 1: audited unit-document exceptions + paid-in-full prompt snooze
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.step_doc_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  job_id uuid REFERENCES public.jobs(id) ON DELETE CASCADE,
  quote_id uuid REFERENCES public.quotes(id) ON DELETE SET NULL,
  project_house_id uuid REFERENCES public.project_houses(id) ON DELETE CASCADE,
  step_key text,
  reason text NOT NULL CHECK (reason IN ('existing_stock', 'client_supplied', 'legacy_pre_field_lynk', 'docs_to_follow')),
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_document_id uuid REFERENCES public.supplier_job_documents(id) ON DELETE SET NULL,
  CHECK (job_id IS NOT NULL OR quote_id IS NOT NULL OR project_house_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS step_doc_exceptions_co_idx ON public.step_doc_exceptions(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS step_doc_exceptions_open_idx ON public.step_doc_exceptions(company_id) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS step_doc_exceptions_job_idx ON public.step_doc_exceptions(job_id);
CREATE INDEX IF NOT EXISTS step_doc_exceptions_house_idx ON public.step_doc_exceptions(project_house_id);

CREATE TABLE IF NOT EXISTS public.paid_in_full_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('later', 'not_yet', 'reviewed')),
  snoozed_until timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, invoice_id)
);
CREATE INDEX IF NOT EXISTS paid_in_full_reviews_co_idx ON public.paid_in_full_reviews(company_id);

ALTER TABLE public.step_doc_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paid_in_full_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.step_doc_exceptions, public.paid_in_full_reviews FROM anon;

DROP POLICY IF EXISTS step_doc_exceptions_office ON public.step_doc_exceptions;
CREATE POLICY step_doc_exceptions_office ON public.step_doc_exceptions
  FOR ALL TO authenticated
  USING (company_id = public.caller_company_id() AND NOT public.is_sales_rep(auth.uid()))
  WITH CHECK (company_id = public.caller_company_id() AND NOT public.is_sales_rep(auth.uid()));

DROP POLICY IF EXISTS paid_in_full_reviews_office ON public.paid_in_full_reviews;
CREATE POLICY paid_in_full_reviews_office ON public.paid_in_full_reviews
  FOR ALL TO authenticated
  USING (company_id = public.caller_company_id() AND NOT public.is_sales_rep(auth.uid()))
  WITH CHECK (company_id = public.caller_company_id() AND NOT public.is_sales_rep(auth.uid()));

-- ---------------------------------------------------------------------------
-- Unit-document satisfaction (docs, links, lines, stock trace, exceptions)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._unit_doc_type_ok(p_type text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(coalesce(p_type, '')) IN ('delivery_note', 'supplier_invoice', 'warranty');
$$;

CREATE OR REPLACE FUNCTION public.job_needs_unit_docs(p_job uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = p_job;
  IF NOT FOUND THEN RETURN false; END IF;
  IF lower(coalesce(j.job_type, '')) IN ('service', 'service_call', 'repair', 'maintenance') THEN RETURN false; END IF;
  IF lower(coalesce(j.job_type, '')) IN ('installation', 'install') THEN RETURN true; END IF;
  IF j.quote_id IS NOT NULL THEN RETURN true; END IF;
  RETURN false;
END $$;

CREATE OR REPLACE FUNCTION public.unit_docs_on_file(p_company uuid, p_job uuid DEFAULT NULL, p_house uuid DEFAULT NULL, p_quote uuid DEFAULT NULL, p_step text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ok boolean := false;
BEGIN
  IF p_company IS NULL OR p_company IS DISTINCT FROM public.caller_company_id() THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.supplier_job_documents d
      JOIN public.supplier_job_document_links k ON k.document_id = d.id AND k.company_id = d.company_id
     WHERE d.company_id = p_company
       AND public._unit_doc_type_ok(d.doc_type)
       AND k.status = 'confirmed'
       AND (
         (p_job IS NOT NULL AND k.job_id = p_job)
         OR (p_house IS NOT NULL AND k.project_house_id = p_house)
         OR (p_quote IS NOT NULL AND k.quote_id = p_quote)
       )
  ) INTO v_ok;
  IF v_ok THEN RETURN true; END IF;

  IF p_job IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.supplier_job_document_lines l
      JOIN public.supplier_job_documents d ON d.id = l.document_id
      WHERE l.company_id = p_company AND l.job_id = p_job AND public._unit_doc_type_ok(d.doc_type)
    ) INTO v_ok;
    IF v_ok THEN RETURN true; END IF;
  END IF;

  IF to_regclass('public.stock_intakes') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.stock_intakes i
      JOIN public.supplier_job_documents d ON d.id = i.supplier_document_id
      WHERE i.company_id = p_company AND public._unit_doc_type_ok(d.doc_type)
        AND ((p_job IS NOT NULL AND i.job_id = p_job) OR (p_house IS NOT NULL AND i.project_house_id = p_house))
    ) INTO v_ok;
    IF v_ok THEN RETURN true; END IF;
  END IF;

  IF to_regclass('public.stock_movements') IS NOT NULL AND p_job IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.stock_movements m
      LEFT JOIN public.supplier_job_documents d ON d.id = m.supplier_document_id
      LEFT JOIN public.stock_intakes i ON i.id = m.intake_id
      LEFT JOIN public.supplier_job_documents d2 ON d2.id = i.supplier_document_id
      WHERE m.company_id = p_company AND m.job_id = p_job
        AND (public._unit_doc_type_ok(d.doc_type) OR public._unit_doc_type_ok(d2.doc_type))
    ) INTO v_ok;
    IF v_ok THEN RETURN true; END IF;
  END IF;

  IF to_regclass('public.stock_units') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.stock_units u
      LEFT JOIN public.supplier_job_documents d ON d.id = u.supplier_document_id
      LEFT JOIN public.stock_intakes i ON i.id = u.intake_id
      LEFT JOIN public.supplier_job_documents d2 ON d2.id = i.supplier_document_id
      WHERE u.company_id = p_company
        AND ((p_job IS NOT NULL AND u.received_job_id = p_job) OR (p_house IS NOT NULL AND u.project_house_id = p_house))
        AND (public._unit_doc_type_ok(d.doc_type) OR public._unit_doc_type_ok(d2.doc_type))
    ) INTO v_ok;
    IF v_ok THEN RETURN true; END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.step_doc_exceptions e
     WHERE e.company_id = p_company
       AND e.resolved_at IS NULL
       AND (
         (p_job IS NOT NULL AND e.job_id = p_job)
         OR (p_house IS NOT NULL AND e.project_house_id = p_house AND (p_step IS NULL OR e.step_key IS NULL OR e.step_key = p_step))
         OR (p_quote IS NOT NULL AND e.quote_id = p_quote AND e.job_id IS NULL)
       )
  ) INTO v_ok;
  RETURN coalesce(v_ok, false);
END $$;

CREATE OR REPLACE FUNCTION public.log_step_doc_exception(
  p_reason text,
  p_job uuid DEFAULT NULL,
  p_quote uuid DEFAULT NULL,
  p_house uuid DEFAULT NULL,
  p_step text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  co uuid := public.caller_company_id();
  v_id uuid;
BEGIN
  IF co IS NULL OR public.is_sales_rep(auth.uid()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_reason NOT IN ('existing_stock', 'client_supplied', 'legacy_pre_field_lynk', 'docs_to_follow') THEN
    RAISE EXCEPTION 'unknown exception reason' USING ERRCODE = '22023';
  END IF;
  IF p_job IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = p_job AND company_id = co) THEN
    RAISE EXCEPTION 'job not in this company' USING ERRCODE = '42501';
  END IF;
  IF p_house IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.project_houses WHERE id = p_house AND company_id = co) THEN
    RAISE EXCEPTION 'house not in this company' USING ERRCODE = '42501';
  END IF;
  IF p_quote IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.quotes WHERE id = p_quote AND company_id = co) THEN
    RAISE EXCEPTION 'quote not in this company' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.step_doc_exceptions(company_id, job_id, quote_id, project_house_id, step_key, reason, note, created_by)
    VALUES (co, p_job, p_quote, p_house, p_step, p_reason, NULLIF(btrim(p_note), ''), auth.uid())
    RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.resolve_step_doc_exception(p_id uuid, p_document uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE co uuid := public.caller_company_id();
BEGIN
  UPDATE public.step_doc_exceptions
     SET resolved_at = now(), resolved_document_id = p_document
   WHERE id = p_id AND company_id = co AND resolved_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION public._resolve_docs_to_follow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_doc uuid; v_co uuid; v_job uuid; v_house uuid;
BEGIN
  IF TG_TABLE_NAME = 'supplier_job_document_links' THEN
    IF NEW.status IS DISTINCT FROM 'confirmed' THEN RETURN NEW; END IF;
    v_doc := NEW.document_id; v_co := NEW.company_id; v_job := NEW.job_id; v_house := NEW.project_house_id;
  ELSIF TG_TABLE_NAME = 'supplier_job_document_lines' THEN
    v_doc := NEW.document_id; v_co := NEW.company_id; v_job := NEW.job_id;
  ELSE
    RETURN NEW;
  END IF;
  IF v_doc IS NULL OR NOT EXISTS (SELECT 1 FROM public.supplier_job_documents d WHERE d.id = v_doc AND public._unit_doc_type_ok(d.doc_type)) THEN
    RETURN NEW;
  END IF;
  UPDATE public.step_doc_exceptions
     SET resolved_at = now(), resolved_document_id = v_doc
   WHERE company_id = v_co AND resolved_at IS NULL AND reason = 'docs_to_follow'
     AND ((v_job IS NOT NULL AND job_id = v_job) OR (v_house IS NOT NULL AND project_house_id = v_house));
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS resolve_docs_to_follow_link ON public.supplier_job_document_links;
CREATE TRIGGER resolve_docs_to_follow_link AFTER INSERT OR UPDATE ON public.supplier_job_document_links
  FOR EACH ROW EXECUTE FUNCTION public._resolve_docs_to_follow();
DROP TRIGGER IF EXISTS resolve_docs_to_follow_line ON public.supplier_job_document_lines;
CREATE TRIGGER resolve_docs_to_follow_line AFTER INSERT OR UPDATE ON public.supplier_job_document_lines
  FOR EACH ROW EXECUTE FUNCTION public._resolve_docs_to_follow();

-- Gate: never mark installation jobs or unit/commissioning house steps done without docs or an exception.
CREATE OR REPLACE FUNCTION public._jobs_unit_doc_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_house uuid;
BEGIN
  IF NEW.status = 'completed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed') THEN
    IF lower(coalesce(NEW.job_type, '')) NOT IN ('service', 'service_call', 'repair', 'maintenance')
       AND (lower(coalesce(NEW.job_type, '')) IN ('installation', 'install') OR NEW.quote_id IS NOT NULL) THEN
      SELECT q.project_house_id INTO v_house FROM public.quotes q WHERE q.id = NEW.quote_id;
      IF NOT public.unit_docs_on_file(NEW.company_id, NEW.id, v_house, NEW.quote_id, NULL) THEN
        RAISE EXCEPTION 'Unit documents must be on file, or an audited exception logged, before this job can be marked done'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_unit_doc_gate ON public.jobs;
CREATE TRIGGER jobs_unit_doc_gate BEFORE INSERT OR UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public._jobs_unit_doc_gate();

CREATE OR REPLACE FUNCTION public._house_step_unit_doc_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.done IS TRUE AND (TG_OP = 'INSERT' OR OLD.done IS DISTINCT FROM TRUE)
     AND NEW.step_key IN ('units', 'commissioning') THEN
    IF NOT public.unit_docs_on_file(NEW.company_id, NULL, NEW.house_id, NULL, NEW.step_key) THEN
      RAISE EXCEPTION 'Unit documents must be on file, or an audited exception logged, before this house step can be marked done'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS house_step_unit_doc_gate ON public.project_house_steps;
CREATE TRIGGER house_step_unit_doc_gate BEFORE INSERT OR UPDATE OF done ON public.project_house_steps
  FOR EACH ROW EXECUTE FUNCTION public._house_step_unit_doc_gate();

-- Paid-in-full review: record Later / Not yet. Never closes steps.
CREATE OR REPLACE FUNCTION public.record_paid_in_full_review(p_invoice uuid, p_action text, p_snooze_hours int DEFAULT 24)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  co uuid := public.caller_company_id();
  inv public.invoices;
BEGIN
  SELECT * INTO inv FROM public.invoices WHERE id = p_invoice;
  IF NOT FOUND OR inv.company_id IS DISTINCT FROM co THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('later', 'not_yet', 'reviewed') THEN
    RAISE EXCEPTION 'unknown action' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.paid_in_full_reviews(company_id, invoice_id, action, snoozed_until, created_by)
    VALUES (co, p_invoice, p_action,
      CASE WHEN p_action = 'later' THEN now() + make_interval(hours => greatest(coalesce(p_snooze_hours, 24), 1)) ELSE NULL END,
      auth.uid())
  ON CONFLICT (company_id, invoice_id) DO UPDATE
    SET action = excluded.action, snoozed_until = excluded.snoozed_until, created_by = excluded.created_by, created_at = now();
END $$;

-- Link a supplier document to a project house (same company only).
CREATE OR REPLACE FUNCTION public.sjd_link_house(p_document_id uuid, p_house_id uuid, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  co uuid;
  k uuid;
BEGIN
  SELECT company_id INTO co FROM public.supplier_job_documents WHERE id = p_document_id;
  IF NOT coalesce(public.sjd_ok(co), false) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_houses WHERE id = p_house_id AND company_id = co) THEN
    RAISE EXCEPTION 'house not in this company' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO k FROM public.supplier_job_document_links
   WHERE document_id = p_document_id AND project_house_id = p_house_id AND company_id = co LIMIT 1;
  IF k IS NULL THEN
    INSERT INTO public.supplier_job_document_links(document_id, company_id, project_house_id, status, note, confirmed_by, confirmed_at)
      VALUES (p_document_id, co, p_house_id, 'confirmed', p_note, auth.uid(), now())
      RETURNING id INTO k;
  ELSE
    UPDATE public.supplier_job_document_links
       SET status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(), note = coalesce(p_note, note)
     WHERE id = k;
  END IF;
  RETURN k;
END $$;

CREATE OR REPLACE FUNCTION public.sjd_pair_documents(p_a uuid, p_b uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.supplier_job_documents;
  b public.supplier_job_documents;
BEGIN
  SELECT * INTO a FROM public.supplier_job_documents WHERE id = p_a;
  SELECT * INTO b FROM public.supplier_job_documents WHERE id = p_b;
  IF a.id IS NULL OR b.id IS NULL OR a.company_id IS DISTINCT FROM b.company_id THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT coalesce(public.sjd_ok(a.company_id), false) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT ((a.doc_type = 'delivery_note' AND b.doc_type = 'supplier_invoice') OR (a.doc_type = 'supplier_invoice' AND b.doc_type = 'delivery_note')) THEN
    RAISE EXCEPTION 'pair a delivery note with a supplier invoice' USING ERRCODE = '22023';
  END IF;
  UPDATE public.supplier_job_documents SET paired_document_id = b.id, updated_at = now() WHERE id = a.id;
  UPDATE public.supplier_job_documents SET paired_document_id = a.id, updated_at = now() WHERE id = b.id;
END $$;

-- ---------------------------------------------------------------------------
-- Phase 3: housekeeping snapshots + company-scoped summary RPC
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.housekeeping_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  snapshot_date date NOT NULL,
  total_open int NOT NULL DEFAULT 0,
  counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, snapshot_date)
);
CREATE INDEX IF NOT EXISTS housekeeping_snapshots_co_idx ON public.housekeeping_snapshots(company_id, snapshot_date DESC);

ALTER TABLE public.housekeeping_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.housekeeping_snapshots FROM anon;
DROP POLICY IF EXISTS housekeeping_snapshots_office ON public.housekeeping_snapshots;
CREATE POLICY housekeeping_snapshots_office ON public.housekeeping_snapshots
  FOR ALL TO authenticated
  USING (company_id = public.caller_company_id() AND NOT public.is_sales_rep(auth.uid()))
  WITH CHECK (company_id = public.caller_company_id() AND NOT public.is_sales_rep(auth.uid()));

CREATE OR REPLACE FUNCTION public._inv_settled_paid(p_invoice uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(amount), 0) FROM public.payments
   WHERE invoice_id = p_invoice AND status IN ('paid', 'succeeded', 'completed');
$$;

CREATE OR REPLACE FUNCTION public.admin_housekeeping_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  co uuid := public.caller_company_id();
  v jsonb;
BEGIN
  IF co IS NULL OR public.is_sales_rep(auth.uid()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'dispatcher'::app_role)) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;

  WITH
  q AS (
    SELECT * FROM public.quotes
     WHERE company_id = co AND archived_at IS NULL AND lower(status) = 'accepted'
  ),
  j AS (SELECT * FROM public.jobs WHERE company_id = co),
  inv AS (
    SELECT i.*, public._inv_settled_paid(i.id) AS paid_amt
      FROM public.invoices i
     WHERE i.company_id = co AND i.archived_at IS NULL
       AND lower(coalesce(i.status, '')) NOT IN ('void', 'cancelled')
  ),
  paid_no_job AS (
    SELECT q.id, q.quote_number, q.customer_name, q.total
      FROM q
     WHERE NOT EXISTS (SELECT 1 FROM j WHERE j.quote_id = q.id)
       AND EXISTS (SELECT 1 FROM inv i WHERE i.quote_id = q.id AND (lower(i.status) = 'paid' OR i.paid_amt + 0.005 >= i.grand_total))
  ),
  deposit_no_job AS (
    SELECT q.id, q.quote_number, q.customer_name, q.total
      FROM q
     WHERE NOT EXISTS (SELECT 1 FROM j WHERE j.quote_id = q.id)
       AND EXISTS (
         SELECT 1 FROM inv i
          WHERE i.quote_id = q.id
            AND i.paid_amt > 0.005
            AND NOT (lower(i.status) = 'paid' OR i.paid_amt + 0.005 >= i.grand_total)
            AND (coalesce(i.deposit_amount, 0) <= 0 OR i.paid_amt + 0.005 >= i.deposit_amount)
       )
       AND NOT EXISTS (SELECT 1 FROM paid_no_job p WHERE p.id = q.id)
  ),
  past_scheduled AS (
    SELECT j.id, j.title, j.scheduled_for,
           EXISTS (
             SELECT 1 FROM inv i
              WHERE (i.id = j.invoice_id OR i.quote_id = j.quote_id)
                AND (lower(i.status) = 'paid' OR i.paid_amt + 0.005 >= i.grand_total)
           ) AS paid
      FROM j
     WHERE lower(coalesce(j.status, '')) = 'scheduled'
       AND j.scheduled_for IS NOT NULL AND j.scheduled_for < now()
  ),
  completed_unpaid AS (
    SELECT j.id, j.title, i.id AS invoice_id, i.invoice_number,
           greatest(round(coalesce(i.grand_total, 0) - coalesce(i.paid_amt, 0), 2), 0) AS balance
      FROM j
      LEFT JOIN inv i ON i.id = j.invoice_id OR (j.quote_id IS NOT NULL AND i.quote_id = j.quote_id)
     WHERE (lower(coalesce(j.status, '')) IN ('completed', 'done', 'installed') OR j.completed_at IS NOT NULL)
       AND (
         i.id IS NULL
         OR (
           greatest(round(coalesce(i.grand_total, 0) - coalesce(i.paid_amt, 0), 2), 0) > 0.005
           AND NOT public._inv_retention_only(i.id)
         )
       )
  ),
  old_drafts AS (
    SELECT id, invoice_number, grand_total, created_at
      FROM inv
     WHERE lower(coalesce(status, '')) = 'draft' AND created_at < now() - interval '30 days'
  ),
  unlinked_docs AS (
    SELECT d.id, d.doc_type, d.doc_number, d.supplier_name
      FROM public.supplier_job_documents d
     WHERE d.company_id = co
       AND d.doc_type IN ('delivery_note', 'supplier_invoice')
       AND NOT EXISTS (
         SELECT 1 FROM public.supplier_job_document_links k
          WHERE k.document_id = d.id AND k.company_id = co AND k.status = 'confirmed'
            AND (k.job_id IS NOT NULL OR k.project_house_id IS NOT NULL)
       )
       AND NOT EXISTS (SELECT 1 FROM public.supplier_job_document_lines l WHERE l.document_id = d.id AND l.job_id IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.supplier_job_document_lines l WHERE l.document_id = d.id AND l.stock_item_id IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.stock_intakes i WHERE i.company_id = co AND i.supplier_document_id = d.id)
  ),
  dup_docs AS (
    SELECT d.id, d.doc_type, d.doc_number, d.supplier_name, d.storage_path
      FROM public.supplier_job_documents d
     WHERE d.company_id = co
       AND d.doc_number IS NOT NULL AND btrim(d.doc_number) <> ''
       AND EXISTS (
         SELECT 1 FROM public.supplier_job_documents o
          WHERE o.company_id = co AND o.id <> d.id
            AND lower(btrim(o.doc_number)) = lower(btrim(d.doc_number))
            AND coalesce(o.supplier_id::text, lower(coalesce(o.supplier_name, '')))
              = coalesce(d.supplier_id::text, lower(coalesce(d.supplier_name, '')))
       )
  ),
  missing_file AS (
    SELECT id, doc_type, doc_number, supplier_name
      FROM public.supplier_job_documents
     WHERE company_id = co AND (storage_path IS NULL OR btrim(storage_path) = '')
  ),
  docs_follow AS (
    SELECT id, job_id, project_house_id, created_at
      FROM public.step_doc_exceptions
     WHERE company_id = co AND reason = 'docs_to_follow' AND resolved_at IS NULL
  ),
  house_mismatch AS (
    SELECT h.id, h.house_no, h.project_id,
           CASE
             WHEN EXISTS (SELECT 1 FROM public.project_house_steps s WHERE s.house_id = h.id AND s.step_key = 'units' AND s.done)
              AND NOT EXISTS (SELECT 1 FROM inv i WHERE i.project_house_id = h.id)
               THEN 'Units done, no linked invoice'
             WHEN EXISTS (SELECT 1 FROM inv i WHERE i.project_house_id = h.id)
              AND EXISTS (SELECT 1 FROM public.project_house_steps s WHERE s.house_id = h.id AND NOT s.done)
               THEN 'Invoice linked, steps still open'
           END AS detail
      FROM public.project_houses h
     WHERE h.company_id = co
  ),
  paid_orphan AS (
    SELECT i.id, i.invoice_number, i.grand_total
      FROM inv i
     WHERE (lower(i.status) = 'paid' OR i.paid_amt + 0.005 >= i.grand_total)
       AND i.quote_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM j WHERE j.invoice_id = i.id)
  ),
  bank_new AS (
    SELECT id, description, amount, txn_date
      FROM public.bank_lines
     WHERE company_id = co AND status = 'new'
  )
  SELECT jsonb_build_object(
    'company_id', co,
    'paid_no_job', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM paid_no_job x),
    'deposit_no_job', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM deposit_no_job x),
    'past_scheduled', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM past_scheduled x),
    'completed_unpaid', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM completed_unpaid x),
    'old_drafts', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM old_drafts x),
    'unlinked_docs', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM unlinked_docs x),
    'dup_docs', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM dup_docs x),
    'missing_file', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM missing_file x),
    'docs_to_follow', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM docs_follow x),
    'house_invoice_mismatch', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM house_mismatch x WHERE detail IS NOT NULL),
    'paid_orphan_invoice', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM paid_orphan x),
    'unallocated_bank', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM bank_new x)
  ) INTO v;

  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.admin_housekeeping_snapshot()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  co uuid := public.caller_company_id();
  summary jsonb;
  total int;
BEGIN
  summary := public.admin_housekeeping_summary();
  total :=
    coalesce(jsonb_array_length(summary->'paid_no_job'), 0)
    + coalesce(jsonb_array_length(summary->'deposit_no_job'), 0)
    + coalesce(jsonb_array_length(summary->'past_scheduled'), 0)
    + coalesce(jsonb_array_length(summary->'completed_unpaid'), 0)
    + coalesce(jsonb_array_length(summary->'old_drafts'), 0)
    + coalesce(jsonb_array_length(summary->'unlinked_docs'), 0)
    + coalesce(jsonb_array_length(summary->'dup_docs'), 0)
    + coalesce(jsonb_array_length(summary->'missing_file'), 0)
    + coalesce(jsonb_array_length(summary->'docs_to_follow'), 0)
    + coalesce(jsonb_array_length(summary->'house_invoice_mismatch'), 0)
    + coalesce(jsonb_array_length(summary->'paid_orphan_invoice'), 0)
    + coalesce(jsonb_array_length(summary->'unallocated_bank'), 0);
  INSERT INTO public.housekeeping_snapshots(company_id, snapshot_date, total_open, counts)
    VALUES (co, (now() AT TIME ZONE 'Africa/Johannesburg')::date, total, summary)
  ON CONFLICT (company_id, snapshot_date) DO UPDATE
    SET total_open = excluded.total_open, counts = excluded.counts, created_at = now();
  RETURN jsonb_build_object('total_open', total, 'summary', summary);
END $$;

REVOKE ALL ON FUNCTION public.unit_docs_on_file(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.job_needs_unit_docs(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_step_doc_exception(text, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_step_doc_exception(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_paid_in_full_review(uuid, text, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sjd_link_house(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sjd_pair_documents(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_housekeeping_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_housekeeping_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unit_docs_on_file(uuid, uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.job_needs_unit_docs(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_step_doc_exception(text, uuid, uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_step_doc_exception(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_paid_in_full_review(uuid, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sjd_link_house(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sjd_pair_documents(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_housekeeping_summary() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_housekeeping_snapshot() TO authenticated;

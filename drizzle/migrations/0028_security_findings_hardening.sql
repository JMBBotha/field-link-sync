-- lovable-cron-fallback-reviewed: existing jobs keep their existing cadence (outbox every minute, expired offers every 2 minutes); only the request headers change so the functions can verify the caller
-- A. Private key for scheduled jobs that call backend functions (same table the other backend tokens live in)
ALTER TABLE public.app_webhook_config ADD COLUMN IF NOT EXISTS cron_token uuid NOT NULL DEFAULT gen_random_uuid();

SELECT cron.schedule('process-entity-outbox', '* * * * *', $cron$
  SELECT net.http_post(
    url := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/process-outbox',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ2emFwZmJpZmdnb3ZjY2VicmpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTk5NTUxNTgsImV4cCI6MjA3NTUzMTE1OH0.RE6qYCpqtYVDDm-7xC7NHMYhRdn9WegzSMRId3WT_I4',
      'x-cron-key', (SELECT cron_token::text FROM public.app_webhook_config ORDER BY id LIMIT 1)),
    body := jsonb_build_object('time', now()::text)
  ) AS request_id;
$cron$);

SELECT cron.schedule('process-expired-offers', '*/2 * * * *', $cron$
  SELECT net.http_post(
    url := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/process-expired-offers',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ2emFwZmJpZmdnb3ZjY2VicmpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTk5NTUxNTgsImV4cCI6MjA3NTUzMTE1OH0.RE6qYCpqtYVDDm-7xC7NHMYhRdn9WegzSMRId3WT_I4',
      'x-cron-key', (SELECT cron_token::text FROM public.app_webhook_config ORDER BY id LIMIT 1)),
    body := jsonb_build_object('time', now()::text)
  ) AS request_id;
$cron$);

SELECT cron.schedule('quote-expiry-reminders-daily', '0 6 * * *', $cron$
  SELECT net.http_post(
    url := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-quote-reminder',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ2emFwZmJpZmdnb3ZjY2VicmpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTk5NTUxNTgsImV4cCI6MjA3NTUzMTE1OH0.RE6qYCpqtYVDDm-7xC7NHMYhRdn9WegzSMRId3WT_I4',
      'x-cron-key', (SELECT cron_token::text FROM public.app_webhook_config ORDER BY id LIMIT 1)),
    body := '{}'::jsonb
  ) AS request_id;
$cron$);

SELECT cron.schedule('nightly-overlay-audit', '0 2 * * *', $cron$
  SELECT net.http_post(
    url := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/audit-overlay-data',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ2emFwZmJpZmdnb3ZjY2VicmpwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTk5NTUxNTgsImV4cCI6MjA3NTUzMTE1OH0.RE6qYCpqtYVDDm-7xC7NHMYhRdn9WegzSMRId3WT_I4',
      'x-cron-key', (SELECT cron_token::text FROM public.app_webhook_config ORDER BY id LIMIT 1)),
    body := jsonb_build_object('triggered_by', 'cron')
  ) AS request_id;
$cron$);

-- B. Internal snapshot table: backend only
ALTER TABLE public._indcc_golive_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public._indcc_golive_snapshots FROM anon, authenticated;

-- C. update_entity: signed-in callers only
REVOKE EXECUTE ON FUNCTION public.update_entity(text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_entity(text, uuid, jsonb) TO authenticated, service_role;

-- D. PostGIS helper functions: pin the lookup path where we are allowed to
DO $$
BEGIN
  BEGIN
    ALTER FUNCTION public.st_estimatedextent(text, text) SET search_path = public, pg_catalog;
    ALTER FUNCTION public.st_estimatedextent(text, text, text) SET search_path = public, pg_catalog;
    ALTER FUNCTION public.st_estimatedextent(text, text, text, boolean) SET search_path = public, pg_catalog;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'st_estimatedextent is owned by the platform and could not be changed: %', SQLERRM;
  END;
END $$;

-- E. notifications
DROP POLICY IF EXISTS "Authenticated users can create notifications" ON public.notifications;
CREATE POLICY "Users can create their own notifications" ON public.notifications
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));

-- F. audit_log (company-scoped inserts stay allowed through p4_company_scope)
DROP POLICY IF EXISTS "Authenticated users can insert audit log" ON public.audit_log;
CREATE POLICY "Users can insert their own audit entries" ON public.audit_log
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));

-- G. companies (same rule the restrictive fl_hold_companies_insert already enforces)
DROP POLICY IF EXISTS "Signed-in users can create companies" ON public.companies;
CREATE POLICY "Platform or admins can create companies" ON public.companies
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.p4_is_platform()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- H. stock receipts + documents
DROP POLICY IF EXISTS "Authenticated users can insert receipts" ON public.stock_receipts;
DROP POLICY IF EXISTS "Authenticated users can view receipts" ON public.stock_receipts;
CREATE POLICY "Catalogue readers can view receipts" ON public.stock_receipts
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));
CREATE POLICY "Catalogue readers can add their own receipts" ON public.stock_receipts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.can_read_master_catalog((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Authenticated users can insert stock documents" ON public.stock_documents;
DROP POLICY IF EXISTS "Authenticated users can view stock documents" ON public.stock_documents;
CREATE POLICY "Catalogue readers can view stock documents" ON public.stock_documents
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));
CREATE POLICY "Users can add documents to their own receipts" ON public.stock_documents
  FOR INSERT TO authenticated
  WITH CHECK (receipt_id IN (SELECT r.id FROM public.stock_receipts r WHERE r.user_id = (SELECT auth.uid())));

-- I. shared catalogue side tables: catalogue readers only
DROP POLICY IF EXISTS "Authenticated users can view supplier contacts" ON public.supplier_contacts;
CREATE POLICY "Catalogue readers can view supplier contacts" ON public.supplier_contacts
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Authenticated users can view supplier documents" ON public.supplier_documents;
CREATE POLICY "Catalogue readers can view supplier documents" ON public.supplier_documents
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Authenticated users can view templates" ON public.quote_templates;
CREATE POLICY "Catalogue readers can view templates" ON public.quote_templates
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Authenticated users can view template items" ON public.quote_template_items;
CREATE POLICY "Catalogue readers can view template items" ON public.quote_template_items
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Authenticated users can view proposal templates" ON public.proposal_templates;
CREATE POLICY "Catalogue readers can view proposal templates" ON public.proposal_templates
  FOR SELECT TO authenticated USING ((SELECT public.can_read_master_catalog((SELECT auth.uid()))));

DROP POLICY IF EXISTS "Authenticated users can create reports" ON public.overlay_mismatch_reports;
CREATE POLICY "Catalogue readers can file their own reports" ON public.overlay_mismatch_reports
  FOR INSERT TO authenticated
  WITH CHECK (reported_by = (SELECT auth.uid()) AND (SELECT public.can_read_master_catalog((SELECT auth.uid()))));

-- J. company_terms: client quote links read terms through get_public_quote, not this table
DROP POLICY IF EXISTS "ct_read" ON public.company_terms;
CREATE POLICY "ct_read" ON public.company_terms
  FOR SELECT TO authenticated
  USING (company_id = (SELECT public.caller_company_id()) OR (SELECT public.can_read_master_catalog((SELECT auth.uid()))));
REVOKE SELECT ON public.company_terms FROM anon;

-- K. product-images files: same staff rule as the existing update policy
DROP POLICY IF EXISTS "Authenticated users can upload product images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete product images" ON storage.objects;
CREATE POLICY "Staff can upload product images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images'
    AND (SELECT public.is_master_company_user((SELECT auth.uid())))
    AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
      OR (SELECT public.has_role((SELECT auth.uid()), 'dispatcher'::public.app_role))));
CREATE POLICY "Staff can delete product images" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'product-images'
    AND (SELECT public.is_master_company_user((SELECT auth.uid())))
    AND ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
      OR (SELECT public.has_role((SELECT auth.uid()), 'dispatcher'::public.app_role))));
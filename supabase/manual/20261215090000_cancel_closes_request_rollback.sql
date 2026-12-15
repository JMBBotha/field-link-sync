-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rollback for 20261215090000_cancel_closes_request.sql: removes the lead trigger and puts back the
-- cancel_job / reopen_cancelled_job functions from 20261215080000_cancel_job.sql (run that file to restore them).
DROP TRIGGER IF EXISTS trg_sync_request_on_lead_cancel ON public.leads;
DROP FUNCTION IF EXISTS public.sync_request_on_lead_cancel();
-- then run supabase/manual/20261215080000_cancel_job.sql

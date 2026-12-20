-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rolls back 20261220013000_open_lead_next_steps.sql.
-- Does not unarchive rows the sweep already archived. Restore those from Archived.

DROP FUNCTION IF EXISTS public.open_lead_due_archive_sweep();
DROP FUNCTION IF EXISTS public.set_open_lead_plan(text, uuid, timestamptz, timestamptz, boolean, boolean);

ALTER TABLE public.quotes DROP COLUMN IF EXISTS open_lead_followup_at;
ALTER TABLE public.quotes DROP COLUMN IF EXISTS open_lead_archive_at;
ALTER TABLE public.leads DROP COLUMN IF EXISTS open_lead_followup_at;
ALTER TABLE public.leads DROP COLUMN IF EXISTS open_lead_archive_at;

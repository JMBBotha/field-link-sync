-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rolls back 20261220020000_open_lead_followup_todo.sql.
-- Does not delete notifications already written.

DROP FUNCTION IF EXISTS public.open_lead_followup_notify();
ALTER TABLE public.quotes DROP COLUMN IF EXISTS open_lead_followup_notified_on;
ALTER TABLE public.leads DROP COLUMN IF EXISTS open_lead_followup_notified_on;

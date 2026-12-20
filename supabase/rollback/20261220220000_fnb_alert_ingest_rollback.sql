-- Rollback for 20261220220000_fnb_alert_ingest.sql
-- Does not delete payment rows. Unschedule only if a job was later applied.

DROP FUNCTION IF EXISTS public.ingest_fnb_alert_email(text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.allocate_bank_line_if_clear(uuid);
DROP FUNCTION IF EXISTS public.company_for_fnb_account(text);
DROP FUNCTION IF EXISTS public.parse_fnb_alert_email(text, text);
ALTER TABLE public.bank_lines DROP COLUMN IF EXISTS unmatched_reason;

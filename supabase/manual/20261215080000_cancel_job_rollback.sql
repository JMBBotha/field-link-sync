-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
DROP FUNCTION IF EXISTS public.cancel_job(uuid, text, text);
DROP FUNCTION IF EXISTS public.reopen_cancelled_job(uuid);

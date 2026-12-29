-- Rollback for 20261229120000_cron_log_retention_and_followup_stage.sql
-- Restoring the old stage check fails if any payment_followups row already has stage 2.

DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL
     AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-http-log-retention') THEN
    PERFORM cron.unschedule('cron-http-log-retention');
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.cleanup_cron_http_logs();

ALTER TABLE public.payment_followups DROP CONSTRAINT IF EXISTS payment_followups_stage_check;
ALTER TABLE public.payment_followups
  ADD CONSTRAINT payment_followups_stage_check CHECK (stage IN (-3, 0, 3, 7, 14));

-- Cron / HTTP log retention, and allow payment_followups.stage = 2 for plus2 drafts.
-- Preview only until applied. Do not apply to production from this preview PR.
-- Rollback: supabase/rollback/20261229120000_cron_log_retention_and_followup_stage_rollback.sql
--
-- Does not VACUUM. After this is applied, run VACUUM (ANALYZE) on cron.job_run_details
-- and net._http_response so dead tuples can be reused. VACUUM FULL is optional later,
-- off-peak, if disk must be returned to the filesystem.
--
-- Every-minute jobs were reviewed and left unchanged: invoice sends, lead-offer waves,
-- 5-minute lead SLA alerts, install-offer expiry, entity outbox, and push drain.

-- plus2 is a real follow-up step (balance unpaid 2 days after completion). The writer
-- already stores stage 2; the check was never updated when plus2 was added.
ALTER TABLE public.payment_followups DROP CONSTRAINT IF EXISTS payment_followups_stage_check;
ALTER TABLE public.payment_followups
  ADD CONSTRAINT payment_followups_stage_check CHECK (stage IN (-3, 0, 2, 3, 7, 14));

CREATE OR REPLACE FUNCTION public.cleanup_cron_http_logs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch int := 5000;
  v_n int;
  v_cron int := 0;
  v_http int := 0;
BEGIN
  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
    LOOP
      DELETE FROM cron.job_run_details
       WHERE runid IN (
         SELECT runid
           FROM cron.job_run_details
          WHERE start_time < now() - interval '7 days'
          LIMIT v_batch
       );
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_cron := v_cron + v_n;
      EXIT WHEN v_n = 0;
    END LOOP;
  END IF;

  IF to_regclass('net._http_response') IS NOT NULL THEN
    LOOP
      DELETE FROM net._http_response
       WHERE id IN (
         SELECT id
           FROM net._http_response
          WHERE created < now() - interval '1 day'
          LIMIT v_batch
       );
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_http := v_http + v_n;
      EXIT WHEN v_n = 0;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('cron_deleted', v_cron, 'http_deleted', v_http);
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_cron_http_logs() FROM PUBLIC, anon, authenticated;

-- One-time backlog cleanup. Safe to re-run: later calls delete nothing new.
SELECT public.cleanup_cron_http_logs();

-- Daily at 00:00 UTC = 02:00 Africa/Johannesburg. Replace the job if it already exists.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cron-http-log-retention') THEN
    PERFORM cron.unschedule('cron-http-log-retention');
  END IF;
  PERFORM cron.schedule(
    'cron-http-log-retention',
    '0 0 * * *',
    'SELECT public.cleanup_cron_http_logs()'
  );
END $$;

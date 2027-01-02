-- Pre-visit sales brief scheduler cron job (every 15 minutes).
-- Uses the same apikey + x-cron-key pattern as the existing edge-function cron jobs
-- (process-expired-offers, quote-expiry-reminders-daily, nightly-overlay-audit).
-- The apikey is read from one of those existing jobs at run time, so it is not stored in this file.
-- Rollback: SELECT cron.unschedule('presales-brief-dispatch');

CREATE OR REPLACE FUNCTION public.trigger_presales_brief_dispatch()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_apikey text;
  v_cron_token text;
  v_req bigint;
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/dispatch-presales-briefs';
BEGIN
  SELECT (regexp_match(command, '''apikey'',\s*''([^'']+)'''))[1]
    INTO v_apikey
    FROM cron.job
   WHERE command LIKE '%/functions/v1/%'
     AND command LIKE '%''apikey''%'
     AND jobname <> 'presales-brief-dispatch'
   LIMIT 1;

  SELECT cron_token::text
    INTO v_cron_token
    FROM public.app_webhook_config
   ORDER BY id
   LIMIT 1;

  IF v_apikey IS NULL OR v_cron_token IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_fn_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_apikey,
      'x-cron-key', v_cron_token
    ),
    body := jsonb_build_object('source', 'pg_cron', 'triggered_at', now())
  ) INTO v_req;

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_presales_brief_dispatch() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
      FROM cron.job
     WHERE jobname = 'presales-brief-dispatch';

    PERFORM cron.schedule(
      'presales-brief-dispatch',
      '*/15 * * * *',
      'SELECT public.trigger_presales_brief_dispatch();'
    );
  END IF;
END $$;

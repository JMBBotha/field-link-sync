-- Pre-visit sales brief scheduler cron job (every 15 minutes).
-- Preview only until applied. Do not apply to production without Johan's go-ahead.
-- Rollback: SELECT cron.unschedule('presales-brief-dispatch');

CREATE OR REPLACE FUNCTION public.trigger_presales_brief_dispatch()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token uuid;
  v_req bigint;
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/dispatch-presales-briefs';
BEGIN
  SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
  IF v_token IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := v_fn_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-brief-cron-token', v_token::text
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

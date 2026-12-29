-- Minimum schema so 20261229120000_cron_log_retention_and_followup_stage.sql can run in PGlite.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;

CREATE SCHEMA cron;
CREATE SCHEMA net;

CREATE TABLE cron.job (
  jobid bigserial PRIMARY KEY,
  jobname text UNIQUE,
  schedule text,
  command text
);

CREATE TABLE cron.job_run_details (
  runid bigserial PRIMARY KEY,
  jobid bigint,
  start_time timestamptz,
  status text
);

CREATE TABLE net._http_response (
  id bigserial PRIMARY KEY,
  created timestamptz,
  status_code int
);

CREATE FUNCTION cron.schedule(p_name text, p_schedule text, p_command text)
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE v_id bigint;
BEGIN
  INSERT INTO cron.job (jobname, schedule, command)
  VALUES (p_name, p_schedule, p_command)
  RETURNING jobid INTO v_id;
  RETURN v_id;
END;
$$;

CREATE FUNCTION cron.unschedule(p_name text)
RETURNS boolean
LANGUAGE plpgsql
AS $$
BEGIN
  DELETE FROM cron.job WHERE jobname = p_name;
  RETURN FOUND;
END;
$$;

CREATE TABLE public.payment_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage integer NOT NULL DEFAULT 0,
  step text,
  CONSTRAINT payment_followups_stage_check CHECK (stage IN (-3, 0, 3, 7, 14))
);

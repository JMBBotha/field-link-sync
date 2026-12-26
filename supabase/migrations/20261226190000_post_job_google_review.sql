-- Post-job Google review request (draft preview). Apply at go-live; do not run from this PR.
-- Adds per-company review link + auto-send toggle (default OFF) and a once-per-job stamp.
-- Existing companies / jobs RLS stays company-scoped. New columns inherit those policies.
-- Cron for the 2-hour auto-send lives in supabase/manual/ and is NOT scheduled here.

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS google_review_url text,
  ADD COLUMN IF NOT EXISTS auto_review_request_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS review_requested_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'companies_google_review_url_https'
  ) THEN
    ALTER TABLE public.companies
      ADD CONSTRAINT companies_google_review_url_https
      CHECK (google_review_url IS NULL OR google_review_url ~ '^https://');
  END IF;
END $$;

COMMENT ON COLUMN public.companies.google_review_url IS
  'Contractor Google Business Profile review link. https only. Null = review requests stay hidden.';
COMMENT ON COLUMN public.companies.auto_review_request_enabled IS
  'When true, send one review request 2 hours after a job is marked completed. Default OFF.';
COMMENT ON COLUMN public.jobs.review_requested_at IS
  'When the customer was asked for a Google review for this job. Set once; never asked twice.';

-- companies SELECT is column-granted (table-level SELECT was revoked). Grant only the new fields.
GRANT SELECT (google_review_url, auto_review_request_enabled) ON public.companies TO authenticated;
GRANT UPDATE (google_review_url, auto_review_request_enabled) ON public.companies TO authenticated;

-- Once stamped, the same job cannot be asked again (UI also hides the button).
CREATE OR REPLACE FUNCTION public.jobs_review_requested_once()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.review_requested_at IS NOT NULL
     AND NEW.review_requested_at IS DISTINCT FROM OLD.review_requested_at THEN
    RAISE EXCEPTION 'Review already requested for this job';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS jobs_review_requested_once ON public.jobs;
CREATE TRIGGER jobs_review_requested_once
  BEFORE UPDATE OF review_requested_at ON public.jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.jobs_review_requested_once();

CREATE OR REPLACE FUNCTION public._review_request_html(p_first text, p_company text, p_url text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT
    '<p>Hi ' || replace(replace(replace(coalesce(nullif(btrim(p_first), ''), 'there'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || ',</p>'
    || '<p>Thanks for choosing ' || replace(replace(replace(coalesce(nullif(btrim(p_company), ''), 'our team'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
    || ' today! How did everything go with our team?</p>'
    || '<p>If you''re happy with the work, a quick 30-second Google review helps other homeowners find us:<br>'
    || '<a href="' || replace(coalesce(p_url, ''), '"', '') || '">'
    || replace(replace(replace(coalesce(p_url, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
    || '</a></p>'
    || '<p>If anything wasn''t 100%, just reply to this message and we''ll sort it out straight away.</p>'
    || '<p>Thanks again,<br>'
    || replace(replace(replace(coalesce(nullif(btrim(p_company), ''), 'our team'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
    || '</p>';
$$;

CREATE OR REPLACE FUNCTION public._review_request_body(p_first text, p_company text, p_url text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT
    'Hi ' || coalesce(nullif(btrim(p_first), ''), 'there') || E',\n\n'
    || 'Thanks for choosing ' || coalesce(nullif(btrim(p_company), ''), 'our team')
    || E' today! How did everything go with our team?\n\n'
    || E'If you''re happy with the work, a quick 30-second Google review helps other homeowners find us:\n'
    || coalesce(p_url, '') || E'\n\n'
    || E'If anything wasn''t 100%, just reply to this message and we''ll sort it out straight away.\n\n'
    || E'Thanks again,\n'
    || coalesce(nullif(btrim(p_company), ''), 'our team');
$$;

-- Office send / preview. Stamps review_requested_at in the same UPDATE that claims the job.
-- Email goes through the existing send-transactional-email function when an address is on file.
CREATE OR REPLACE FUNCTION public.send_job_review_request(p_job_id uuid, p_mode text DEFAULT 'send')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  j record;
  v_first text;
  v_company text;
  v_url text;
  v_to text;
  v_phone text;
  v_subject text;
  v_html text;
  v_body text;
  v_token uuid;
  v_req bigint;
  v_stamped timestamptz;
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_mode NOT IN ('preview', 'send') THEN RAISE EXCEPTION 'Unknown mode'; END IF;

  SELECT jb.id, jb.company_id, jb.status, jb.review_requested_at, jb.completed_at,
         c.name AS customer_name, c.first_name, c.email, c.phone,
         co.name AS company_name, co.google_review_url, co.status AS company_status
    INTO j
    FROM public.jobs jb
    LEFT JOIN public.customers c ON c.id = jb.customer_id
    LEFT JOIN public.companies co ON co.id = jb.company_id
   WHERE jb.id = p_job_id;

  IF j.id IS NULL OR NOT public.p4_co_ok(j.company_id) THEN
    RAISE EXCEPTION 'Job not found';
  END IF;
  IF public.is_field_tech_only(v_uid) THEN
    RAISE EXCEPTION 'Office only';
  END IF;

  v_url := nullif(btrim(coalesce(j.google_review_url, '')), '');
  v_first := coalesce(nullif(btrim(j.first_name), ''), split_part(coalesce(j.customer_name, ''), ' ', 1), 'there');
  v_company := coalesce(nullif(btrim(j.company_name), ''), 'our team');
  v_to := lower(btrim(coalesce(j.email, '')));
  v_phone := regexp_replace(coalesce(j.phone, ''), '[^\d+]', '', 'g');
  v_subject := 'Quick favour after today''s aircon visit — ' || v_company;
  v_body := public._review_request_body(v_first, v_company, coalesce(v_url, ''));
  v_html := public._review_request_html(v_first, v_company, coalesce(v_url, ''));

  IF p_mode = 'preview' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'to', v_to,
      'phone', v_phone,
      'subject', v_subject,
      'body', v_body,
      'html', v_html,
      'review_requested_at', j.review_requested_at,
      'google_review_url', v_url
    );
  END IF;

  IF j.company_status IS DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'company_archived');
  END IF;
  IF lower(coalesce(j.status, '')) NOT IN ('completed', 'done', 'invoiced') THEN
    RAISE EXCEPTION 'Mark the job completed first';
  END IF;
  IF v_url IS NULL OR v_url !~ '^https://' THEN
    RAISE EXCEPTION 'Add a Google review link in Company Settings first';
  END IF;
  IF v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(regexp_replace(v_phone, '[^\d]', '', 'g')) < 9 THEN
    RAISE EXCEPTION 'Add a customer email or phone first';
  END IF;
  IF j.review_requested_at IS NOT NULL THEN
    RAISE EXCEPTION 'Review already requested for this job';
  END IF;

  IF v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
    IF v_token IS NULL THEN RAISE EXCEPTION 'Email is not set up'; END IF;
  END IF;

  UPDATE public.jobs
     SET review_requested_at = now(), updated_at = now()
   WHERE id = j.id AND review_requested_at IS NULL
   RETURNING review_requested_at INTO v_stamped;

  IF v_stamped IS NULL THEN
    RAISE EXCEPTION 'Review already requested for this job';
  END IF;

  IF v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    SELECT net.http_post(
      url := v_fn_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-webhook-token', v_token::text),
      body := jsonb_build_object(
        'to', v_to,
        'subject', v_subject,
        'html', v_html,
        'signature_mode', 'company',
        'sender_user_id', v_uid::text,
        'company_id', j.company_id
      )
    ) INTO v_req;
    INSERT INTO public.email_events (email_id, event_type, recipient_email, event_data)
    VALUES (
      'net:' || v_req::text,
      'review_request_queued',
      v_to,
      jsonb_build_object('job_id', j.id, 'net_request_id', v_req, 'by', v_uid)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'to', CASE WHEN v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN v_to ELSE NULL END,
    'phone', v_phone,
    'subject', v_subject,
    'body', v_body,
    'emailed', v_to ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$',
    'review_requested_at', v_stamped
  );
END;
$$;

REVOKE ALL ON FUNCTION public.send_job_review_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_job_review_request(uuid, text) TO authenticated;

-- Service-role / cron helper: jobs whose company opted in, completed >= 2 hours ago, not yet asked, with email.
CREATE OR REPLACE FUNCTION public.jobs_due_auto_review_request()
RETURNS TABLE (
  job_id uuid,
  company_id uuid,
  customer_email text,
  customer_first_name text,
  company_name text,
  google_review_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jb.id, jb.company_id, c.email, coalesce(nullif(btrim(c.first_name), ''), split_part(coalesce(c.name, ''), ' ', 1)),
         co.name, co.google_review_url
    FROM public.jobs jb
    JOIN public.companies co ON co.id = jb.company_id
    JOIN public.customers c ON c.id = jb.customer_id
   WHERE co.auto_review_request_enabled IS TRUE
     AND co.status = 'active'
     AND co.google_review_url ~ '^https://'
     AND jb.review_requested_at IS NULL
     AND lower(coalesce(jb.status, '')) IN ('completed', 'done', 'invoiced')
     AND jb.completed_at IS NOT NULL
     AND jb.completed_at <= now() - interval '2 hours'
     AND c.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
$$;

REVOKE ALL ON FUNCTION public.jobs_due_auto_review_request() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_due_auto_review_request() TO service_role;

-- Cron / edge-function send. Same stamp-first duplicate guard as the office button.
CREATE OR REPLACE FUNCTION public.send_job_review_request_auto(p_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  j record;
  v_first text;
  v_company text;
  v_url text;
  v_to text;
  v_subject text;
  v_html text;
  v_token uuid;
  v_req bigint;
  v_stamped timestamptz;
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
BEGIN
  SELECT jb.id, jb.company_id, jb.status, jb.review_requested_at, jb.completed_at,
         c.name AS customer_name, c.first_name, c.email,
         co.name AS company_name, co.google_review_url, co.auto_review_request_enabled, co.status AS company_status
    INTO j
    FROM public.jobs jb
    LEFT JOIN public.customers c ON c.id = jb.customer_id
    LEFT JOIN public.companies co ON co.id = jb.company_id
   WHERE jb.id = p_job_id;

  IF j.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'missing');
  END IF;
  IF j.company_status IS DISTINCT FROM 'active' OR j.auto_review_request_enabled IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'auto_off');
  END IF;
  IF j.review_requested_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'already_requested');
  END IF;
  IF lower(coalesce(j.status, '')) NOT IN ('completed', 'done', 'invoiced')
     OR j.completed_at IS NULL
     OR j.completed_at > now() - interval '2 hours' THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'not_due');
  END IF;

  v_url := nullif(btrim(coalesce(j.google_review_url, '')), '');
  v_to := lower(btrim(coalesce(j.email, '')));
  IF v_url IS NULL OR v_url !~ '^https://' OR v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'no_link_or_email');
  END IF;

  SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
  IF v_token IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'email_not_setup');
  END IF;

  UPDATE public.jobs
     SET review_requested_at = now(), updated_at = now()
   WHERE id = j.id AND review_requested_at IS NULL
   RETURNING review_requested_at INTO v_stamped;
  IF v_stamped IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'already_requested');
  END IF;

  v_first := coalesce(nullif(btrim(j.first_name), ''), split_part(coalesce(j.customer_name, ''), ' ', 1), 'there');
  v_company := coalesce(nullif(btrim(j.company_name), ''), 'our team');
  v_subject := 'Quick favour after today''s aircon visit — ' || v_company;
  v_html := public._review_request_html(v_first, v_company, v_url);

  SELECT net.http_post(
    url := v_fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-webhook-token', v_token::text),
    body := jsonb_build_object(
      'to', v_to,
      'subject', v_subject,
      'html', v_html,
      'signature_mode', 'company',
      'company_id', j.company_id
    )
  ) INTO v_req;

  INSERT INTO public.email_events (email_id, event_type, recipient_email, event_data)
  VALUES (
    'net:' || v_req::text,
    'review_request_auto_queued',
    v_to,
    jsonb_build_object('job_id', j.id, 'net_request_id', v_req, 'auto', true)
  );

  RETURN jsonb_build_object('ok', true, 'to', v_to, 'review_requested_at', v_stamped, 'net_request_id', v_req);
END;
$$;

REVOKE ALL ON FUNCTION public.send_job_review_request_auto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_job_review_request_auto(uuid) TO service_role;

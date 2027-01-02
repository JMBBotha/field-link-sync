-- Pre-visit sales brief storage, optional customer 3-tap prep page token table,
-- and inclusion of the optional quote-link-style prep URL in the existing sales
-- booking confirmation email (send_booking_confirmation / _booking_email).
--
-- Preview only until applied. Do not apply to production from this draft PR.
-- Rollback:
--   DROP TABLE IF EXISTS public.sales_visit_briefs CASCADE;
--   DROP TABLE IF EXISTS public.sales_visit_prep_tokens CASCADE;
--   Restore public._booking_email and public.send_booking_confirmation from
--   20261103150000_client_callout_wording.sql and 20261105120000_archived_company_dormant.sql.

-- 1. Stored pre-visit sales briefs + delivery log (one per job, salesperson, appointment version)
CREATE TABLE IF NOT EXISTS public.sales_visit_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  recipient_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  appointment_version integer NOT NULL DEFAULT 1 CHECK (appointment_version >= 1),
  scheduled_for timestamptz NOT NULL,
  is_update boolean NOT NULL DEFAULT false,
  recipient_rule_source text NOT NULL DEFAULT 'none'
    CHECK (recipient_rule_source IN ('job_schedule', 'assignment', 'lead_agent', 'conflict', 'none')),
  recipient_conflict boolean NOT NULL DEFAULT false,
  recipient_conflict_details jsonb,
  brief_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  brief_markdown text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'superseded', 'cancelled', 'conflict', 'failed')),
  generated_at timestamptz NOT NULL DEFAULT now(),
  scheduled_send_at timestamptz,
  sent_at timestamptz,
  read_at timestamptz,
  notification_id uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Strictly one brief per job, salesperson and appointment version
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_visit_briefs_job_recipient_version
  ON public.sales_visit_briefs (job_id, recipient_user_id, appointment_version)
  WHERE recipient_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_visit_briefs_company_job
  ON public.sales_visit_briefs (company_id, job_id, appointment_version DESC);

CREATE INDEX IF NOT EXISTS idx_sales_visit_briefs_pending_send
  ON public.sales_visit_briefs (status, scheduled_send_at)
  WHERE status = 'pending';

ALTER TABLE public.sales_visit_briefs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_visit_briefs_select ON public.sales_visit_briefs;
CREATE POLICY sales_visit_briefs_select
  ON public.sales_visit_briefs
  FOR SELECT
  TO authenticated
  USING (
    public.fl_is_company_admin(auth.uid(), company_id)
    OR (
      recipient_user_id = auth.uid()
      AND status IN ('sent', 'pending')
    )
  );

DROP POLICY IF EXISTS sales_visit_briefs_mark_read ON public.sales_visit_briefs;
CREATE POLICY sales_visit_briefs_mark_read
  ON public.sales_visit_briefs
  FOR UPDATE
  TO authenticated
  USING (
    recipient_user_id = auth.uid()
    OR public.fl_is_company_admin(auth.uid(), company_id)
  )
  WITH CHECK (
    recipient_user_id = auth.uid()
    OR public.fl_is_company_admin(auth.uid(), company_id)
  );

-- 2. Optional customer 3-tap pre-visit page tokens & answers (no reminders, no chasers)
-- Taps: (1) roughly how many rooms (1, 2, 3, 4+), (2) which rooms (bedroom, lounge, office, kitchen, other),
-- (3) optional photo upload. All skippable.
CREATE TABLE IF NOT EXISTS public.sales_visit_prep_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  job_id uuid NOT NULL UNIQUE REFERENCES public.jobs(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  public_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18), 'base64url'),
  room_count text CHECK (room_count IS NULL OR room_count IN ('1', '2', '3', '4+')),
  room_types text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (room_types <@ ARRAY['bedroom', 'lounge', 'office', 'kitchen', 'other']::text[]),
  photo_paths text[] NOT NULL DEFAULT '{}'::text[],
  skipped boolean NOT NULL DEFAULT false,
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_visit_prep_tokens_company_job
  ON public.sales_visit_prep_tokens (company_id, job_id);

ALTER TABLE public.sales_visit_prep_tokens ENABLE ROW LEVEL SECURITY;

-- Public reads/writes happen exclusively via the rate-limited visit-prep edge function (service_role).
REVOKE ALL ON TABLE public.sales_visit_prep_tokens FROM PUBLIC, anon;

DROP POLICY IF EXISTS sales_visit_prep_tokens_staff_read ON public.sales_visit_prep_tokens;
CREATE POLICY sales_visit_prep_tokens_staff_read
  ON public.sales_visit_prep_tokens
  FOR SELECT
  TO authenticated
  USING (
    public.fl_is_company_admin(auth.uid(), company_id)
    OR EXISTS (
      SELECT 1
        FROM public.sales_visit_briefs b
       WHERE b.job_id = sales_visit_prep_tokens.job_id
         AND b.company_id = sales_visit_prep_tokens.company_id
         AND b.recipient_user_id = auth.uid()
         AND b.status IN ('sent', 'pending')
    )
  );

-- 3. Update existing booking confirmation email (_booking_email + send_booking_confirmation)
-- to include the optional quote-link-style pre-visit link on sales site visits.
-- Keeps the exact short call-out line for service visits and uses zero WhatsApp wording.
CREATE OR REPLACE FUNCTION public._booking_email(
  p_first text,
  p_kind text,
  p_when timestamptz,
  p_company text,
  p_prep_url text DEFAULT NULL
)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'subject', format('Your %s is booked – %s', w.what, w.day),
    'html', format(
      '<html><body><div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:16px;color:#1f2937"><p>Hi %s,</p><p>Your %s %s is booked for <b>%s%s</b>.</p>%s%s<p>Reply to this email if you need to change it.</p></div></body></html>',
      coalesce(nullif(btrim(p_first), ''), 'there'),
      coalesce(nullif(btrim(p_company), ''), '0800-BE-COOL'),
      w.what,
      w.day,
      w.tm,
      CASE
        WHEN p_kind = 'service' THEN
          '<p style="background:#FFF4E5;border:1px solid #F5B66B;border-radius:8px;padding:10px"><b>Call-out fee:</b> R680 excl. VAT</p>'
        ELSE ''
      END,
      CASE
        WHEN p_kind <> 'service' AND nullif(btrim(coalesce(p_prep_url, '')), '') IS NOT NULL THEN
          format(
            '<p style="background:#F0F7FA;border:1px solid #CBDCE5;border-radius:8px;padding:12px"><b>Optional:</b> If you''d like to tap through 3 quick questions before our visit (how many rooms, which rooms, or a photo), use your visit link: <a href="%s" style="color:#0E4A6B;font-weight:600">Share a quick note before we arrive</a>. Totally optional — feel free to skip it and we''ll work everything out on site.</p>',
            btrim(p_prep_url)
          )
        ELSE ''
      END
    )
  )
  FROM (
    SELECT
      CASE WHEN p_kind = 'service' THEN 'technician visit' ELSE 'free sales site visit' END AS what,
      to_char(p_when AT TIME ZONE 'Africa/Johannesburg', 'FMDay FMDD FMMonth YYYY') AS day,
      CASE WHEN p_when IS NULL THEN '' ELSE ' at ' || to_char(p_when AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') END AS tm
  ) w
$$;
REVOKE ALL ON FUNCTION public._booking_email(text, text, timestamptz, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_booking_confirmation(
  p_job_id uuid,
  p_mode text DEFAULT 'preview',
  p_to text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_uid uuid := auth.uid();
  j record;
  v_kind text;
  v_prep_token text := NULL;
  v_prep_url text := NULL;
  v_msg jsonb;
  v_to text;
  v_token uuid;
  v_req bigint;
  v_app_url text := 'https://field-link-sync.lovable.app';
  v_fn_url text := 'https://rvzapfbifggovccebrjp.supabase.co/functions/v1/send-transactional-email';
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_mode NOT IN ('preview','send') THEN RAISE EXCEPTION 'Unknown mode'; END IF;
  SELECT jb.id, jb.company_id, jb.lead_id, jb.job_type, jb.scheduled_for, c.name, c.email, co.name AS company
    INTO j
    FROM public.jobs jb
    LEFT JOIN public.customers c ON c.id = jb.customer_id
    LEFT JOIN public.companies co ON co.id = jb.company_id
   WHERE jb.id = p_job_id;
  IF j.id IS NULL OR NOT public.fl_is_company_admin(v_uid, j.company_id) THEN RAISE EXCEPTION 'Job not found'; END IF;
  IF p_mode = 'send' AND NOT public.is_company_writable(j.company_id) THEN
    RETURN jsonb_build_object('ok', false, 'skipped', true, 'reason', 'company_archived');
  END IF;
  IF j.scheduled_for IS NULL THEN RAISE EXCEPTION 'Book a date and time first'; END IF;
  v_kind := CASE WHEN j.job_type IN ('service','service_call','repair','maintenance') THEN 'service' ELSE 'installation' END;

  -- For sales site visits, attach the optional quote-link-style pre-visit page URL
  IF v_kind <> 'service' AND j.job_type IN ('sales', 'sales_visit', 'quote', 'quote_visit', 'site_visit', 'assessment', 'survey') THEN
    INSERT INTO public.sales_visit_prep_tokens (company_id, job_id, lead_id)
    VALUES (j.company_id, j.id, j.lead_id)
    ON CONFLICT (job_id) DO UPDATE SET updated_at = now()
    RETURNING public_token INTO v_prep_token;
    IF v_prep_token IS NOT NULL THEN
      v_prep_url := v_app_url || '/visit-prep/' || v_prep_token;
    END IF;
  END IF;

  v_msg := public._booking_email(split_part(coalesce(j.name,''),' ',1), v_kind, j.scheduled_for, j.company, v_prep_url);
  v_to := lower(btrim(coalesce(nullif(btrim(p_to),''), j.email, '')));
  IF p_mode = 'preview' THEN
    RETURN v_msg || jsonb_build_object('ok', true, 'to', v_to, 'call_out', v_kind = 'service', 'prep_url', v_prep_url);
  END IF;
  IF v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'No valid email address'; END IF;
  SELECT email_webhook_token INTO v_token FROM public.app_webhook_config WHERE id = 1;
  IF v_token IS NULL THEN RAISE EXCEPTION 'Email is not set up'; END IF;
  SELECT net.http_post(
    url := v_fn_url,
    headers := jsonb_build_object('Content-Type','application/json','x-email-webhook-token', v_token::text),
    body := jsonb_build_object(
      'to', v_to,
      'subject', v_msg->>'subject',
      'html', v_msg->>'html',
      'signature_mode', 'company',
      'sender_user_id', v_uid::text,
      'company_id', j.company_id
    )
  ) INTO v_req;
  INSERT INTO public.email_events (email_id, event_type, recipient_email, event_data)
  VALUES (
    'net:' || v_req::text,
    'booking_confirmation_queued',
    v_to,
    jsonb_build_object('job_id', j.id, 'call_out', v_kind = 'service', 'prep_url', v_prep_url, 'net_request_id', v_req, 'by', v_uid)
  );
  RETURN jsonb_build_object('ok', true, 'to', v_to, 'subject', v_msg->>'subject', 'prep_url', v_prep_url, 'net_request_id', v_req, 'sent_at', now());
END $$;
REVOKE ALL ON FUNCTION public.send_booking_confirmation(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_booking_confirmation(uuid, text, text) TO authenticated;

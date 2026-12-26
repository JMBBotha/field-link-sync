-- Public /apply contractor applications (26 Dec 2026). Preview only until Johan applies it.
-- Submissions always land as pending. This file never creates a company, login, or network membership.
-- Public callers may only submit through submit_contractor_application (validated + rate-limited).
-- Nobody except is_platform_owner() (johan@0800becool.co.za) can read or review rows.
-- Rollback: supabase/rollback/20261226190000_contractor_applications_rollback.sql
-- Safe to re-run. Do not apply to production from this preview PR.

CREATE TABLE IF NOT EXISTS public.contractor_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  company_name text NOT NULL,
  mobile text NOT NULL,
  email text NOT NULL,
  service_areas text NOT NULL,
  monthly_volume text NOT NULL,
  bottleneck text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  CONSTRAINT contractor_applications_full_name_len CHECK (char_length(full_name) BETWEEN 2 AND 120),
  CONSTRAINT contractor_applications_company_name_len CHECK (char_length(company_name) BETWEEN 2 AND 160),
  CONSTRAINT contractor_applications_mobile_len CHECK (char_length(mobile) BETWEEN 9 AND 20),
  CONSTRAINT contractor_applications_email_len CHECK (char_length(email) BETWEEN 5 AND 160),
  CONSTRAINT contractor_applications_service_areas_len CHECK (char_length(service_areas) BETWEEN 2 AND 400),
  CONSTRAINT contractor_applications_monthly_volume_chk CHECK (monthly_volume IN ('1-10', '11-30', '31+')),
  CONSTRAINT contractor_applications_bottleneck_chk CHECK (
    bottleneck IN ('Slow quoting', 'Missed leads', 'Chasing deposits', 'Team scheduling')
  ),
  CONSTRAINT contractor_applications_status_chk CHECK (status IN ('pending', 'reviewed', 'approved', 'declined'))
);

CREATE INDEX IF NOT EXISTS contractor_applications_status_created_idx
  ON public.contractor_applications (status, created_at DESC);
CREATE INDEX IF NOT EXISTS contractor_applications_email_created_idx
  ON public.contractor_applications (lower(email), created_at DESC);

ALTER TABLE public.contractor_applications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.contractor_applications FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.contractor_applications TO service_role;
GRANT SELECT, UPDATE ON TABLE public.contractor_applications TO authenticated;

DROP POLICY IF EXISTS contractor_applications_owner_select ON public.contractor_applications;
CREATE POLICY contractor_applications_owner_select
  ON public.contractor_applications
  FOR SELECT
  TO authenticated
  USING (public.is_platform_owner());

DROP POLICY IF EXISTS contractor_applications_owner_update ON public.contractor_applications;
CREATE POLICY contractor_applications_owner_update
  ON public.contractor_applications
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_owner())
  WITH CHECK (public.is_platform_owner());

-- No INSERT / DELETE policies for anon or authenticated. Public writes go through the RPC only.

CREATE OR REPLACE FUNCTION public.submit_contractor_application(
  p_full_name text,
  p_company_name text,
  p_mobile text,
  p_email text,
  p_service_areas text,
  p_monthly_volume text,
  p_bottleneck text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v_full_name text := btrim(coalesce(p_full_name, ''));
  v_company_name text := btrim(coalesce(p_company_name, ''));
  v_mobile_raw text := btrim(coalesce(p_mobile, ''));
  v_mobile_digits text := regexp_replace(v_mobile_raw, '[^0-9]', '', 'g');
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_service_areas text := btrim(coalesce(p_service_areas, ''));
  v_volume text := replace(btrim(coalesce(p_monthly_volume, '')), '–', '-');
  v_bottleneck text := btrim(coalesce(p_bottleneck, ''));
  v_recent int;
BEGIN
  IF char_length(v_full_name) < 2 OR char_length(v_full_name) > 120 THEN
    RAISE EXCEPTION 'Please enter your full name' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_company_name) < 2 OR char_length(v_company_name) > 160 THEN
    RAISE EXCEPTION 'Please enter your company name' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_mobile_digits) < 9 OR char_length(v_mobile_digits) > 15 THEN
    RAISE EXCEPTION 'Please enter a valid mobile number' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 160 THEN
    RAISE EXCEPTION 'Please enter a valid email address' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_service_areas) < 2 OR char_length(v_service_areas) > 400 THEN
    RAISE EXCEPTION 'Please tell us which province or metro areas you service' USING ERRCODE = '22023';
  END IF;
  IF v_volume NOT IN ('1-10', '11-30', '31+') THEN
    RAISE EXCEPTION 'Please choose how many quotes or jobs you handle each month' USING ERRCODE = '22023';
  END IF;
  IF v_bottleneck NOT IN ('Slow quoting', 'Missed leads', 'Chasing deposits', 'Team scheduling') THEN
    RAISE EXCEPTION 'Please choose your biggest bottleneck' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_recent
    FROM public.contractor_applications
   WHERE created_at > now() - interval '15 minutes'
     AND (lower(email) = v_email OR regexp_replace(mobile, '[^0-9]', '', 'g') = v_mobile_digits);
  IF v_recent >= 2 THEN
    RAISE EXCEPTION 'Please wait before sending another application' USING ERRCODE = '54000';
  END IF;

  -- Same email already waiting: keep the first pending row and do not leak extra detail.
  IF EXISTS (
    SELECT 1 FROM public.contractor_applications
     WHERE lower(email) = v_email AND status = 'pending'
  ) THEN
    RETURN jsonb_build_object('ok', true, 'status', 'pending');
  END IF;

  INSERT INTO public.contractor_applications (
    full_name, company_name, mobile, email, service_areas, monthly_volume, bottleneck, status
  ) VALUES (
    v_full_name, v_company_name, v_mobile_raw, v_email, v_service_areas, v_volume, v_bottleneck, 'pending'
  );

  RETURN jsonb_build_object('ok', true, 'status', 'pending');
END;
$f$;

REVOKE ALL ON FUNCTION public.submit_contractor_application(text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_contractor_application(text, text, text, text, text, text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_list_contractor_applications()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
BEGIN
  IF NOT public.is_platform_owner() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC)
    FROM (
      SELECT
        id,
        full_name,
        company_name,
        mobile,
        email,
        service_areas,
        monthly_volume,
        bottleneck,
        status,
        created_at,
        reviewed_at
      FROM public.contractor_applications
      ORDER BY created_at DESC
      LIMIT 300
    ) t
  ), '[]'::jsonb);
END;
$f$;

REVOKE ALL ON FUNCTION public.super_admin_list_contractor_applications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_contractor_applications() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_set_contractor_application_status(
  p_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_row public.contractor_applications%ROWTYPE;
BEGIN
  IF NOT public.is_platform_owner() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('pending', 'reviewed', 'approved', 'declined') THEN
    RAISE EXCEPTION 'Unknown status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.contractor_applications
     SET status = v_status,
         reviewed_at = CASE WHEN v_status = 'pending' THEN NULL ELSE now() END,
         reviewed_by = CASE WHEN v_status = 'pending' THEN NULL ELSE auth.uid() END
   WHERE id = p_id
   RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002';
  END IF;

  -- Status only. Approving never creates a company, login, or network membership.
  RETURN jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'reviewed_at', v_row.reviewed_at
  );
END;
$f$;

REVOKE ALL ON FUNCTION public.super_admin_set_contractor_application_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_set_contractor_application_status(uuid, text) TO authenticated, service_role;

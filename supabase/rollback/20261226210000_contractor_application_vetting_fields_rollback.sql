-- Rollback for 20261226210000_contractor_application_vetting_fields.sql
-- Restores the original 7-arg submit RPC and list RPC, then drops the additive columns.
-- Does not drop public.contractor_applications.

DROP FUNCTION IF EXISTS public.submit_contractor_application(text, text, text, text, text, text, text, text, text, text, text[], text, text, text);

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

ALTER TABLE public.contractor_applications
  DROP CONSTRAINT IF EXISTS contractor_applications_team_count_chk,
  DROP CONSTRAINT IF EXISTS contractor_applications_owner_involvement_chk,
  DROP CONSTRAINT IF EXISTS contractor_applications_years_in_business_chk,
  DROP CONSTRAINT IF EXISTS contractor_applications_work_focus_chk,
  DROP CONSTRAINT IF EXISTS contractor_applications_quoting_setup_chk,
  DROP CONSTRAINT IF EXISTS contractor_applications_saracca_status_chk,
  DROP CONSTRAINT IF EXISTS contractor_applications_website_url_chk;

ALTER TABLE public.contractor_applications
  DROP COLUMN IF EXISTS team_count,
  DROP COLUMN IF EXISTS owner_involvement,
  DROP COLUMN IF EXISTS years_in_business,
  DROP COLUMN IF EXISTS work_focus,
  DROP COLUMN IF EXISTS current_quoting_setup,
  DROP COLUMN IF EXISTS saracca_status,
  DROP COLUMN IF EXISTS website_or_facebook_url;

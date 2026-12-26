-- Additive /apply vetting fields (26 Dec 2026). Preview only until Johan applies it.
-- Adds nullable operational columns to public.contractor_applications.
-- Recreates submit_contractor_application with backwards-compatible NULL defaults.
-- Recreates super_admin_list_contractor_applications so /admin/super receives the new columns.
-- Public writes stay RPC-only. Reads stay locked to is_platform_owner().
-- Rollback: supabase/rollback/20261226210000_contractor_application_vetting_fields_rollback.sql
-- Safe to re-run. Do not apply to production from this preview PR.

ALTER TABLE public.contractor_applications
  ADD COLUMN IF NOT EXISTS team_count text,
  ADD COLUMN IF NOT EXISTS owner_involvement text,
  ADD COLUMN IF NOT EXISTS years_in_business text,
  ADD COLUMN IF NOT EXISTS work_focus text[],
  ADD COLUMN IF NOT EXISTS current_quoting_setup text,
  ADD COLUMN IF NOT EXISTS saracca_status text,
  ADD COLUMN IF NOT EXISTS website_or_facebook_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_team_count_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_team_count_chk
      CHECK (team_count IS NULL OR team_count IN ('1 team', '2–3 teams', '4–6 teams', '7+ teams'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_owner_involvement_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_owner_involvement_chk
      CHECK (owner_involvement IS NULL OR owner_involvement IN (
        'On the tools & quoting',
        'Quotes & manages, techs install',
        'Office / director only'
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_years_in_business_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_years_in_business_chk
      CHECK (years_in_business IS NULL OR years_in_business IN ('Under 1 yr', '1–3 yrs', '3–5 yrs', '5+ yrs'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_work_focus_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_work_focus_chk
      CHECK (
        work_focus IS NULL
        OR (
          cardinality(work_focus) BETWEEN 1 AND 4
          AND work_focus <@ ARRAY[
            'Residential splits',
            'Commercial & ducted',
            'Service & repairs',
            'Heat pumps'
          ]::text[]
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_quoting_setup_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_quoting_setup_chk
      CHECK (current_quoting_setup IS NULL OR current_quoting_setup IN (
        'Spreadsheets / PDF',
        'Manual / phone',
        'Accounting app (Xero / Sage)',
        'Another field app'
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_saracca_status_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_saracca_status_chk
      CHECK (saracca_status IS NULL OR saracca_status IN ('Yes', 'In progress', 'No'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contractor_applications_website_url_chk'
  ) THEN
    ALTER TABLE public.contractor_applications
      ADD CONSTRAINT contractor_applications_website_url_chk
      CHECK (
        website_or_facebook_url IS NULL
        OR (
          char_length(website_or_facebook_url) BETWEEN 8 AND 300
          AND website_or_facebook_url ~* '^https?://[^[:space:]/]+\.[^[:space:]]+'
          AND website_or_facebook_url !~* '^(javascript|data|vbscript|file|blob|about):'
        )
      );
  END IF;
END $$;

-- Keep the original 7-arg signature working for older callers (new params default to NULL).
DROP FUNCTION IF EXISTS public.submit_contractor_application(text, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.submit_contractor_application(text, text, text, text, text, text, text, text, text, text, text[], text, text, text);

CREATE OR REPLACE FUNCTION public.submit_contractor_application(
  p_full_name text,
  p_company_name text,
  p_mobile text,
  p_email text,
  p_service_areas text,
  p_monthly_volume text,
  p_bottleneck text,
  p_team_count text DEFAULT NULL,
  p_owner_involvement text DEFAULT NULL,
  p_years_in_business text DEFAULT NULL,
  p_work_focus text[] DEFAULT NULL,
  p_current_quoting_setup text DEFAULT NULL,
  p_saracca_status text DEFAULT NULL,
  p_website_or_facebook_url text DEFAULT NULL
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
  v_team_count text := nullif(btrim(coalesce(p_team_count, '')), '');
  v_owner_involvement text := nullif(btrim(coalesce(p_owner_involvement, '')), '');
  v_years_in_business text := nullif(btrim(coalesce(p_years_in_business, '')), '');
  v_work_focus text[] := p_work_focus;
  v_quoting_setup text := nullif(btrim(coalesce(p_current_quoting_setup, '')), '');
  v_saracca_status text := nullif(btrim(coalesce(p_saracca_status, '')), '');
  v_website text := nullif(btrim(coalesce(p_website_or_facebook_url, '')), '');
  v_recent int;
  v_focus text;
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

  -- New operational fields stay optional at the RPC so older callers remain valid.
  -- When a value is sent, it must match the allowed tap-pill set.
  IF v_team_count IS NOT NULL AND v_team_count NOT IN ('1 team', '2–3 teams', '4–6 teams', '7+ teams') THEN
    RAISE EXCEPTION 'Please choose how many installation or service teams you have' USING ERRCODE = '22023';
  END IF;
  IF v_owner_involvement IS NOT NULL AND v_owner_involvement NOT IN (
    'On the tools & quoting',
    'Quotes & manages, techs install',
    'Office / director only'
  ) THEN
    RAISE EXCEPTION 'Please choose how hands-on the owner is' USING ERRCODE = '22023';
  END IF;
  IF v_years_in_business IS NOT NULL AND v_years_in_business NOT IN ('Under 1 yr', '1–3 yrs', '3–5 yrs', '5+ yrs') THEN
    RAISE EXCEPTION 'Please choose how many years you have been in the HVAC business' USING ERRCODE = '22023';
  END IF;
  IF v_work_focus IS NOT NULL THEN
    IF cardinality(v_work_focus) < 1 OR cardinality(v_work_focus) > 4 THEN
      RAISE EXCEPTION 'Please choose at least one main work focus' USING ERRCODE = '22023';
    END IF;
    FOREACH v_focus IN ARRAY v_work_focus LOOP
      IF btrim(coalesce(v_focus, '')) NOT IN (
        'Residential splits',
        'Commercial & ducted',
        'Service & repairs',
        'Heat pumps'
      ) THEN
        RAISE EXCEPTION 'Please choose at least one main work focus' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;
  IF v_quoting_setup IS NOT NULL AND v_quoting_setup NOT IN (
    'Spreadsheets / PDF',
    'Manual / phone',
    'Accounting app (Xero / Sage)',
    'Another field app'
  ) THEN
    RAISE EXCEPTION 'Please choose your current quoting setup' USING ERRCODE = '22023';
  END IF;
  IF v_saracca_status IS NOT NULL AND v_saracca_status NOT IN ('Yes', 'In progress', 'No') THEN
    RAISE EXCEPTION 'Please choose your SARACCA registration status' USING ERRCODE = '22023';
  END IF;

  IF v_website IS NOT NULL THEN
    IF char_length(v_website) > 300 OR v_website ~ '[[:space:]<>]' THEN
      RAISE EXCEPTION 'Please enter a valid website or Facebook page URL' USING ERRCODE = '22023';
    END IF;
    IF v_website ~* '^(javascript|data|vbscript|file|blob|about|chrome|intent|mailto|ftp):' THEN
      RAISE EXCEPTION 'Please enter a valid website or Facebook page URL' USING ERRCODE = '22023';
    END IF;
    IF v_website !~* '^https?://' THEN
      IF v_website ~* '^[a-z][a-z0-9+.-]*:' THEN
        RAISE EXCEPTION 'Please enter a valid website or Facebook page URL' USING ERRCODE = '22023';
      END IF;
      v_website := 'https://' || regexp_replace(v_website, '^//', '');
    END IF;
    IF v_website !~* '^https?://[^[:space:]/@]+\.[^[:space:]/]+' THEN
      RAISE EXCEPTION 'Please enter a valid website or Facebook page URL' USING ERRCODE = '22023';
    END IF;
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
    full_name, company_name, mobile, email, service_areas, monthly_volume, bottleneck, status,
    team_count, owner_involvement, years_in_business, work_focus, current_quoting_setup,
    saracca_status, website_or_facebook_url
  ) VALUES (
    v_full_name, v_company_name, v_mobile_raw, v_email, v_service_areas, v_volume, v_bottleneck, 'pending',
    v_team_count, v_owner_involvement, v_years_in_business, v_work_focus, v_quoting_setup,
    v_saracca_status, v_website
  );

  RETURN jsonb_build_object('ok', true, 'status', 'pending');
END;
$f$;

REVOKE ALL ON FUNCTION public.submit_contractor_application(text, text, text, text, text, text, text, text, text, text, text[], text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_contractor_application(text, text, text, text, text, text, text, text, text, text, text[], text, text, text) TO anon, authenticated, service_role;

-- No new table grants. Anon still has zero SELECT/INSERT/UPDATE/DELETE on contractor_applications.
REVOKE ALL ON TABLE public.contractor_applications FROM PUBLIC, anon;
GRANT ALL ON TABLE public.contractor_applications TO service_role;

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
        reviewed_at,
        team_count,
        owner_involvement,
        years_in_business,
        work_focus,
        current_quoting_setup,
        saracca_status,
        website_or_facebook_url
      FROM public.contractor_applications
      ORDER BY created_at DESC
      LIMIT 300
    ) t
  ), '[]'::jsonb);
END;
$f$;

REVOKE ALL ON FUNCTION public.super_admin_list_contractor_applications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_contractor_applications() TO authenticated, service_role;

-- Super-Admin Console (23 Dec 2026). Preview only until Johan applies it.
-- Every RPC and table policy checks public.is_platform_owner() (Johan's login only).
-- Rollback: supabase/rollback/20261223070000_super_admin_console_rollback.sql
-- Safe to re-run.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._super_admin_require()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
BEGIN
  IF NOT public.is_platform_owner() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
END;
$f$;
REVOKE ALL ON FUNCTION public._super_admin_require() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._super_admin_require() TO service_role;

CREATE OR REPLACE FUNCTION public._super_admin_redact(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $f$
  SELECT CASE
    WHEN p_text IS NULL THEN NULL
    ELSE left(
      regexp_replace(
        regexp_replace(
          regexp_replace(p_text, '(password|passwd|pwd|secret|token|authorization|bearer|api[_-]?key|refresh_token|access_token)[=: ]+[^[:space:],;]+', '\1=[redacted]', 'gi'),
          'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]+', '[redacted-jwt]', 'g'
        ),
        '\m[0-9]{13,19}\M', '[redacted-number]', 'g'
      ),
      4000
    )
  END;
$f$;
REVOKE ALL ON FUNCTION public._super_admin_redact(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._super_admin_redact(text) TO service_role;

CREATE OR REPLACE FUNCTION public._super_admin_actor_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
  SELECT coalesce(
    nullif(lower(auth.jwt() ->> 'email'), ''),
    (SELECT lower(u.email) FROM auth.users u WHERE u.id = auth.uid()),
    ''
  );
$f$;
REVOKE ALL ON FUNCTION public._super_admin_actor_email() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._super_admin_actor_email() TO service_role;

-- ---------------------------------------------------------------------------
-- Append-only admin audit log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.super_admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_email text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  target_label text,
  before_json jsonb,
  after_json jsonb
);

CREATE INDEX IF NOT EXISTS super_admin_audit_log_created_idx
  ON public.super_admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS super_admin_audit_log_action_idx
  ON public.super_admin_audit_log (action);

ALTER TABLE public.super_admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.super_admin_audit_log FROM anon, authenticated, PUBLIC;
GRANT SELECT ON public.super_admin_audit_log TO authenticated;
GRANT SELECT, INSERT ON public.super_admin_audit_log TO service_role;

DROP POLICY IF EXISTS super_admin_audit_log_owner_read ON public.super_admin_audit_log;
CREATE POLICY super_admin_audit_log_owner_read ON public.super_admin_audit_log
  FOR SELECT TO authenticated
  USING (public.is_platform_owner());

CREATE OR REPLACE FUNCTION public._super_admin_audit_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $f$
BEGIN
  RAISE EXCEPTION 'super_admin_audit_log is append-only';
END;
$f$;

DROP TRIGGER IF EXISTS super_admin_audit_log_no_update ON public.super_admin_audit_log;
CREATE TRIGGER super_admin_audit_log_no_update
  BEFORE UPDATE OR DELETE ON public.super_admin_audit_log
  FOR EACH ROW EXECUTE FUNCTION public._super_admin_audit_append_only();

CREATE OR REPLACE FUNCTION public._super_admin_audit(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_target_label text,
  p_before jsonb,
  p_after jsonb,
  p_actor_id uuid DEFAULT NULL,
  p_actor_email text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.super_admin_audit_log (
    actor_id, actor_email, action, target_type, target_id, target_label, before_json, after_json
  ) VALUES (
    coalesce(p_actor_id, auth.uid()),
    coalesce(nullif(p_actor_email, ''), public._super_admin_actor_email(), 'unknown'),
    p_action, p_target_type, p_target_id, p_target_label, p_before, p_after
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$f$;
REVOKE ALL ON FUNCTION public._super_admin_audit(text, text, text, text, jsonb, jsonb, uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._super_admin_audit(text, text, text, text, jsonb, jsonb, uuid, text) TO service_role;

-- Edge function records Auth Admin actions after it has already checked is_platform_owner.
CREATE OR REPLACE FUNCTION public.super_admin_log_action(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_target_label text,
  p_before jsonb DEFAULT NULL,
  p_after jsonb DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
BEGIN
  PERFORM public._super_admin_require();
  IF p_action IS NULL OR length(trim(p_action)) = 0 THEN
    RAISE EXCEPTION 'Action is required';
  END IF;
  RETURN public._super_admin_audit(p_action, p_target_type, p_target_id, p_target_label, p_before, p_after);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_log_action(text, text, text, text, jsonb, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_log_action(text, text, text, text, jsonb, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Platform error log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_error_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('client', 'edge')),
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('debug', 'info', 'warn', 'error', 'fatal')),
  message text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_id uuid,
  user_email text,
  company_id uuid,
  route text,
  function_name text
);

CREATE INDEX IF NOT EXISTS platform_error_logs_created_idx
  ON public.platform_error_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS platform_error_logs_company_idx
  ON public.platform_error_logs (company_id);

ALTER TABLE public.platform_error_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_error_logs FROM anon, authenticated, PUBLIC;
GRANT SELECT ON public.platform_error_logs TO authenticated;
GRANT SELECT, INSERT ON public.platform_error_logs TO service_role;

DROP POLICY IF EXISTS platform_error_logs_owner_read ON public.platform_error_logs;
CREATE POLICY platform_error_logs_owner_read ON public.platform_error_logs
  FOR SELECT TO authenticated
  USING (public.is_platform_owner());

CREATE OR REPLACE FUNCTION public.log_client_error(
  p_message text,
  p_severity text DEFAULT 'error',
  p_route text DEFAULT NULL,
  p_context jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v_id uuid;
  v_email text;
  v_company uuid;
  v_recent int;
  v_ctx jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_recent
    FROM public.platform_error_logs
   WHERE user_id = auth.uid()
     AND created_at > now() - interval '10 minutes';
  IF v_recent >= 20 THEN
    RETURN NULL;
  END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = auth.uid();
  SELECT p.company_id INTO v_company FROM public.profiles p WHERE p.id = auth.uid();
  v_ctx := coalesce(p_context, '{}'::jsonb);
  -- Drop keys that could carry secrets.
  v_ctx := v_ctx - ARRAY['password','passwd','token','access_token','refresh_token','authorization','secret','card','card_number','cvv'];
  INSERT INTO public.platform_error_logs (
    source, severity, message, context, user_id, user_email, company_id, route
  ) VALUES (
    'client',
    CASE WHEN p_severity IN ('debug','info','warn','error','fatal') THEN p_severity ELSE 'error' END,
    public._super_admin_redact(coalesce(nullif(trim(p_message), ''), 'Unknown client error')),
    jsonb_build_object(
      'stack', public._super_admin_redact(v_ctx ->> 'stack'),
      'component_stack', public._super_admin_redact(v_ctx ->> 'component_stack'),
      'href', left(coalesce(v_ctx ->> 'href', ''), 500)
    ),
    auth.uid(),
    v_email,
    v_company,
    left(coalesce(p_route, ''), 300)
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$f$;
REVOKE ALL ON FUNCTION public.log_client_error(text, text, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.log_client_error(text, text, text, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Feature flags
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feature_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE UNIQUE INDEX IF NOT EXISTS feature_flags_global_key
  ON public.feature_flags (key) WHERE company_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS feature_flags_company_key
  ON public.feature_flags (key, company_id) WHERE company_id IS NOT NULL;

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feature_flags FROM anon, authenticated, PUBLIC;
GRANT SELECT ON public.feature_flags TO authenticated;
GRANT ALL ON public.feature_flags TO service_role;

DROP POLICY IF EXISTS feature_flags_read ON public.feature_flags;
CREATE POLICY feature_flags_read ON public.feature_flags
  FOR SELECT TO authenticated
  USING (
    public.is_platform_owner()
    OR company_id IS NULL
    OR company_id = public.caller_company_id()
  );

INSERT INTO public.feature_flags (key, label, description, enabled)
SELECT v.key, v.label, v.description, true
  FROM (VALUES
    ('mandy_voice_assistant', 'Mandy voice assistant', 'Dashboard Mandy voice and chat. Company rows also follow companies.mandy_enabled.'),
    ('quote_pdf_export', 'Quote PDF export', 'Staff can download or email quote PDFs.'),
    ('whatsapp_notifications', 'WhatsApp notifications', 'Outbound WhatsApp notices to staff and clients.'),
    ('bank_allocation', 'Bank allocation', 'FNB alert ingest and invoice allocation.'),
    ('new_company_signups', 'New company signups', 'Public company registration.')
  ) AS v(key, label, description)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.feature_flags f WHERE f.key = v.key AND f.company_id IS NULL
 );

CREATE OR REPLACE FUNCTION public.is_feature_enabled(p_key text, p_company uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v_company uuid := coalesce(p_company, public.caller_company_id());
  v_override boolean;
  v_global boolean;
  v_mandy boolean;
BEGIN
  IF p_key IS NULL OR length(trim(p_key)) = 0 THEN
    RETURN false;
  END IF;
  IF v_company IS NOT NULL THEN
    SELECT f.enabled INTO v_override
      FROM public.feature_flags f
     WHERE f.key = p_key AND f.company_id = v_company;
  END IF;
  SELECT f.enabled INTO v_global
    FROM public.feature_flags f
   WHERE f.key = p_key AND f.company_id IS NULL;
  IF p_key = 'mandy_voice_assistant' AND v_company IS NOT NULL THEN
    SELECT c.mandy_enabled INTO v_mandy FROM public.companies c WHERE c.id = v_company;
    IF v_mandy IS FALSE THEN
      RETURN false;
    END IF;
  END IF;
  RETURN coalesce(v_override, v_global, true);
END;
$f$;
REVOKE ALL ON FUNCTION public.is_feature_enabled(text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_feature_enabled(text, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cross-company reads
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.super_admin_list_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
BEGIN
  PERFORM public._super_admin_require();
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x.signup_at DESC NULLS LAST)
    FROM (
      SELECT
        u.id AS user_id,
        coalesce(nullif(p.full_name, ''), u.email, 'Unnamed') AS name,
        u.email::text AS email,
        coalesce((
          SELECT string_agg(r.role::text, ', ' ORDER BY r.role::text)
            FROM public.user_roles r WHERE r.user_id = u.id
        ), 'none') AS role,
        p.company_id,
        c.name AS company_name,
        u.created_at AS signup_at,
        u.last_sign_in_at,
        c.plan_code,
        c.plan_status,
        c.status AS company_status,
        CASE
          WHEN u.banned_until IS NOT NULL AND u.banned_until > now() THEN 'Blocked'
          ELSE 'Active'
        END AS account_status,
        (u.banned_until IS NOT NULL AND u.banned_until > now()) AS banned
      FROM auth.users u
      LEFT JOIN public.profiles p ON p.id = u.id
      LEFT JOIN public.companies c ON c.id = p.company_id
    ) x
  ), '[]'::jsonb);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_list_users() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_users() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_list_companies()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
BEGIN
  PERFORM public._super_admin_require();
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x.name)
    FROM (
      SELECT
        c.id AS company_id,
        c.name,
        c.status,
        c.plan_code,
        c.plan_status,
        c.mandy_enabled,
        c.is_master,
        c.created_at,
        (SELECT count(*) FROM public.profiles p WHERE p.company_id = c.id) AS user_count
      FROM public.companies c
    ) x
  ), '[]'::jsonb);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_list_companies() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_companies() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_search(p_query text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
BEGIN
  PERFORM public._super_admin_require();
  IF q = '' THEN
    RETURN jsonb_build_object('users', '[]'::jsonb, 'companies', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'users', coalesce((
      SELECT jsonb_agg(row_to_json(x)::jsonb)
      FROM (
        SELECT u.id AS user_id, coalesce(p.full_name, u.email) AS name, u.email::text AS email,
               c.name AS company_name, p.company_id
          FROM auth.users u
          LEFT JOIN public.profiles p ON p.id = u.id
          LEFT JOIN public.companies c ON c.id = p.company_id
         WHERE lower(coalesce(p.full_name, '')) LIKE '%' || q || '%'
            OR lower(coalesce(u.email, '')) LIKE '%' || q || '%'
         LIMIT 40
      ) x
    ), '[]'::jsonb),
    'companies', coalesce((
      SELECT jsonb_agg(row_to_json(x)::jsonb)
      FROM (
        SELECT c.id AS company_id, c.name, c.status, c.plan_code, c.plan_status
          FROM public.companies c
         WHERE lower(c.name) LIKE '%' || q || '%'
            OR lower(c.status) LIKE '%' || q || '%'
            OR lower(coalesce(c.plan_code, '')) LIKE '%' || q || '%'
            OR lower(coalesce(c.plan_status, '')) LIKE '%' || q || '%'
         LIMIT 40
      ) x
    ), '[]'::jsonb)
  );
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_search(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_search(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_inspect_company(p_company uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v_company public.companies%ROWTYPE;
  v_snap jsonb;
BEGIN
  PERFORM public._super_admin_require();
  SELECT * INTO v_company FROM public.companies WHERE id = p_company;
  IF v_company.id IS NULL THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  v_snap := jsonb_build_object(
    'company', jsonb_build_object(
      'id', v_company.id,
      'name', v_company.name,
      'status', v_company.status,
      'plan_code', v_company.plan_code,
      'plan_status', v_company.plan_status,
      'mandy_enabled', v_company.mandy_enabled,
      'is_master', v_company.is_master
    ),
    'team', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', p.id, 'name', p.full_name, 'role', coalesce((
          SELECT string_agg(r.role::text, ', ') FROM public.user_roles r WHERE r.user_id = p.id
        ), 'none')
      ) ORDER BY p.full_name)
      FROM public.profiles p WHERE p.company_id = p_company
    ), '[]'::jsonb),
    'quotes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', q.id, 'quote_number', q.quote_number, 'customer_name', q.customer_name,
        'status', q.status, 'total', q.total, 'created_at', q.created_at
      ) ORDER BY q.created_at DESC)
      FROM (
        SELECT * FROM public.quotes WHERE company_id = p_company ORDER BY created_at DESC LIMIT 12
      ) q
    ), '[]'::jsonb),
    'invoices', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'invoice_number', i.invoice_number, 'customer_name', i.customer_name,
        'status', i.status, 'grand_total', i.grand_total, 'created_at', i.created_at
      ) ORDER BY i.created_at DESC)
      FROM (
        SELECT * FROM public.invoices WHERE company_id = p_company ORDER BY created_at DESC LIMIT 12
      ) i
    ), '[]'::jsonb),
    'jobs', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'status', j.status, 'scheduled_for', j.scheduled_for, 'created_at', j.created_at
      ) ORDER BY j.created_at DESC)
      FROM (
        SELECT * FROM public.jobs WHERE company_id = p_company ORDER BY created_at DESC NULLS LAST LIMIT 12
      ) j
    ), '[]'::jsonb),
    'leads', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'customer_name', l.customer_name, 'lead_status', l.lead_status, 'created_at', l.created_at
      ) ORDER BY l.created_at DESC)
      FROM (
        SELECT * FROM public.leads WHERE company_id = p_company ORDER BY created_at DESC NULLS LAST LIMIT 12
      ) l
    ), '[]'::jsonb),
    'customers', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', cu.id, 'name', cu.name, 'email', cu.email, 'created_at', cu.created_at
      ) ORDER BY cu.created_at DESC)
      FROM (
        SELECT * FROM public.customers WHERE company_id = p_company ORDER BY created_at DESC LIMIT 12
      ) cu
    ), '[]'::jsonb)
  );

  PERFORM public._super_admin_audit(
    'view_as_readonly', 'company', p_company::text, v_company.name,
    NULL, jsonb_build_object('company_id', p_company, 'name', v_company.name)
  );
  RETURN v_snap;
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_inspect_company(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_inspect_company(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Mutations (Postgres)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.super_admin_set_company_status(p_company uuid, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v public.companies%ROWTYPE;
BEGIN
  PERFORM public._super_admin_require();
  IF p_status NOT IN ('active', 'on_hold', 'archived') THEN
    RAISE EXCEPTION 'Status must be active, on_hold, or archived';
  END IF;
  SELECT * INTO v FROM public.companies WHERE id = p_company FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Company not found'; END IF;
  IF v.is_master AND p_status <> 'active' THEN
    RAISE EXCEPTION 'The master company cannot be suspended or archived';
  END IF;
  UPDATE public.companies SET status = p_status, updated_at = now() WHERE id = p_company;
  PERFORM public._super_admin_audit(
    CASE WHEN p_status = 'active' THEN 'company_unsuspend' ELSE 'company_suspend' END,
    'company', p_company::text, v.name,
    jsonb_build_object('status', v.status),
    jsonb_build_object('status', p_status)
  );
  RETURN jsonb_build_object('ok', true, 'company_id', p_company, 'status', p_status);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_set_company_status(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_set_company_status(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_set_company_plan(
  p_company uuid,
  p_plan_code text DEFAULT NULL,
  p_plan_status text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v public.companies%ROWTYPE;
  v_code text;
  v_status text;
BEGIN
  PERFORM public._super_admin_require();
  SELECT * INTO v FROM public.companies WHERE id = p_company FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Company not found'; END IF;
  v_code := coalesce(nullif(trim(p_plan_code), ''), v.plan_code);
  v_status := coalesce(nullif(trim(p_plan_status), ''), v.plan_status);
  IF v_status NOT IN ('pending_contract','active','grace','suspended','cancelled') THEN
    RAISE EXCEPTION 'Unknown plan status';
  END IF;
  UPDATE public.companies
     SET plan_code = v_code, plan_status = v_status, updated_at = now()
   WHERE id = p_company;
  PERFORM public._super_admin_audit(
    'plan_change', 'company', p_company::text, v.name,
    jsonb_build_object('plan_code', v.plan_code, 'plan_status', v.plan_status),
    jsonb_build_object('plan_code', v_code, 'plan_status', v_status)
  );
  RETURN jsonb_build_object('ok', true, 'plan_code', v_code, 'plan_status', v_status);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_set_company_plan(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_set_company_plan(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_list_feature_flags()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
BEGIN
  PERFORM public._super_admin_require();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', f.id,
      'key', f.key,
      'label', f.label,
      'description', f.description,
      'enabled', f.enabled,
      'company_id', f.company_id,
      'company_name', c.name,
      'updated_at', f.updated_at,
      'mandy_enabled', c.mandy_enabled
    ) ORDER BY f.key, c.name NULLS FIRST)
    FROM public.feature_flags f
    LEFT JOIN public.companies c ON c.id = f.company_id
  ), '[]'::jsonb);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_list_feature_flags() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_feature_flags() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_set_feature_flag(
  p_key text,
  p_enabled boolean,
  p_company uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  v_before public.feature_flags%ROWTYPE;
  v_after public.feature_flags%ROWTYPE;
  v_label text;
BEGIN
  PERFORM public._super_admin_require();
  IF p_key IS NULL OR length(trim(p_key)) = 0 THEN
    RAISE EXCEPTION 'Flag key is required';
  END IF;

  IF p_company IS NULL THEN
    SELECT * INTO v_before FROM public.feature_flags WHERE key = p_key AND company_id IS NULL;
  ELSE
    SELECT * INTO v_before FROM public.feature_flags WHERE key = p_key AND company_id = p_company;
  END IF;

  IF v_before.id IS NULL THEN
    SELECT label INTO v_label FROM public.feature_flags WHERE key = p_key AND company_id IS NULL;
    INSERT INTO public.feature_flags (key, label, description, enabled, company_id, updated_at, updated_by)
    VALUES (
      p_key,
      coalesce(v_label, p_key),
      CASE WHEN p_company IS NULL THEN '' ELSE 'Company override' END,
      p_enabled, p_company, now(), auth.uid()
    )
    RETURNING * INTO v_after;
  ELSE
    UPDATE public.feature_flags
       SET enabled = p_enabled, updated_at = now(), updated_by = auth.uid()
     WHERE id = v_before.id
    RETURNING * INTO v_after;
  END IF;

  IF p_key = 'mandy_voice_assistant' AND p_company IS NOT NULL THEN
    UPDATE public.companies SET mandy_enabled = p_enabled, updated_at = now() WHERE id = p_company;
  END IF;

  PERFORM public._super_admin_audit(
    'feature_toggle', 'feature_flag', v_after.id::text,
    p_key || coalesce(' @ ' || p_company::text, ' (global)'),
    jsonb_build_object('enabled', v_before.enabled, 'company_id', p_company, 'key', p_key),
    jsonb_build_object('enabled', v_after.enabled, 'company_id', p_company, 'key', p_key)
  );
  RETURN jsonb_build_object('ok', true, 'key', p_key, 'enabled', v_after.enabled, 'company_id', p_company);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_set_feature_flag(text, boolean, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_set_feature_flag(text, boolean, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_list_error_logs(
  p_query text DEFAULT NULL,
  p_source text DEFAULT NULL,
  p_limit int DEFAULT 100
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
  lim int := greatest(1, least(coalesce(p_limit, 100), 300));
BEGIN
  PERFORM public._super_admin_require();
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(x)::jsonb)
    FROM (
      SELECT e.id, e.created_at, e.source, e.severity, e.message, e.context,
             e.user_id, e.user_email, e.company_id, c.name AS company_name,
             e.route, e.function_name
        FROM public.platform_error_logs e
        LEFT JOIN public.companies c ON c.id = e.company_id
       WHERE (p_source IS NULL OR p_source = '' OR e.source = p_source)
         AND (
           q = ''
           OR lower(e.message) LIKE '%' || q || '%'
           OR lower(coalesce(e.user_email, '')) LIKE '%' || q || '%'
           OR lower(coalesce(c.name, '')) LIKE '%' || q || '%'
           OR lower(coalesce(e.route, '')) LIKE '%' || q || '%'
           OR lower(coalesce(e.function_name, '')) LIKE '%' || q || '%'
         )
       ORDER BY e.created_at DESC
       LIMIT lim
    ) x
  ), '[]'::jsonb);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_list_error_logs(text, text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_error_logs(text, text, int) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.super_admin_list_audit_log(
  p_query text DEFAULT NULL,
  p_action text DEFAULT NULL,
  p_limit int DEFAULT 100
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $f$
DECLARE
  q text := lower(trim(coalesce(p_query, '')));
  lim int := greatest(1, least(coalesce(p_limit, 100), 300));
BEGIN
  PERFORM public._super_admin_require();
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(x)::jsonb)
    FROM (
      SELECT a.id, a.created_at, a.actor_id, a.actor_email, a.action,
             a.target_type, a.target_id, a.target_label, a.before_json, a.after_json
        FROM public.super_admin_audit_log a
       WHERE (p_action IS NULL OR p_action = '' OR a.action = p_action)
         AND (
           q = ''
           OR lower(a.action) LIKE '%' || q || '%'
           OR lower(a.actor_email) LIKE '%' || q || '%'
           OR lower(coalesce(a.target_label, '')) LIKE '%' || q || '%'
           OR lower(coalesce(a.target_id, '')) LIKE '%' || q || '%'
         )
       ORDER BY a.created_at DESC
       LIMIT lim
    ) x
  ), '[]'::jsonb);
END;
$f$;
REVOKE ALL ON FUNCTION public.super_admin_list_audit_log(text, text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_list_audit_log(text, text, int) TO authenticated, service_role;

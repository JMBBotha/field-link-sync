-- Rollback for 20261223070000_super_admin_console.sql
-- Drops Super-Admin Console tables and RPCs. Does not change is_platform_owner().

DROP FUNCTION IF EXISTS public.super_admin_list_audit_log(text, text, int);
DROP FUNCTION IF EXISTS public.super_admin_list_error_logs(text, text, int);
DROP FUNCTION IF EXISTS public.super_admin_set_feature_flag(text, boolean, uuid);
DROP FUNCTION IF EXISTS public.super_admin_list_feature_flags();
DROP FUNCTION IF EXISTS public.super_admin_set_company_plan(uuid, text, text);
DROP FUNCTION IF EXISTS public.super_admin_set_company_status(uuid, text);
DROP FUNCTION IF EXISTS public.super_admin_inspect_company(uuid);
DROP FUNCTION IF EXISTS public.super_admin_search(text);
DROP FUNCTION IF EXISTS public.super_admin_list_companies();
DROP FUNCTION IF EXISTS public.super_admin_list_users();
DROP FUNCTION IF EXISTS public.is_feature_enabled(text, uuid);
DROP FUNCTION IF EXISTS public.log_client_error(text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.super_admin_log_action(text, text, text, text, jsonb, jsonb);
DROP FUNCTION IF EXISTS public._super_admin_audit(text, text, text, text, jsonb, jsonb, uuid, text);
DROP FUNCTION IF EXISTS public._super_admin_actor_email();
DROP FUNCTION IF EXISTS public._super_admin_redact(text);
DROP FUNCTION IF EXISTS public._super_admin_require();

DROP TRIGGER IF EXISTS super_admin_audit_log_no_update ON public.super_admin_audit_log;
DROP FUNCTION IF EXISTS public._super_admin_audit_append_only();

DROP TABLE IF EXISTS public.feature_flags;
DROP TABLE IF EXISTS public.platform_error_logs;
DROP TABLE IF EXISTS public.super_admin_audit_log;

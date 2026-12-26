-- Rollback for 20261226190000_contractor_applications.sql
DROP FUNCTION IF EXISTS public.super_admin_set_contractor_application_status(uuid, text);
DROP FUNCTION IF EXISTS public.super_admin_list_contractor_applications();
DROP FUNCTION IF EXISTS public.submit_contractor_application(text, text, text, text, text, text, text);
DROP TABLE IF EXISTS public.contractor_applications;

CREATE OR REPLACE FUNCTION public.fl_spatial_ref_sys_read_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $fn$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'spatial_ref_sys is read-only' USING ERRCODE = '42501';
  END IF;
  IF TG_LEVEL = 'STATEMENT' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.fl_spatial_ref_sys_read_only() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS fl_spatial_ref_sys_read_only_row ON public.spatial_ref_sys;
CREATE TRIGGER fl_spatial_ref_sys_read_only_row
  BEFORE INSERT OR UPDATE OR DELETE ON public.spatial_ref_sys
  FOR EACH ROW EXECUTE FUNCTION public.fl_spatial_ref_sys_read_only();

DROP TRIGGER IF EXISTS fl_spatial_ref_sys_read_only_stmt ON public.spatial_ref_sys;
CREATE TRIGGER fl_spatial_ref_sys_read_only_stmt
  BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.spatial_ref_sys
  FOR EACH STATEMENT EXECUTE FUNCTION public.fl_spatial_ref_sys_read_only();
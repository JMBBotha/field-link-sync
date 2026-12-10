DO $do$
DECLARE
  d text;
  anchor text := $s$v_is_super := public.has_role(auth.uid(), 'platform_super_admin');$s$;
  guard text := $s$

  IF v_user_company IS NULL AND NOT COALESCE(v_is_super, false) THEN
    RAISE EXCEPTION 'Record not found';
  END IF;$s$;
BEGIN
  SELECT pg_get_functiondef('public.update_entity(text, uuid, jsonb)'::regprocedure) INTO d;
  IF position('v_user_company IS NULL AND NOT' IN d) = 0 THEN
    IF position(anchor IN d) = 0 THEN
      RAISE EXCEPTION 'update_entity: expected line not found, nothing changed';
    END IF;
    d := replace(d, anchor, anchor || guard);
    EXECUTE d;
  END IF;
END
$do$;

REVOKE EXECUTE ON FUNCTION public.update_entity(text, uuid, jsonb) FROM PUBLIC, anon;
-- Saving Massair CT's settings (e.g. Home -> Customize -> Monthly revenue goal) failed with:
--   42501 This company is not active. UPDATE on company_settings is not allowed
-- from enforce_company_writable(). CT is fl_master_company_id(), so the AFTER
-- trigger zz_fl_settings_after -> fl_settings_after() ran
--   update public.company_settings set updated_at = updated_at
--   where company_id is distinct from NEW.company_id and company_id is not null
-- and that statement also touched archived Massair Ind CC. The writable check
-- rejected Ind and rolled the CT change back.
--
-- Same fix as 20261117123000_profile_propagate_skip_inactive.sql for company_profiles.
-- Replaces only fl_settings_after(). enforce_company_writable() and the triggers are
-- unchanged. Propagation still bumps every other settings row whose company would pass
-- that check; archived / on_hold companies are left out, so the check never sees them.
--
-- Previous function:
--   if NEW.company_id = public.fl_master_company_id() then
--     update public.company_settings set updated_at = updated_at
--       where company_id is distinct from NEW.company_id and company_id is not null;
--   end if;

CREATE OR REPLACE FUNCTION public.fl_settings_after()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.company_id = public.fl_master_company_id() THEN
    UPDATE public.company_settings AS s
       SET updated_at = s.updated_at
     WHERE s.company_id IS DISTINCT FROM NEW.company_id
       AND s.company_id IS NOT NULL
       AND public.is_company_writable(s.company_id);
  END IF;
  RETURN NULL;
END;
$$;

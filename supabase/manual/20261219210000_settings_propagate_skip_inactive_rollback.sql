-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rollback for 20261219210000_settings_propagate_skip_inactive.sql
-- Restores the previous fl_settings_after() (propagates to every other company, including archived).
CREATE OR REPLACE FUNCTION public.fl_settings_after()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
begin
  if NEW.company_id = public.fl_master_company_id() then
    update public.company_settings set updated_at = updated_at where company_id is distinct from NEW.company_id and company_id is not null;
  end if;
  return null;
end $$;

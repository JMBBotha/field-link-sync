-- Open leads next steps. NOT APPLIED by the preview that added this file.
-- Stores a staff follow-up date and a scheduled archive date on a quote or a lead.
-- When the archive date arrives, open_lead_due_archive_sweep archives the row.
-- Nothing is deleted. Nothing is emailed to the client.
-- Rollback: supabase/manual/20261220013000_open_lead_next_steps_rollback.sql

ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS open_lead_followup_at timestamptz;
ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS open_lead_archive_at timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS open_lead_followup_at timestamptz;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS open_lead_archive_at timestamptz;

COMMENT ON COLUMN public.quotes.open_lead_followup_at IS
  'Staff follow-up chosen on Open leads. The quote stays on the list. Due once this time has passed.';
COMMENT ON COLUMN public.quotes.open_lead_archive_at IS
  'When set, open_lead_due_archive_sweep archives the quote at this time. Restore clears it.';
COMMENT ON COLUMN public.leads.open_lead_followup_at IS
  'Staff follow-up chosen on Open leads for a lead that has no quote yet.';
COMMENT ON COLUMN public.leads.open_lead_archive_at IS
  'When set, open_lead_due_archive_sweep archives the lead at this time. Restore clears it.';

CREATE OR REPLACE FUNCTION public.set_open_lead_plan(
  p_kind text,
  p_id uuid,
  p_followup_at timestamptz DEFAULT NULL,
  p_archive_at timestamptz DEFAULT NULL,
  p_clear_followup boolean DEFAULT false,
  p_clear_archive boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid;
  v_admin boolean;
  v_rep boolean;
  v_owner uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF p_kind = 'quote' THEN
    SELECT company_id, sales_engineer_id INTO v_co, v_owner FROM public.quotes WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'lead' THEN
    SELECT company_id, assigned_agent_id INTO v_co, v_owner FROM public.leads WHERE id = p_id FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'Unknown kind';
  END IF;
  IF v_co IS NULL OR v_co IS DISTINCT FROM public.get_user_company_id(v_uid) THEN
    RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002';
  END IF;
  v_admin := public.has_role(v_uid, 'admin') OR EXISTS (
    SELECT 1 FROM public.company_members WHERE user_id = v_uid AND company_id = v_co AND role = 'admin'
  );
  v_rep := public.is_sales_rep(v_uid);
  IF NOT (v_admin OR public.has_role(v_uid, 'dispatcher') OR v_rep) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF (p_archive_at IS NOT NULL OR p_clear_archive) AND p_kind = 'quote' AND NOT v_admin THEN
    RAISE EXCEPTION 'Only an admin can schedule a quote archive' USING ERRCODE = '42501';
  END IF;
  IF (p_archive_at IS NOT NULL OR p_clear_archive) AND p_kind = 'lead' AND NOT public.can_close_lead(p_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  IF p_kind = 'quote' THEN
    UPDATE public.quotes SET
      open_lead_followup_at = CASE WHEN p_clear_followup THEN NULL WHEN p_followup_at IS NOT NULL THEN p_followup_at ELSE open_lead_followup_at END,
      open_lead_archive_at = CASE WHEN p_clear_archive THEN NULL WHEN p_archive_at IS NOT NULL THEN p_archive_at ELSE open_lead_archive_at END,
      updated_at = now()
    WHERE id = p_id;
  ELSE
    UPDATE public.leads SET
      open_lead_followup_at = CASE WHEN p_clear_followup THEN NULL WHEN p_followup_at IS NOT NULL THEN p_followup_at ELSE open_lead_followup_at END,
      open_lead_archive_at = CASE WHEN p_clear_archive THEN NULL WHEN p_archive_at IS NOT NULL THEN p_archive_at ELSE open_lead_archive_at END
    WHERE id = p_id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'kind', p_kind, 'id', p_id);
END $$;
REVOKE ALL ON FUNCTION public.set_open_lead_plan(text, uuid, timestamptz, timestamptz, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_open_lead_plan(text, uuid, timestamptz, timestamptz, boolean, boolean) TO authenticated;

-- Archive due rows for the caller's company. Same columns as quote_archive / lead_archive.
-- Skips invoiced quotes and quotes with a live job. Nothing is deleted.
CREATE OR REPLACE FUNCTION public.open_lead_due_archive_sweep()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid;
  n int := 0;
  r record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  v_co := public.get_user_company_id(v_uid);
  IF v_co IS NULL THEN RETURN 0; END IF;

  FOR r IN
    SELECT q.id, q.company_id
    FROM public.quotes q
    WHERE q.company_id = v_co
      AND q.archived_at IS NULL
      AND q.open_lead_archive_at IS NOT NULL
      AND q.open_lead_archive_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM public.invoices i
        WHERE i.archived_at IS NULL
          AND lower(coalesce(i.status, '')) NOT IN ('void', 'cancelled', 'canceled')
          AND (i.quote_id = q.id OR (q.lead_id IS NOT NULL AND i.lead_id = q.lead_id))
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.quote_id = q.id AND lower(coalesce(j.status, '')) NOT IN ('cancelled', 'canceled')
      )
  LOOP
    UPDATE public.quotes
       SET archived_at = now(), archived_by = v_uid,
           archive_reason = 'Scheduled archive',
           open_lead_archive_at = NULL
     WHERE id = r.id AND archived_at IS NULL;
    INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
    VALUES ('quotes', r.id, 'update', jsonb_build_object('archived_at', null),
            jsonb_build_object('event', 'archive', 'reason', 'Scheduled archive'),
            v_uid, r.company_id);
    n := n + 1;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'archived_at'
  ) THEN
    FOR r IN
      SELECT l.id, l.company_id
      FROM public.leads l
      WHERE l.company_id = v_co
        AND l.archived_at IS NULL
        AND l.deleted_at IS NULL
        AND l.open_lead_archive_at IS NOT NULL
        AND l.open_lead_archive_at <= now()
        AND NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.lead_id = l.id AND q.archived_at IS NULL)
    LOOP
      UPDATE public.leads
         SET archived_at = now(), archived_by = v_uid,
             archive_reason = 'Scheduled archive',
             open_lead_archive_at = NULL
       WHERE id = r.id AND archived_at IS NULL;
      INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
      VALUES ('leads', r.id, 'update', jsonb_build_object('archived_at', null),
              jsonb_build_object('event', 'archive', 'reason', 'Scheduled archive'),
              v_uid, r.company_id);
      n := n + 1;
    END LOOP;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.open_lead_due_archive_sweep() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_lead_due_archive_sweep() TO authenticated;

-- Restore must clear the schedule, otherwise the next sweep archives it again.
DO $patch$
DECLARE d text;
BEGIN
  IF to_regprocedure('public.quote_unarchive(uuid)') IS NOT NULL THEN
    d := pg_get_functiondef('public.quote_unarchive(uuid)'::regprocedure);
    IF position('open_lead_archive_at' in d) = 0 AND position('archived_at = NULL' in d) > 0 THEN
      EXECUTE replace(d, 'archived_at = NULL', 'archived_at = NULL, open_lead_archive_at = NULL, open_lead_followup_at = NULL');
    END IF;
  END IF;
  IF to_regprocedure('public.lead_unarchive(uuid)') IS NOT NULL THEN
    d := pg_get_functiondef('public.lead_unarchive(uuid)'::regprocedure);
    IF position('open_lead_archive_at' in d) = 0 AND position('archived_at = NULL' in d) > 0 THEN
      EXECUTE replace(d, 'archived_at = NULL', 'archived_at = NULL, open_lead_archive_at = NULL, open_lead_followup_at = NULL');
    END IF;
  END IF;
END $patch$;

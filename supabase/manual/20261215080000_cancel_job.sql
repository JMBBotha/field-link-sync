-- Cancel job (Johan, 15 Dec 2026 07:56): "There needs to be an option" to get rid of jobs that shouldn't be in Jobs.
-- Two functions, no table changes:
--   cancel_job(p_job, p_reason, p_note): sets the job to 'cancelled' (soft, reversible), keeps its date so the
--     Cancelled filter can show it, and logs reason / note / who / when / previous status in job_activity_log.
--     Blocked when the job's invoice is paid or part-paid, or has a recorded payment.
--   reopen_cancelled_job(p_job): puts a cancelled job back to the status it had before it was cancelled
--     (scheduled by default) and restores its lead's previous status.
-- Who: company admin (or linked admin), office staff, or a sales rep who owns the job. Same split as Cancel visit.
-- Rollback: supabase/manual/20261215080000_cancel_job_rollback.sql

CREATE OR REPLACE FUNCTION public.cancel_job(p_job uuid, p_reason text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  j public.jobs%ROWTYPE;
  v_label text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_admin boolean; v_office boolean; v_own boolean;
  v_inv record;
  l record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  v_label := CASE lower(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'))
    WHEN 'admin_call' THEN 'Admin call only'
    WHEN 'admin call only' THEN 'Admin call only'
    WHEN 'serviced_elsewhere' THEN 'Serviced by someone else'
    WHEN 'serviced by someone else' THEN 'Serviced by someone else'
    WHEN 'client_cancelled' THEN 'Client cancelled'
    WHEN 'client cancelled' THEN 'Client cancelled'
    WHEN 'duplicate' THEN 'Duplicate'
    WHEN 'other' THEN 'Other'
    ELSE NULL END;
  IF v_label IS NULL THEN
    RAISE EXCEPTION 'Pick a reason: admin call only, serviced by someone else, client cancelled, duplicate or other';
  END IF;
  IF v_label = 'Other' AND v_note IS NULL THEN RAISE EXCEPTION 'Please type a short reason'; END IF;

  SELECT * INTO j FROM public.jobs WHERE id = p_job FOR UPDATE;
  IF NOT FOUND OR j.company_id IS DISTINCT FROM public.caller_company_id() THEN
    RAISE EXCEPTION 'Job not found' USING ERRCODE = '42501'; END IF;

  v_admin := coalesce(public.fl_job_admin_ok(v_uid, j.company_id), false);
  v_office := coalesce(public.is_office_staff(v_uid), false) AND NOT coalesce(public.is_sales_rep(v_uid), false);
  v_own := coalesce(public.is_sales_rep(v_uid), false) AND coalesce(public.rep_owns_job(v_uid, p_job), false);
  IF NOT (v_admin OR v_office OR v_own) THEN
    RAISE EXCEPTION 'You can''t cancel this job' USING ERRCODE = '42501'; END IF;

  IF j.status IN ('cancelled', 'canceled') THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'job_status', 'cancelled');
  END IF;
  IF j.status = 'completed' THEN RAISE EXCEPTION 'A completed job stays on the record'; END IF;

  IF j.invoice_id IS NOT NULL THEN
    SELECT i.status, i.invoice_number,
           EXISTS (SELECT 1 FROM public.payments p WHERE p.invoice_id = i.id AND coalesce(lower(p.status), 'paid') NOT IN ('failed', 'cancelled', 'canceled')) AS has_payment
      INTO v_inv FROM public.invoices i WHERE i.id = j.invoice_id;
    IF FOUND AND (lower(coalesce(v_inv.status, '')) IN ('paid', 'partially_paid') OR v_inv.has_payment) THEN
      RAISE EXCEPTION 'This job has a paid invoice%, so it can''t be cancelled',
        CASE WHEN v_inv.invoice_number IS NULL THEN '' ELSE ' (' || v_inv.invoice_number || ')' END;
    END IF;
  END IF;

  IF j.lead_id IS NOT NULL THEN
    SELECT status, lead_status::text AS lead_status INTO l FROM public.leads WHERE id = j.lead_id;
  END IF;

  PERFORM set_config('app.backfill', '1', true);
  PERFORM set_config('app.job_admin_action', '1', true);

  UPDATE public.jobs SET status = 'cancelled', updated_at = now() WHERE id = p_job;

  INSERT INTO public.job_activity_log(job_id, user_id, action, details)
  VALUES (p_job, v_uid, 'job_cancelled', jsonb_build_object(
    'reason', v_label, 'note', v_note, 'old_status', j.status,
    'old_lead_status', l.status, 'old_lead_lead_status', l.lead_status,
    'scheduled_for', j.scheduled_for, 'cancelled_at', now()));

  INSERT INTO public.audit_log(table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('jobs', p_job, 'update', jsonb_build_object('status', j.status),
    jsonb_build_object('event', 'cancel_job', 'status', 'cancelled', 'reason', v_label, 'note', v_note), v_uid, j.company_id);

  PERFORM set_config('app.backfill', '', true);
  PERFORM set_config('app.job_admin_action', '', true);
  RETURN jsonb_build_object('ok', true, 'reason', v_label, 'job_status', 'cancelled', 'old_status', j.status);
END $fn$;

CREATE OR REPLACE FUNCTION public.reopen_cancelled_job(p_job uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  j public.jobs%ROWTYPE;
  v_admin boolean; v_office boolean; v_own boolean;
  v_prev text;
  v_lead_prev text;
  d jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = p_job FOR UPDATE;
  IF NOT FOUND OR j.company_id IS DISTINCT FROM public.caller_company_id() THEN
    RAISE EXCEPTION 'Job not found' USING ERRCODE = '42501'; END IF;

  v_admin := coalesce(public.fl_job_admin_ok(v_uid, j.company_id), false);
  v_office := coalesce(public.is_office_staff(v_uid), false) AND NOT coalesce(public.is_sales_rep(v_uid), false);
  v_own := coalesce(public.is_sales_rep(v_uid), false) AND coalesce(public.rep_owns_job(v_uid, p_job), false);
  IF NOT (v_admin OR v_office OR v_own) THEN
    RAISE EXCEPTION 'You can''t reopen this job' USING ERRCODE = '42501'; END IF;

  IF j.status NOT IN ('cancelled', 'canceled') THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'job_status', j.status);
  END IF;

  SELECT a.details INTO d FROM public.job_activity_log a
   WHERE a.job_id = p_job AND a.action IN ('job_cancelled', 'visit_cancelled')
   ORDER BY a.created_at DESC LIMIT 1;
  v_prev := coalesce(d->>'old_status', 'scheduled');
  IF v_prev NOT IN ('scheduled', 'dispatched', 'in_progress') THEN v_prev := 'scheduled'; END IF;
  v_lead_prev := d->>'old_lead_status';

  PERFORM set_config('app.backfill', '1', true);
  PERFORM set_config('app.job_admin_action', '1', true);

  UPDATE public.jobs SET status = v_prev, updated_at = now() WHERE id = p_job;
  -- mirror_job_to_lead set the lead to cancelled; put its earlier status back.
  IF j.lead_id IS NOT NULL THEN
    UPDATE public.leads SET status = CASE WHEN v_lead_prev IS NOT NULL AND v_lead_prev <> 'cancelled' THEN v_lead_prev
                                          WHEN status = 'cancelled' THEN 'accepted' ELSE status END
     WHERE id = j.lead_id AND status = 'cancelled';
  END IF;

  INSERT INTO public.job_activity_log(job_id, user_id, action, details)
  VALUES (p_job, v_uid, 'job_reopened', jsonb_build_object('new_status', v_prev, 'reopened_at', now()));
  INSERT INTO public.audit_log(table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('jobs', p_job, 'update', jsonb_build_object('status', j.status),
    jsonb_build_object('event', 'reopen_cancelled_job', 'status', v_prev), v_uid, j.company_id);

  PERFORM set_config('app.backfill', '', true);
  PERFORM set_config('app.job_admin_action', '', true);
  RETURN jsonb_build_object('ok', true, 'job_status', v_prev);
END $fn$;

REVOKE ALL ON FUNCTION public.cancel_job(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reopen_cancelled_job(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_job(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reopen_cancelled_job(uuid) TO authenticated, service_role;

-- Cancel job follow-up (Johan, 15 Dec 2026): cancelling a job, or a request from the Jobs page, also closes its
-- linked open request in Requests; reopening restores it. Builds on 20261215080000_cancel_job.sql.
-- Rollback: supabase/manual/20261215090000_cancel_closes_request_rollback.sql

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


  -- Close the linked open request(s) too (Johan 15 Dec 2026: gone everywhere). Remembered so reopen can restore them.
  WITH c AS (
    UPDATE public.requests r SET status = 'closed', updated_at = now()
     WHERE r.status = 'open' AND r.company_id = j.company_id
       AND (r.job_id = p_job OR (j.lead_id IS NOT NULL AND r.lead_id = j.lead_id))
    RETURNING r.id
  )
  INSERT INTO public.request_events(request_id, company_id, actor_id, event, old_value, new_value, note)
  SELECT c.id, j.company_id, v_uid, 'closed', 'open', 'closed',
         'Closed with cancelled job: ' || v_label || coalesce(' - ' || v_note, '')
    FROM c;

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


  -- Reopen the request(s) that were closed together with this job.
  WITH o AS (
    UPDATE public.requests r SET status = 'open', updated_at = now()
     WHERE r.status = 'closed' AND r.company_id = j.company_id
       AND (r.job_id = p_job OR (j.lead_id IS NOT NULL AND r.lead_id = j.lead_id))
       AND (SELECT e.event FROM public.request_events e WHERE e.request_id = r.id AND e.event IN ('closed', 'reopened_with_job', 'done')
             ORDER BY e.created_at DESC LIMIT 1) = 'closed'
       AND (SELECT e.note FROM public.request_events e WHERE e.request_id = r.id AND e.event = 'closed'
             ORDER BY e.created_at DESC LIMIT 1) LIKE 'Closed with cancelled job%'
    RETURNING r.id
  )
  INSERT INTO public.request_events(request_id, company_id, actor_id, event, old_value, new_value, note)
  SELECT o.id, j.company_id, v_uid, 'reopened_with_job', 'closed', 'open', 'Reopened with job' FROM o;

  INSERT INTO public.job_activity_log(job_id, user_id, action, details)
  VALUES (p_job, v_uid, 'job_reopened', jsonb_build_object('new_status', v_prev, 'reopened_at', now()));
  INSERT INTO public.audit_log(table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('jobs', p_job, 'update', jsonb_build_object('status', j.status),
    jsonb_build_object('event', 'reopen_cancelled_job', 'status', v_prev), v_uid, j.company_id);

  PERFORM set_config('app.backfill', '', true);
  PERFORM set_config('app.job_admin_action', '', true);
  RETURN jsonb_build_object('ok', true, 'job_status', v_prev);
END $fn$;


-- A request cancelled from the Jobs page (a lead that never became a job, e.g. Natasha) is cancelled by setting
-- leads.status = 'cancelled'. Close its open request then, and restore it if the lead is reopened.
CREATE OR REPLACE FUNCTION public.sync_request_on_lead_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    -- Jobs on this lead close their own requests through cancel_job.
    IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.lead_id = NEW.id) THEN
      WITH c AS (
        UPDATE public.requests r SET status = 'closed', updated_at = now()
         WHERE r.lead_id = NEW.id AND r.status = 'open'
        RETURNING r.id, r.company_id
      )
      INSERT INTO public.request_events(request_id, company_id, actor_id, event, old_value, new_value, note)
      SELECT c.id, c.company_id, auth.uid(), 'closed', 'open', 'closed',
             'Closed with cancelled request' || coalesce(': ' || nullif(btrim(NEW.cancellation_reason), ''), '')
        FROM c;
    END IF;
  ELSIF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    WITH o AS (
      UPDATE public.requests r SET status = 'open', updated_at = now()
       WHERE r.lead_id = NEW.id AND r.status = 'closed'
         AND (SELECT e.event FROM public.request_events e WHERE e.request_id = r.id AND e.event IN ('closed', 'reopened_with_job', 'done')
               ORDER BY e.created_at DESC LIMIT 1) = 'closed'
         AND (SELECT e.note FROM public.request_events e WHERE e.request_id = r.id AND e.event = 'closed'
               ORDER BY e.created_at DESC LIMIT 1) LIKE 'Closed with cancelled request%'
      RETURNING r.id, r.company_id
    )
    INSERT INTO public.request_events(request_id, company_id, actor_id, event, old_value, new_value, note)
    SELECT o.id, o.company_id, auth.uid(), 'reopened_with_job', 'closed', 'open', 'Reopened with request' FROM o;
  END IF;
  RETURN NEW;
END $fn$;

DROP TRIGGER IF EXISTS trg_sync_request_on_lead_cancel ON public.leads;
CREATE TRIGGER trg_sync_request_on_lead_cancel
AFTER UPDATE OF status ON public.leads
FOR EACH ROW EXECUTE FUNCTION public.sync_request_on_lead_cancel();

REVOKE ALL ON FUNCTION public.cancel_job(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reopen_cancelled_job(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sync_request_on_lead_cancel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_job(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reopen_cancelled_job(uuid) TO authenticated, service_role;

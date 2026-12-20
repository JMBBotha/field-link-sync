-- Open leads follow-up to-do. NOT APPLIED by the preview that added this file.
-- On the morning a chosen follow-up is due, this writes one bell for the staff member.
-- It does not email the client. The app sends only after Send is pressed.
-- Rollback: supabase/manual/20261220020000_open_lead_followup_todo_rollback.sql

ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS open_lead_followup_notified_on date;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS open_lead_followup_notified_on date;

CREATE OR REPLACE FUNCTION public.open_lead_followup_notify()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_co uuid;
  v_today date := (now() AT TIME ZONE 'Africa/Johannesburg')::date;
  n int := 0;
  r record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  v_co := public.get_user_company_id(v_uid);
  IF v_co IS NULL THEN RETURN 0; END IF;

  FOR r IN
    SELECT q.id, q.customer_name, q.quote_number, q.sent_at
    FROM public.quotes q
    WHERE q.company_id = v_co
      AND q.archived_at IS NULL
      AND q.open_lead_followup_at IS NOT NULL
      AND (q.open_lead_followup_at AT TIME ZONE 'Africa/Johannesburg')::date <= v_today
      AND q.open_lead_followup_notified_on IS DISTINCT FROM v_today
  LOOP
    INSERT INTO public.notifications (user_id, type, title, body, related_id, metadata)
    VALUES (
      v_uid,
      'sales_nudge',
      'Quote follow-up due',
      coalesce(r.customer_name, 'Client') || ' · ' || coalesce(r.quote_number, 'Quote') || ' · follow-up due today',
      r.id,
      jsonb_build_object('entity', 'quote', 'stage', 'followup', 'rule', 'open_lead_followup')
    );
    UPDATE public.quotes SET open_lead_followup_notified_on = v_today WHERE id = r.id;
    n := n + 1;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'archived_at'
  ) THEN
  FOR r IN
    SELECT l.id, l.customer_name
    FROM public.leads l
    WHERE l.company_id = v_co
      AND l.archived_at IS NULL
      AND l.deleted_at IS NULL
      AND l.open_lead_followup_at IS NOT NULL
      AND (l.open_lead_followup_at AT TIME ZONE 'Africa/Johannesburg')::date <= v_today
      AND l.open_lead_followup_notified_on IS DISTINCT FROM v_today
      AND NOT EXISTS (SELECT 1 FROM public.quotes q WHERE q.lead_id = l.id AND q.archived_at IS NULL)
  LOOP
    INSERT INTO public.notifications (user_id, type, title, body, related_id, metadata)
    VALUES (
      v_uid,
      'sales_nudge',
      'Lead follow-up due',
      coalesce(r.customer_name, 'Lead') || ' · follow-up due today',
      r.id,
      jsonb_build_object('entity', 'lead', 'stage', 'followup', 'rule', 'open_lead_followup')
    );
    UPDATE public.leads SET open_lead_followup_notified_on = v_today WHERE id = r.id;
    n := n + 1;
  END LOOP;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.open_lead_followup_notify() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_lead_followup_notify() TO authenticated;

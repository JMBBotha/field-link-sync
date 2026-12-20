-- Quote archive audit action. NOT APPLIED by the preview that added this file.
-- Run it when Archive quote should start working again.
--
-- Live audit_log_action_check only allows insert, update, and delete.
-- Production quote_archive / quote_unarchive currently write action 'archive'
-- and 'unarchive' (the 0027 bodies). That insert is rejected, the quote stays
-- on Open leads, and the toast shows:
--   new row for relation "audit_log" violates check constraint "audit_log_action_check"
--
-- 0028 already fixed this by writing action 'update' with new_data.event =
-- 'archive' | 'unarchive'. That file is not in drizzle/migrations/meta/_journal.json,
-- so drizzle never applied it. One quote (Q-2026-0037) archived on 16 Nov 2026
-- with the 0028 audit shape, then the live functions were back on the 0027 bodies.
--
-- This file restores the 0028 audit writes. It also sets auto_archived = false
-- on a manual archive / unarchive, matching archive_gaps. The check constraint
-- is left as insert / update / delete. Nothing is deleted. Invoices and payments
-- stay. Rollback: supabase/manual/20261220210000_quote_archive_audit_action_rollback.sql

ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS auto_archived boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.quote_archive(p_quote uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes; v_read int;
BEGIN
  IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'Give a reason for archiving this quote'; END IF;
  q := public._quote_admin_row(p_quote);
  IF q.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Quote % is already archived', coalesce(q.quote_number, ''); END IF;
  INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('quotes', q.id, 'update', public._quote_snapshot(q.id), jsonb_build_object('event', 'archive', 'reason', btrim(p_reason)), auth.uid(), q.company_id);
  UPDATE public.quotes SET archived_at = now(), archived_by = auth.uid(), archive_reason = btrim(p_reason), auto_archived = false WHERE id = q.id;
  -- Off the bell: unread alerts about this quote are marked read (kept, not deleted).
  UPDATE public.notifications n SET read = true
   WHERE NOT coalesce(n.read, false) AND (n.related_id = q.id OR n.metadata->>'quote_id' = q.id::text);
  GET DIAGNOSTICS v_read = ROW_COUNT;
  RETURN jsonb_build_object('archived', true, 'quote_id', q.id, 'quote_number', q.quote_number, 'notifications_marked_read', v_read);
END $function$;

CREATE OR REPLACE FUNCTION public.quote_unarchive(p_quote uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes;
BEGIN
  q := public._quote_admin_row(p_quote);
  IF q.archived_at IS NULL THEN RAISE EXCEPTION 'Quote % is not archived', coalesce(q.quote_number, ''); END IF;
  UPDATE public.quotes SET archived_at = NULL, archived_by = NULL, archive_reason = NULL, auto_archived = false WHERE id = q.id;
  INSERT INTO public.audit_log (table_name, record_id, action, old_data, new_data, user_id, company_id)
  VALUES ('quotes', q.id, 'update', jsonb_build_object('archived_at', q.archived_at, 'archived_by', q.archived_by, 'archive_reason', q.archive_reason),
          jsonb_build_object('event', 'unarchive'), auth.uid(), q.company_id);
  RETURN jsonb_build_object('archived', false, 'quote_id', q.id, 'quote_number', q.quote_number);
END $function$;

REVOKE ALL ON FUNCTION public.quote_archive(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.quote_unarchive(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quote_archive(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quote_unarchive(uuid) TO authenticated;

-- Applied 15 Dec 2026 (follow-up): close Adele's and Natasha's entries in Requests, and clear their two leftover open bell items.
-- Requests: status 'closed' (same as the lead-closed sync does), with a request_events note matching the cancel reason.
-- Bell: the unresolved "Late: tech not checked in" (Adele job) and "No agents available for lead" (Natasha) notifications.
-- Before: both requests status 'open', done_at null. Both notifications resolved_at null.
-- Undo: supabase/manual/20261215090000_close_adele_natasha_requests_rollback.sql
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
UPDATE public.requests SET status='closed', updated_at=now() WHERE id='93429f45-2620-4942-b8c0-be4e640c94f4' AND status='open';
INSERT INTO public.request_events(request_id, company_id, actor_id, event, old_value, new_value, note)
SELECT id, company_id, NULL, 'closed', 'open', 'closed', 'Closed with cancelled job: Admin call only - Admin call only, no work needed'
  FROM public.requests WHERE id='93429f45-2620-4942-b8c0-be4e640c94f4';
UPDATE public.requests SET status='closed', updated_at=now() WHERE id='08c0ac2d-06a5-4c1b-a154-e6513293cb85' AND status='open';
INSERT INTO public.request_events(request_id, company_id, actor_id, event, old_value, new_value, note)
SELECT id, company_id, NULL, 'closed', 'open', 'closed', 'Closed with cancelled request: Unit already serviced by another company'
  FROM public.requests WHERE id='08c0ac2d-06a5-4c1b-a154-e6513293cb85';
UPDATE public.notifications SET resolved_at=now(), resolution='auto', resolution_note='Closed: job cancelled (Admin call only)', read=true
 WHERE id='c9de7afd-0e30-49e4-9df3-3d37edf8111a' AND resolved_at IS NULL;
UPDATE public.notifications SET resolved_at=now(), resolution='auto', resolution_note='Closed: request cancelled (serviced by another company)', read=true
 WHERE id='bbd38286-9d8d-4df5-b536-b4c504a92879' AND resolved_at IS NULL;
COMMIT;

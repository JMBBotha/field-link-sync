-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Undo 20261215090000_close_adele_natasha_requests_applied.sql
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
UPDATE public.requests SET status='open', updated_at=now() WHERE id IN ('93429f45-2620-4942-b8c0-be4e640c94f4','08c0ac2d-06a5-4c1b-a154-e6513293cb85') AND status='closed';
DELETE FROM public.request_events WHERE request_id IN ('93429f45-2620-4942-b8c0-be4e640c94f4','08c0ac2d-06a5-4c1b-a154-e6513293cb85') AND event='closed' AND note LIKE 'Closed with cancelled%';
UPDATE public.notifications SET resolved_at=NULL, resolution=NULL, resolution_note=NULL, read=false WHERE id='c9de7afd-0e30-49e4-9df3-3d37edf8111a';
UPDATE public.notifications SET resolved_at=NULL, resolution=NULL, resolution_note=NULL, read=true WHERE id='bbd38286-9d8d-4df5-b536-b4c504a92879';
COMMIT;

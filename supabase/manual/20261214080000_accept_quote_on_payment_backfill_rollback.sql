-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Undo the one-off backfill (20261214080000_accept_quote_on_payment_backfill_applied.sql).
-- Run with: SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
-- Before: all three quotes had no accepted_at/accepted_by/lock. Q-0069 was 'viewed'; Q-0074 and Q-0075 were 'sent'.
-- Notifications raised by the accept (Peyper's quote_status_change + hand-over bell) can be left or dismissed by hand.

select set_config('app.quote_lock_bypass', 'on', true);
update public.quotes set status = 'viewed', accepted_at = null, accepted_by = null, locked_at = null, locked_by = null, locked_reason = null
 where id = '990847b6-5a7b-4454-ad39-39f1400c90fe' and status = 'accepted';
update public.quotes set status = 'sent', accepted_at = null, accepted_by = null, locked_at = null, locked_by = null, locked_reason = null
 where id in ('a69303f7-7380-4bd2-bd66-ad76e6a88c7d', 'bf8a48f6-324c-455c-9d2b-3f84de62f51a') and status = 'accepted';
delete from public.quote_lock_events where quote_id in ('990847b6-5a7b-4454-ad39-39f1400c90fe', 'a69303f7-7380-4bd2-bd66-ad76e6a88c7d', 'bf8a48f6-324c-455c-9d2b-3f84de62f51a') and reason = 'accepted' and created_at > '2026-12-14 06:00:00+02';
select set_config('app.quote_lock_bypass', '', true);

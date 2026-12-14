-- One-off backfill (Johan, 14 Dec 2026): accept quotes that are still draft/sent/viewed but whose linked invoice is already paid.
-- Found by: quotes in draft/sent/viewed, not archived, not a variation, with a live linked invoice that is paid/partially_paid or has a paid payment.
--   Q-2026-0069 Noel Otto Family Trust, R132,472.50, invoice 0010028 paid in full (26 Nov)  -> was viewed
--   Q-2026-0074 Walter Warner,           R49,434.52,  invoice 0010032 paid R28,427.82 (10-11 Dec) -> was sent
-- Plus, on Johan's word that the client paid the deposit:
--   Q-2026-0075 Johan Peyper (johann@peyper.co.za), R73,104.47, invoice 0010035 (no payment recorded yet) -> was sent
-- The two old paid ones are accepted with the date of their first payment and without the "hand to technician" bell.
-- Peyper's is accepted now and does send the normal hand-over bell. Existing invoices are reused, none are created.
-- Rollback: supabase/manual/20261214080000_accept_quote_on_payment_backfill_rollback.sql

select set_config('app.isa_alerted_quotes', ',990847b6-5a7b-4454-ad39-39f1400c90fe,a69303f7-7380-4bd2-bd66-ad76e6a88c7d,', true);

select set_config('app.public_quote_accept', '990847b6-5a7b-4454-ad39-39f1400c90fe', true);
update public.quotes set status = 'accepted', accepted_at = '2026-11-26 00:00:00+02', accepted_by = 'Payment received'
 where id = '990847b6-5a7b-4454-ad39-39f1400c90fe' and status in ('draft', 'sent', 'viewed') and archived_at is null;

select set_config('app.public_quote_accept', 'a69303f7-7380-4bd2-bd66-ad76e6a88c7d', true);
update public.quotes set status = 'accepted', accepted_at = '2026-12-10 00:00:00+02', accepted_by = 'Payment received'
 where id = 'a69303f7-7380-4bd2-bd66-ad76e6a88c7d' and status in ('draft', 'sent', 'viewed') and archived_at is null;

select set_config('app.public_quote_accept', 'bf8a48f6-324c-455c-9d2b-3f84de62f51a', true);
update public.quotes set status = 'accepted', accepted_at = now(), accepted_by = 'Payment received'
 where id = 'bf8a48f6-324c-455c-9d2b-3f84de62f51a' and status in ('draft', 'sent', 'viewed') and archived_at is null;

select set_config('app.public_quote_accept', '', true);

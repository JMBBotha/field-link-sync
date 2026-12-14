-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rollback for 20261214080000_accept_quote_on_payment_applied.sql (accept quote when its invoice is paid, 14 Dec 2026)
-- Run with: SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
-- Afterwards terminate leftover idle-in-transaction postgres sessions.
-- To also undo the one-off backfill, see ROLLBACK.md in /workspace/quote-accept-on-payment-2026-12-14/ (and the _backfill_rollback.sql file here).

drop trigger if exists trg_accept_quote_on_invoice_payment on public.invoices;
drop function if exists public.accept_quote_on_invoice_payment();

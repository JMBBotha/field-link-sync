-- Rollback for 20261220213000_bank_split_sent_invoice_payment.sql
-- Does not delete payment rows. Unschedule only if the job was later applied.

SELECT cron.unschedule('bank-allocate-tick') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bank-allocate-tick');
DROP FUNCTION IF EXISTS public.bank_allocate_tick(uuid);
DROP FUNCTION IF EXISTS public.confirm_bank_line(uuid, text, uuid, text, boolean, text, numeric);

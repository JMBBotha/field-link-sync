-- Rollback for 20261220213000_bank_split_sent_invoice_payment.sql
-- Does not delete payment rows. Unschedule only if the job was later applied.

SELECT cron.unschedule('bank-allocate-tick') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bank-allocate-tick');
DROP TRIGGER IF EXISTS invoices_allocate_waiting_on_sent ON public.invoices;
DROP FUNCTION IF EXISTS public.invoices_allocate_waiting_on_sent();
DROP FUNCTION IF EXISTS public.allocate_waiting_bank_payments(uuid);
DROP FUNCTION IF EXISTS public.queue_waiting_bank_payment(uuid, numeric, date, text, uuid);
DROP FUNCTION IF EXISTS public.unallocated_bank_movements(uuid);
DROP FUNCTION IF EXISTS public.bank_allocate_tick(uuid);
DROP FUNCTION IF EXISTS public.confirm_bank_line(uuid, text, uuid, text, boolean, text, numeric);
DROP TABLE IF EXISTS public.bank_waiting_payments;

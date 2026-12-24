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

DROP FUNCTION IF EXISTS public.book_cape_estates_dec2_ct_slices();
DROP FUNCTION IF EXISTS public.record_fnb_alert_movement(uuid, text, date, numeric, text, text, text);
DROP FUNCTION IF EXISTS public.mark_draft_invoice_sent_no_email(uuid);
DROP TABLE IF EXISTS public.fnb_alert_movements;
-- record_invoice_payment is left in place; restore the previous body from 20261111210000 if this rollback is applied.

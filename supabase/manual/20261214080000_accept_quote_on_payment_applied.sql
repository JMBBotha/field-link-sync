-- Accept the quote when its invoice gets paid (Johan, 14 Dec 2026)
-- Rule: when an invoice linked to a quote is paid or part-paid (deposit or full), the quote is set to
-- accepted (accepted_at = now) if it is still draft, sent or viewed. Declined, expired/option_not_chosen,
-- archived, variation and already-accepted quotes are never touched.
-- Payments reach the invoice through recalc_invoice_status (payments -> invoices.status), so one trigger
-- on invoices covers recorded payments and a direct mark-as-paid. Accepting runs the normal quote
-- triggers (notification auto-close, hand-over bell, lock, lead stage). create_deposit_invoice_for_quote
-- already returns the existing live invoice, so no second invoice is made.
-- Supersedes PR #276 (accept on invoice creation), which would accept before any money arrived.
-- Rollback: supabase/manual/20261214080000_accept_quote_on_payment_rollback.sql

create or replace function public.accept_quote_on_invoice_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare v_prev text;
begin
  if new.quote_id is null or new.status is null or new.status not in ('paid', 'partially_paid') then
    return null;
  end if;
  begin
    -- Same switch the public accept link uses, so the quote's own triggers allow this update.
    v_prev := current_setting('app.public_quote_accept', true);
    perform set_config('app.public_quote_accept', new.quote_id::text, true);
    update public.quotes
       set status = 'accepted',
           accepted_at = now(),
           accepted_by = coalesce(nullif(btrim(accepted_by), ''), 'Payment received')
     where id = new.quote_id
       and status in ('draft', 'sent', 'viewed')
       and archived_at is null
       and not coalesce(is_variation, false);
    perform set_config('app.public_quote_accept', coalesce(v_prev, ''), true);
  exception when others then
    raise warning 'accept quote on payment skipped: %', sqlerrm;  -- never block recording a payment
  end;
  return null;
end
$fn$;

revoke all on function public.accept_quote_on_invoice_payment() from public, anon, authenticated;

drop trigger if exists trg_accept_quote_on_invoice_payment on public.invoices;
create trigger trg_accept_quote_on_invoice_payment
  after insert or update of status, quote_id on public.invoices
  for each row
  when (new.quote_id is not null and new.status in ('paid', 'partially_paid'))
  execute function public.accept_quote_on_invoice_payment();

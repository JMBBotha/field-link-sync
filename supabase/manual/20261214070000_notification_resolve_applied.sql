-- Lead notification cleanup (Johan, 14 Dec 2026)
-- 1. Bell items can be marked Handled / Dismissed with an optional note, and reopened.
--    Nothing is deleted: a marked item leaves the open list and shows under "Handled".
-- 2. Auto-close: a lead / quote / unit-card bell closes itself (with a note saying why)
--    once the client has moved on (quote accepted, invoice made or paid, job booked or done,
--    lead closed). Runs from triggers on quotes, invoices, jobs, leads and product_media,
--    on insert of a new bell, and once over all open bells (backfill at the end).
-- Rollback: supabase/manual/20261214070000_notification_resolve_rollback.sql

alter table public.notifications
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid,
  add column if not exists resolution text,
  add column if not exists resolution_note text;

alter table public.notifications drop constraint if exists notifications_resolution_check;
alter table public.notifications add constraint notifications_resolution_check
  check (resolution is null or resolution in ('handled', 'dismissed', 'auto'));

create index if not exists idx_notifications_user_open
  on public.notifications (user_id, created_at desc) where resolved_at is null;
create index if not exists idx_notifications_user_resolved
  on public.notifications (user_id, resolved_at desc) where resolved_at is not null;
create index if not exists idx_notifications_related_open
  on public.notifications (related_id) where resolved_at is null;

-- RLS: same rules, auth.uid() evaluated once per query.
drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications" on public.notifications
  for select using (user_id = (select auth.uid()));
drop policy if exists "Users can update their own notifications" on public.notifications;
create policy "Users can update their own notifications" on public.notifications
  for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Users can delete their own notifications" on public.notifications;
create policy "Users can delete their own notifications" on public.notifications
  for delete using (user_id = (select auth.uid()));

-- Why a bell is no longer needed (null = still open). Real links first; the client-level
-- fallback is conservative (time windows, exact email only when the lead has no client).
create or replace function public.notification_moved_on_reason(
  _type text, _related_id uuid, _title text, _metadata jsonb, _created_at timestamptz
) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(coalesce(_type, ''));
  ent text := lower(coalesce(_metadata->>'entity', ''));
  v_lead uuid; v_quote uuid; v_inv uuid; v_cust uuid;
  v_info boolean := false;
  v_accept_news boolean := false;
  q record; l record; i record;
begin
  if t = 'unit_content_draft' then
    if exists (select 1 from product_media pm where pm.id = _related_id and pm.status = 'approved') then
      return 'unit card approved';
    end if;
    return null;
  end if;

  if t = 'sales_nudge' and ent = 'invoice' then v_inv := _related_id;
  elsif (t = 'sales_nudge' and ent = 'quote') or t = 'quote_status_change' then
    v_quote := _related_id;
    v_accept_news := t = 'quote_status_change' and coalesce(_title, '') ilike '%accept%';
  elsif t = 'call_logged' then
    begin v_lead := nullif(_metadata->>'lead_id', '')::uuid; exception when others then v_lead := null; end;
  elsif t in ('new_lead', 'lead_assigned', 'sales_nudge') or t like 'lead\_%' then
    v_lead := _related_id;
  elsif t in ('job_schedule', 'entity_update', 'job_status_change') then
    v_lead := _related_id; v_info := true;
  else
    return null;
  end if;

  -- Invoice reminders: done once the invoice is paid or voided.
  if v_inv is not null then
    select id, status into i from invoices where id = v_inv;
    if not found then return null; end if;
    if i.status = 'paid' then return 'invoice paid'; end if;
    if i.status = 'void' then return 'invoice voided'; end if;
    return null;
  end if;

  -- Quote bells
  if v_quote is not null then
    select id, status, followup_state, accepted_at, archived_at, customer_id, created_at into q
      from quotes where id = v_quote;
    if not found then return null; end if;
    if exists (select 1 from invoices x where x.quote_id = q.id and x.status = 'paid') then return 'invoice paid'; end if;
    if exists (select 1 from jobs x where x.quote_id = q.id and x.status = 'completed') then return 'job completed'; end if;
    if v_accept_news then return null; end if;  -- "Quote accepted" news stays until paid or done
    if q.status = 'accepted' or q.accepted_at is not null then return 'quote accepted'; end if;
    if exists (select 1 from invoices x where x.quote_id = q.id and x.status <> 'void') then return 'invoice created'; end if;
    if exists (select 1 from jobs x where x.quote_id = q.id) then return 'job booked'; end if;
    if q.status = 'option_not_chosen' then return 'client chose another option'; end if;
    if q.status in ('declined', 'superseded', 'void') then return 'quote ' || q.status; end if;
    if q.followup_state = 'closed' or q.archived_at is not null then return 'quote closed'; end if;
    -- Same client, a quote made within 14 days of this one was accepted / invoiced.
    if q.customer_id is not null then
      if exists (select 1 from quotes s where s.customer_id = q.customer_id and s.id <> q.id
                   and s.created_at between q.created_at - interval '14 days' and q.created_at + interval '14 days'
                   and (s.status = 'accepted' or s.accepted_at is not null)) then
        return 'client accepted a quote';
      end if;
      -- A paid invoice for this client that belongs to a nearby quote, or has no quote and no project house
      -- (project clients like Cape Estates invoice house by house, so those never close other quotes).
      if exists (select 1 from invoices x left join quotes s on s.id = x.quote_id
                  where x.customer_id = q.customer_id and x.status = 'paid'
                    and x.created_at >= q.created_at and x.created_at < q.created_at + interval '60 days'
                    and ((x.quote_id is null and x.project_house_id is null)
                         or s.created_at between q.created_at - interval '14 days' and q.created_at + interval '14 days')) then
        return 'client invoice paid';
      end if;
    end if;
    return null;
  end if;

  -- Lead bells
  if v_lead is null then return null; end if;
  select id, status, lead_status::text as ls, closed_at, dismissed_at, archived_at, deleted_at,
         merged_into_id, converted_at, completed_at, customer_id, email, company_id, created_at
    into l from leads where id = v_lead;
  if not found then return null; end if;
  if l.deleted_at is not null or l.merged_into_id is not null then return 'lead removed or merged'; end if;
  if l.status = 'completed' or l.ls = 'completed' or l.completed_at is not null then return 'job completed'; end if;
  if l.closed_at is not null or l.dismissed_at is not null or l.archived_at is not null
     or l.status in ('lost', 'cancelled', 'resolved_before_visit') or l.ls in ('lost', 'cancelled', 'resolved_before_visit') then
    return 'lead closed';
  end if;
  if exists (select 1 from jobs x where x.lead_id = l.id and x.status = 'completed') then return 'job completed'; end if;
  if v_info then return null; end if;  -- schedule updates stay until the work is done or the lead closes

  if exists (select 1 from invoices x where x.lead_id = l.id and x.status = 'paid') then return 'invoice paid'; end if;
  if exists (select 1 from quotes x where x.lead_id = l.id and (x.status = 'accepted' or x.accepted_at is not null)) then return 'quote accepted'; end if;
  if exists (select 1 from invoices x where x.lead_id = l.id and x.status <> 'void') then return 'invoice created'; end if;
  if exists (select 1 from jobs x where x.lead_id = l.id) then return 'job booked'; end if;
  if l.status = 'converted' or l.converted_at is not null then return 'lead converted'; end if;
  if l.status = 'accepted' then return 'lead taken'; end if;

  -- Client-level: the lead's client, else exactly one client with the same email in the same company.
  v_cust := l.customer_id;
  if v_cust is null and nullif(trim(coalesce(l.email, '')), '') is not null then
    select case when count(*) = 1 then (array_agg(c.id))[1] end into v_cust
      from customers c where c.company_id = l.company_id and lower(c.email) = lower(trim(l.email));
  end if;
  if v_cust is not null then
    if exists (select 1 from invoices x where x.customer_id = v_cust and x.status = 'paid' and x.created_at >= l.created_at) then return 'client invoice paid'; end if;
    if exists (select 1 from quotes x where x.customer_id = v_cust and x.accepted_at >= l.created_at) then return 'client accepted a quote'; end if;
    if exists (select 1 from invoices x where x.customer_id = v_cust and x.status not in ('void', 'draft') and x.created_at >= l.created_at) then return 'client invoice sent'; end if;
    if exists (select 1 from jobs x where x.customer_id = v_cust and x.created_at >= l.created_at) then return 'client job booked'; end if;
  end if;
  return null;
end $$;

-- Ids (quotes, leads, invoices) whose bells might change when this client / lead / quote changes.
create or replace function public._notif_scope_ids(_customer uuid, _lead uuid, _quote uuid, _invoice uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x) filter (where x is not null), '{}')
  from (
    select _lead as x union all select _quote union all select _invoice
    union all select q.id from quotes q where _customer is not null and q.customer_id = _customer
    union all select q.lead_id from quotes q where _customer is not null and q.customer_id = _customer
    union all select q.lead_id from quotes q where _quote is not null and q.id = _quote
    union all select l.id from leads l where _customer is not null and l.customer_id = _customer
    union all select l.id from leads l join customers c on c.id = _customer
      where l.customer_id is null and l.company_id = c.company_id
        and nullif(trim(coalesce(c.email, '')), '') is not null and lower(l.email) = lower(trim(c.email))
  ) s
$$;

-- Close open bells that have moved on. _ids null = every open bell (backfill).
create or replace function public.auto_close_notifications(_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with c as (
    select x.id, public.notification_moved_on_reason(x.type, x.related_id, x.title, x.metadata, x.created_at) as r
      from notifications x
     where x.resolved_at is null
       and (_ids is null or x.related_id = any(_ids) or (x.metadata->>'lead_id') = any(_ids::text[]))
  )
  update notifications t
     set resolved_at = now(), resolution = 'auto', resolution_note = 'Auto-closed: ' || c.r, read = true
    from c where t.id = c.id and c.r is not null;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public._notif_autoclose_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_c uuid; v_l uuid; v_q uuid; v_i uuid;
begin
  begin
    if tg_table_name = 'quotes' then v_c := new.customer_id; v_l := new.lead_id; v_q := new.id;
    elsif tg_table_name = 'invoices' then v_c := new.customer_id; v_l := new.lead_id; v_q := new.quote_id; v_i := new.id;
    elsif tg_table_name = 'jobs' then v_c := new.customer_id; v_l := new.lead_id; v_q := new.quote_id;
    elsif tg_table_name = 'leads' then v_c := new.customer_id; v_l := new.id;
    elsif tg_table_name = 'product_media' then v_q := new.id;
    end if;
    perform public.auto_close_notifications(public._notif_scope_ids(v_c, v_l, v_q, v_i));
  exception when others then
    raise warning 'notification auto-close skipped: %', sqlerrm;  -- never block the real save
  end;
  return null;
end $$;

-- A new bell that is already out of date is stored closed (it shows under Handled).
-- "Quote sent / viewed / accepted" news is never closed at birth.
create or replace function public._notif_autoclose_on_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if new.resolved_at is null and coalesce(new.type, '') <> 'quote_status_change' then
    begin
      r := public.notification_moved_on_reason(new.type, new.related_id, new.title, new.metadata, coalesce(new.created_at, now()));
    exception when others then r := null;
    end;
    if r is not null then
      new.resolved_at := now(); new.resolution := 'auto'; new.resolution_note := 'Auto-closed: ' || r; new.read := true;
    end if;
  end if;
  return new;
end $$;

revoke all on function public.notification_moved_on_reason(text, uuid, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public._notif_scope_ids(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.auto_close_notifications(uuid[]) from public, anon, authenticated;
revoke all on function public._notif_autoclose_trg() from public, anon, authenticated;
revoke all on function public._notif_autoclose_on_insert() from public, anon, authenticated;

drop trigger if exists zzz_notif_autoclose_on_insert on public.notifications;
create trigger zzz_notif_autoclose_on_insert before insert on public.notifications
  for each row execute function public._notif_autoclose_on_insert();

drop trigger if exists notif_autoclose_quotes on public.quotes;
create trigger notif_autoclose_quotes after update of status, followup_state, accepted_at, archived_at on public.quotes
  for each row when (old.status is distinct from new.status or old.followup_state is distinct from new.followup_state
                     or old.accepted_at is distinct from new.accepted_at or old.archived_at is distinct from new.archived_at)
  execute function public._notif_autoclose_trg();

drop trigger if exists notif_autoclose_invoices_ins on public.invoices;
create trigger notif_autoclose_invoices_ins after insert on public.invoices
  for each row execute function public._notif_autoclose_trg();
drop trigger if exists notif_autoclose_invoices_upd on public.invoices;
create trigger notif_autoclose_invoices_upd after update of status on public.invoices
  for each row when (old.status is distinct from new.status) execute function public._notif_autoclose_trg();

drop trigger if exists notif_autoclose_jobs_ins on public.jobs;
create trigger notif_autoclose_jobs_ins after insert on public.jobs
  for each row execute function public._notif_autoclose_trg();
drop trigger if exists notif_autoclose_jobs_upd on public.jobs;
create trigger notif_autoclose_jobs_upd after update of status on public.jobs
  for each row when (old.status is distinct from new.status) execute function public._notif_autoclose_trg();

drop trigger if exists notif_autoclose_leads on public.leads;
create trigger notif_autoclose_leads after update on public.leads
  for each row when (old.status is distinct from new.status or old.lead_status is distinct from new.lead_status
                     or old.closed_at is distinct from new.closed_at or old.dismissed_at is distinct from new.dismissed_at
                     or old.archived_at is distinct from new.archived_at or old.converted_at is distinct from new.converted_at
                     or old.deleted_at is distinct from new.deleted_at or old.merged_into_id is distinct from new.merged_into_id
                     or old.customer_id is distinct from new.customer_id)
  execute function public._notif_autoclose_trg();

drop trigger if exists notif_autoclose_product_media on public.product_media;
create trigger notif_autoclose_product_media after update of status on public.product_media
  for each row when (new.status = 'approved' and old.status is distinct from new.status)
  execute function public._notif_autoclose_trg();

-- One-off backfill over every open bell.
select public.auto_close_notifications(null);

begin;

create table public.trip_waitlist (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  trip_id uuid not null references public.trips(id) on delete restrict,
  participant_count integer not null check(participant_count between 1 and 40),
  status text not null default 'waiting' check(status in ('waiting','notified','converted','cancelled')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_active_trip_waitlist_entry on public.trip_waitlist(customer_id,trip_id) where status in ('waiting','notified');
create index trip_waitlist_queue_idx on public.trip_waitlist(trip_id,status,created_at);
alter table public.trip_waitlist enable row level security;
create policy "customers read own waitlist entries" on public.trip_waitlist for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
grant select on public.trip_waitlist to authenticated;

create or replace function public.request_trip_waitlist(p_trip_id uuid,p_participant_count integer)
returns public.trip_waitlist language plpgsql security definer set search_path='' as $$
declare t public.trips; entry public.trip_waitlist;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_participant_count is null or p_participant_count not between 1 and 40 then raise exception 'invalid_participant_count'; end if;
  select * into t from public.trips where id=p_trip_id and status='published';
  if not found or t.departure_at<=now() or t.capacity is null then raise exception 'trip_unavailable'; end if;
  if t.booking_deadline_at is not null and now()>t.booking_deadline_at then raise exception 'booking_deadline_passed'; end if;
  if t.capacity is not null and t.capacity-t.allocated_seats>=p_participant_count then raise exception 'seats_currently_available'; end if;
  select * into entry from public.trip_waitlist where customer_id=auth.uid() and trip_id=t.id and status in ('waiting','notified') for update;
  if found then return entry; end if;
  begin
    insert into public.trip_waitlist(customer_id,trip_id,participant_count) values(auth.uid(),t.id,p_participant_count) returning * into entry;
  exception when unique_violation then
    select * into entry from public.trip_waitlist where customer_id=auth.uid() and trip_id=t.id and status in ('waiting','notified');
  end;
  return entry;
end;
$$;
revoke all on function public.request_trip_waitlist(uuid,integer) from public,anon;
grant execute on function public.request_trip_waitlist(uuid,integer) to authenticated;

create or replace function public.customer_cancel_trip_waitlist(p_waitlist_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.trip_waitlist set status='cancelled',updated_at=now() where id=p_waitlist_id and customer_id=auth.uid() and status in ('waiting','notified');
end;
$$;
revoke all on function public.customer_cancel_trip_waitlist(uuid) from public,anon;
grant execute on function public.customer_cancel_trip_waitlist(uuid) to authenticated;

create or replace function public.admin_notify_trip_waitlist(p_waitlist_id uuid,p_reason text)
returns public.trip_waitlist language plpgsql security definer set search_path='' as $$
declare entry public.trip_waitlist; t public.trips; title jsonb; body jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'reason_required'; end if;
  select * into entry from public.trip_waitlist where id=p_waitlist_id for update;
  if not found or entry.status not in ('waiting','notified') then raise exception 'waitlist_entry_not_notifiable'; end if;
  select * into t from public.trips where id=entry.trip_id for update;
  if not found or t.status<>'published' or t.departure_at<=now() or t.capacity is null or t.capacity-t.allocated_seats<entry.participant_count then raise exception 'requested_capacity_not_available'; end if;
  update public.trip_waitlist set status='notified',notified_at=now(),updated_at=now() where id=entry.id returning * into entry;
  title:='{"en":"Trip seats may be available","ar":"قد تتوفر مقاعد للرحلة"}'::jsonb;
  body:=jsonb_build_object('en','Seats for '||coalesce(t.name_en,t.name_ar,'your trip')||' may now be available. This notice does not reserve seats; submit a new booking request if you still want to go.','ar','قد تتوفر مقاعد في '||coalesce(t.name_ar,t.name_en,'رحلتك')||'. هذا التنبيه لا يحجز مقاعد؛ أرسل طلب حجز جديداً إذا كنت ما زلت ترغب في الرحلة.');
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(entry.customer_id,'booking',title,body,'/trips/'||t.slug,'trip_waitlist',entry.id,auth.uid());
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'trip_waitlist.notify','trip_waitlist',entry.id,trim(p_reason),jsonb_build_object('trip_id',t.id,'participant_count',entry.participant_count));
  return entry;
end;
$$;
revoke all on function public.admin_notify_trip_waitlist(uuid,text) from public,anon;
grant execute on function public.admin_notify_trip_waitlist(uuid,text) to authenticated;

commit;

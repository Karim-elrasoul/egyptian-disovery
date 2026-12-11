begin;
create table public.trip_reminder_deliveries(
 booking_id uuid not null references public.bookings(id) on delete restrict,
 reminder_days integer not null check(reminder_days in (7,3,1)),
 customer_id uuid not null references public.profiles(id) on delete restrict,
 trip_id uuid not null references public.trips(id) on delete restrict,
 departure_at timestamptz not null,delivered_at timestamptz not null default now(),
 delivery_channel text not null default 'in_app' check(delivery_channel='in_app'),
 primary key(booking_id,reminder_days)
);
alter table public.trip_reminder_deliveries enable row level security;
create policy "customers and admins read reminder history" on public.trip_reminder_deliveries for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
grant select on public.trip_reminder_deliveries to authenticated;

create or replace function public.process_due_trip_reminders()
returns integer language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
 with due as (
   select b.id booking_id,b.customer_id,t.id trip_id,t.departure_at,b.reference,t.name_en,t.name_ar,v.days
   from public.bookings b join public.trips t on t.id=b.trip_id
   cross join (values (7),(3),(1)) as v(days)
   where b.status='confirmed' and t.departure_at>now()
     and now() between t.departure_at-(v.days::text||' days')::interval-interval '12 hours'
       and t.departure_at-(v.days::text||' days')::interval+interval '12 hours'
     and not exists(select 1 from public.trip_reminder_deliveries d where d.booking_id=b.id and d.reminder_days=v.days)
 ), recorded as (
   insert into public.trip_reminder_deliveries(booking_id,reminder_days,customer_id,trip_id,departure_at)
   select booking_id,days,customer_id,trip_id,departure_at from due
   on conflict(booking_id,reminder_days) do nothing
   returning booking_id,reminder_days,customer_id,trip_id
 )
 insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id)
 select r.customer_id,'booking',
   jsonb_build_object('en',r.reminder_days||'-day trip reminder','ar','تذكير بالرحلة قبل '||r.reminder_days||' أيام'),
   jsonb_build_object('en','Your trip '||coalesce(t.name_en,t.name_ar,'')||' departs on '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' (Egypt time). Review the meeting point and trip details in your account.','ar','موعد رحلتك '||coalesce(t.name_ar,t.name_en,'')||' هو '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' بتوقيت مصر. راجع نقطة التجمع والتفاصيل في حسابك.'),
   '/account#booking-'||r.booking_id::text,'trip_reminder',r.booking_id
 from recorded r join public.trips t on t.id=r.trip_id;
 get diagnostics affected=row_count;
 return affected;
end; $$;
revoke all on function public.process_due_trip_reminders() from public,anon,authenticated;

create or replace function public.admin_send_trip_reminder(p_booking_id uuid,p_days integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings;t public.trips;delivery public.trip_reminder_deliveries;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_days not in (7,3,1) or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'valid_reminder_window_and_reason_required'; end if;
 select * into b from public.bookings where id=p_booking_id for update;
 if not found or b.status<>'confirmed' then raise exception 'confirmed_booking_required'; end if;
 select * into t from public.trips where id=b.trip_id for update;
 if not found or t.departure_at<=now() or not (now() between t.departure_at-(p_days::text||' days')::interval-interval '12 hours' and t.departure_at-(p_days::text||' days')::interval+interval '12 hours') then raise exception 'outside_trip_reminder_window'; end if;
 insert into public.trip_reminder_deliveries(booking_id,reminder_days,customer_id,trip_id,departure_at) values(b.id,p_days,b.customer_id,t.id,t.departure_at) on conflict(booking_id,reminder_days) do nothing returning * into delivery;
 if not found then raise exception 'trip_reminder_already_delivered'; end if;
 insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
 values(b.customer_id,'booking',jsonb_build_object('en',p_days||'-day trip reminder','ar','تذكير بالرحلة قبل '||p_days||' أيام'),jsonb_build_object('en','Your trip '||coalesce(t.name_en,t.name_ar,'')||' departs on '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' (Egypt time). Review the meeting point and trip details in your account.','ar','موعد رحلتك '||coalesce(t.name_ar,t.name_en,'')||' هو '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' بتوقيت مصر. راجع نقطة التجمع والتفاصيل في حسابك.'),'/account#booking-'||b.id::text,'trip_reminder',b.id,auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'trip.reminder.manual','booking',b.id,trim(p_reason),jsonb_build_object('days_before_departure',p_days));
end; $$;
revoke all on function public.admin_send_trip_reminder(uuid,integer,text) from public,anon;
grant execute on function public.admin_send_trip_reminder(uuid,integer,text) to authenticated;

do $$
begin
 if to_regnamespace('cron') is not null then
   execute 'select cron.unschedule(jobid) from cron.job where command = ''select public.process_due_trip_reminders();''';
   execute 'select cron.schedule(''egypt-discovery-trip-reminders'',''0 * * * *'',''select public.process_due_trip_reminders();'')';
 end if;
end $$;
commit;

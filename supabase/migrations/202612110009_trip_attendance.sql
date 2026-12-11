begin;
create table public.trip_attendance(
 participant_id uuid primary key references public.booking_participants(id) on delete restrict,
 booking_id uuid not null references public.bookings(id) on delete restrict,
 trip_id uuid not null references public.trips(id) on delete restrict,
 status text not null check(status in ('present','absent','excused')),
 reason text not null check(char_length(trim(reason))>=3),
 marked_by uuid not null references auth.users(id),
 marked_at timestamptz not null default now()
);
create index trip_attendance_trip_idx on public.trip_attendance(trip_id,status);
create table public.trip_attendance_events(
 id bigint generated always as identity primary key,
 participant_id uuid not null references public.booking_participants(id) on delete restrict,
 booking_id uuid not null references public.bookings(id) on delete restrict,
 trip_id uuid not null references public.trips(id) on delete restrict,
 from_status text check(from_status is null or from_status in ('present','absent','excused')),
 to_status text not null check(to_status in ('present','absent','excused')),
 reason text not null,
 actor_id uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create index trip_attendance_events_trip_idx on public.trip_attendance_events(trip_id,created_at desc);
alter table public.trip_attendance enable row level security;
alter table public.trip_attendance_events enable row level security;
create policy "customer and admin read own attendance" on public.trip_attendance for select to authenticated using((select public.is_active_admin()) or exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=(select auth.uid())));
create policy "customer and admin read attendance history" on public.trip_attendance_events for select to authenticated using((select public.is_active_admin()) or exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=(select auth.uid())));
grant select on public.trip_attendance,public.trip_attendance_events to authenticated;
grant select on public.trip_attendance_events_id_seq to authenticated;
create or replace function public.admin_set_trip_attendance(p_participant_id uuid,p_status text,p_reason text)
returns public.trip_attendance language plpgsql security definer set search_path='' as $$
declare p public.booking_participants; b public.bookings; t public.trips; old_status text; result public.trip_attendance;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_status not in ('present','absent','excused') or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'attendance_status_and_reason_required'; end if;
 select * into p from public.booking_participants where id=p_participant_id for update;
 if not found then raise exception 'participant_not_found'; end if;
 select * into b from public.bookings where id=p.booking_id for update;
 if b.status not in ('confirmed','completed') then raise exception 'booking_not_confirmed'; end if;
 if p.cancelled_at is not null then raise exception 'cancelled_participant_cannot_be_marked'; end if;
 select * into t from public.trips where id=b.trip_id for update;
 if t.departure_at is null or t.departure_at>now() then raise exception 'trip_has_not_departed'; end if;
 select status into old_status from public.trip_attendance where participant_id=p.id for update;
 insert into public.trip_attendance(participant_id,booking_id,trip_id,status,reason,marked_by,marked_at)
 values(p.id,b.id,b.trip_id,p_status,trim(p_reason),auth.uid(),now())
 on conflict(participant_id) do update set status=excluded.status,reason=excluded.reason,marked_by=excluded.marked_by,marked_at=excluded.marked_at
 returning * into result;
 insert into public.trip_attendance_events(participant_id,booking_id,trip_id,from_status,to_status,reason,actor_id)
 values(p.id,b.id,b.trip_id,old_status,p_status,trim(p_reason),auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
 values(auth.uid(),'trip.attendance.set','booking_participant',p.id,trim(p_reason),case when old_status is null then null else jsonb_build_object('status',old_status) end,jsonb_build_object('status',p_status,'trip_id',b.trip_id,'booking_id',b.id));
 return result;
end; $$;
revoke all on function public.admin_set_trip_attendance(uuid,text,text) from public,anon;
grant execute on function public.admin_set_trip_attendance(uuid,text,text) to authenticated;
commit;

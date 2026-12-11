-- Apply once, after migrations 001–008 are already applied.
-- BEGIN 202612110009_trip_attendance.sql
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

-- END 202612110009_trip_attendance.sql

-- BEGIN 202612110010_loyalty_ledger.sql
begin;
create table public.loyalty_settings(
 singleton boolean primary key default true check(singleton),
 trip_points_per_100_egp integer not null default 0 check(trip_points_per_100_egp between 0 and 10000),
 store_points_per_100_egp integer not null default 0 check(store_points_per_100_egp between 0 and 10000),
 updated_by uuid references auth.users(id),updated_at timestamptz not null default now()
);
insert into public.loyalty_settings(singleton) values(true);
create table public.loyalty_ledger(
 id uuid primary key default extensions.gen_random_uuid(),
 customer_id uuid not null references public.profiles(id) on delete restrict,
 points integer not null check(points<>0),
 source_type text not null check(source_type in ('trip_booking','store_order','manual_adjustment')),
 source_id uuid,
 reason text not null check(char_length(trim(reason))>=3),
 actor_id uuid references auth.users(id),created_at timestamptz not null default now(),
 unique(source_type,source_id)
);
create index loyalty_ledger_customer_idx on public.loyalty_ledger(customer_id,created_at desc);
alter table public.loyalty_settings enable row level security;
alter table public.loyalty_ledger enable row level security;
create policy "customers see own loyalty history" on public.loyalty_ledger for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "admins read loyalty settings" on public.loyalty_settings for select to authenticated using((select public.is_active_admin()));
grant select on public.loyalty_settings,public.loyalty_ledger to authenticated;

create or replace function public.admin_set_loyalty_rates(p_trip_rate integer,p_store_rate integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_trip_rate not between 0 and 10000 or p_store_rate not between 0 and 10000 or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'invalid_loyalty_rates_or_reason'; end if;
 insert into public.loyalty_settings(singleton,trip_points_per_100_egp,store_points_per_100_egp,updated_by,updated_at) values(true,p_trip_rate,p_store_rate,auth.uid(),now())
 on conflict(singleton) do update set trip_points_per_100_egp=excluded.trip_points_per_100_egp,store_points_per_100_egp=excluded.store_points_per_100_egp,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 insert into public.admin_audit_log(actor_id,action,entity_type,reason,after_data) values(auth.uid(),'loyalty.rates.update','loyalty_settings',trim(p_reason),jsonb_build_object('trip_points_per_100_egp',p_trip_rate,'store_points_per_100_egp',p_store_rate));
end; $$;
revoke all on function public.admin_set_loyalty_rates(integer,integer,text) from public,anon;
grant execute on function public.admin_set_loyalty_rates(integer,integer,text) to authenticated;

create or replace function public.admin_award_trip_loyalty(p_booking_id uuid,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare b public.bookings; t public.trips; rate integer; active_count integer; present_count integer; points_to_award integer;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'reason_required'; end if;
 select * into b from public.bookings where id=p_booking_id for update;
 if not found or b.status<>'completed' then raise exception 'trip_booking_not_completed'; end if;
 select * into t from public.trips where id=b.trip_id for update;
 if t.status<>'completed' then raise exception 'trip_not_completed'; end if;
 if not exists(select 1 from public.payment_submissions ps where ps.booking_id=b.id and ps.status='verified') then raise exception 'verified_trip_payment_required'; end if;
 select trip_points_per_100_egp into rate from public.loyalty_settings where singleton;
 select count(*) into active_count from public.booking_participants p where p.booking_id=b.id and p.cancelled_at is null;
 select count(*) into present_count from public.booking_participants p join public.trip_attendance a on a.participant_id=p.id where p.booking_id=b.id and p.cancelled_at is null and a.status='present';
 if active_count=0 or active_count<>present_count then raise exception 'all_active_participants_need_confirmed_attendance'; end if;
 points_to_award:=floor((b.payable_total_piasters::numeric/10000)*coalesce(rate,0))::integer;
 if points_to_award<=0 then raise exception 'loyalty_rate_disabled_or_amount_below_threshold'; end if;
 insert into public.loyalty_ledger(customer_id,points,source_type,source_id,reason,actor_id) values(b.customer_id,points_to_award,'trip_booking',b.id,trim(p_reason),auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'loyalty.trip.award','booking',b.id,trim(p_reason),jsonb_build_object('customer_id',b.customer_id,'points',points_to_award));
 return points_to_award;
end; $$;
revoke all on function public.admin_award_trip_loyalty(uuid,text) from public,anon;
grant execute on function public.admin_award_trip_loyalty(uuid,text) to authenticated;

create or replace function public.admin_award_store_loyalty(p_order_id uuid,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare o public.store_orders; rate integer; paid bigint; points_to_award integer;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'reason_required'; end if;
 select * into o from public.store_orders where id=p_order_id for update;
 if not found or o.status<>'delivered' then raise exception 'store_order_must_be_delivered_or_collected'; end if;
 select coalesce(sum(amount_piasters),0) into paid from public.store_payments where order_id=o.id and status='verified';
 if paid<o.payable_total_piasters then raise exception 'verified_store_payment_required'; end if;
 select store_points_per_100_egp into rate from public.loyalty_settings where singleton;
 points_to_award:=floor((paid::numeric/10000)*coalesce(rate,0))::integer;
 if points_to_award<=0 then raise exception 'loyalty_rate_disabled_or_amount_below_threshold'; end if;
 insert into public.loyalty_ledger(customer_id,points,source_type,source_id,reason,actor_id) values(o.customer_id,points_to_award,'store_order',o.id,trim(p_reason),auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'loyalty.store.award','store_order',o.id,trim(p_reason),jsonb_build_object('customer_id',o.customer_id,'points',points_to_award));
 return points_to_award;
end; $$;
revoke all on function public.admin_award_store_loyalty(uuid,text) from public,anon;
grant execute on function public.admin_award_store_loyalty(uuid,text) to authenticated;

create or replace function public.admin_adjust_loyalty(p_customer_id uuid,p_points integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare current_balance bigint;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_points=0 or abs(p_points)>1000000 or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'adjustment_and_reason_required'; end if;
 perform 1 from public.profiles where id=p_customer_id for update;
 if not found then raise exception 'customer_not_found'; end if;
 select coalesce(sum(points),0) into current_balance from public.loyalty_ledger where customer_id=p_customer_id;
 if current_balance+p_points<0 then raise exception 'loyalty_balance_cannot_be_negative'; end if;
 insert into public.loyalty_ledger(customer_id,points,source_type,source_id,reason,actor_id) values(p_customer_id,p_points,'manual_adjustment',extensions.gen_random_uuid(),trim(p_reason),auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'loyalty.manual.adjustment','customer',p_customer_id,trim(p_reason),jsonb_build_object('points',p_points));
end; $$;
revoke all on function public.admin_adjust_loyalty(uuid,integer,text) from public,anon;
grant execute on function public.admin_adjust_loyalty(uuid,integer,text) to authenticated;
commit;

-- END 202612110010_loyalty_ledger.sql

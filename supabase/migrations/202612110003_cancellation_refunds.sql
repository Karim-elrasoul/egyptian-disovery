begin;

create table public.booking_cancellations (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  previous_status public.booking_status not null check (previous_status in ('approved_awaiting_payment','confirmed')),
  participant_ids uuid[] not null check (cardinality(participant_ids)>0),
  original_participant_count integer not null,
  original_list_total_piasters bigint not null,
  original_discount_piasters bigint not null,
  original_payable_total_piasters bigint not null,
  status text not null default 'requested' check (status in ('requested','declined','completed')),
  customer_reason text not null check (char_length(trim(customer_reason)) between 3 and 1000),
  decision_reason text,
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_open_cancellation_per_booking on public.booking_cancellations(booking_id) where status='requested';
create index booking_cancellations_queue_idx on public.booking_cancellations(status,created_at) where status='requested';

create table public.booking_cancellation_events (
  id uuid primary key default extensions.gen_random_uuid(),
  cancellation_id uuid not null references public.booking_cancellations(id) on delete restrict,
  event_key text not null check (event_key in ('requested','declined','completed')),
  actor_id uuid references auth.users(id),
  actor_kind text not null check (actor_kind in ('customer','admin','system')),
  reason text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index booking_cancellation_events_history_idx on public.booking_cancellation_events(cancellation_id,created_at);

alter table public.booking_participants add column cancelled_at timestamptz;
alter table public.booking_participants add column cancellation_id uuid references public.booking_cancellations(id) on delete restrict;
alter table public.bookings drop constraint bookings_participant_count_check;
alter table public.bookings add constraint bookings_participant_count_check check (participant_count between 0 and 40);

create table public.booking_refunds (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  cancellation_id uuid not null unique references public.booking_cancellations(id) on delete restrict,
  amount_piasters bigint not null check (amount_piasters >= 0),
  external_reference text,
  note text not null check (char_length(trim(note)) >= 3),
  recorded_by uuid not null references auth.users(id),
  refunded_at timestamptz not null default now(),
  check (amount_piasters = 0 or coalesce(char_length(trim(external_reference)),0) between 1 and 180)
);

create or replace function public.prevent_payment_during_cancellation_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.booking_id is not null and exists(select 1 from public.booking_cancellations c where c.booking_id=new.booking_id and c.status='requested') then
    raise exception 'booking_cancellation_review_pending';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_payment_during_cancellation_review() from public,anon,authenticated;
create trigger prevent_payment_during_cancellation_review
before insert on public.payment_submissions for each row execute function public.prevent_payment_during_cancellation_review();

create or replace function public.request_booking_cancellation(p_booking_id uuid,p_participant_ids uuid[],p_reason text)
returns public.booking_cancellations language plpgsql security definer set search_path = '' as $$
declare b public.bookings; c public.booking_cancellations; selected_count integer;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0) not between 3 and 1000 then raise exception 'cancellation_reason_required'; end if;
  if p_participant_ids is null or cardinality(p_participant_ids)=0 then raise exception 'participants_required'; end if;
  select count(*) into selected_count from (select distinct unnest(p_participant_ids) as id) s;
  if selected_count<>cardinality(p_participant_ids) then raise exception 'duplicate_participants'; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_not_cancellable'; end if;
  if (select count(*) from public.booking_participants p where p.booking_id=b.id and p.id=any(p_participant_ids) and p.cancelled_at is null)<>selected_count then raise exception 'participants_not_available'; end if;
  insert into public.booking_cancellations(booking_id,customer_id,previous_status,participant_ids,original_participant_count,original_list_total_piasters,original_discount_piasters,original_payable_total_piasters,customer_reason)
    values(b.id,auth.uid(),b.status,p_participant_ids,b.participant_count,b.list_total_piasters,b.discount_piasters,b.payable_total_piasters,trim(p_reason)) returning * into c;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details)
    values(c.id,'requested',auth.uid(),'customer',trim(p_reason),jsonb_build_object('participant_ids',p_participant_ids));
  return c;
end;
$$;
revoke all on function public.request_booking_cancellation(uuid,uuid[],text) from public,anon;
grant execute on function public.request_booking_cancellation(uuid,uuid[],text) to authenticated;

create or replace function public.admin_decline_booking_cancellation(p_cancellation_id uuid,p_reason text)
returns public.booking_cancellations language plpgsql security definer set search_path = '' as $$
declare c public.booking_cancellations; b public.bookings;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'decision_reason_required'; end if;
  select * into c from public.booking_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into b from public.bookings where id=c.booking_id for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_status_changed'; end if;
  update public.booking_cancellations set status='declined',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason)
    values(c.id,'declined',auth.uid(),'admin',trim(p_reason));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(auth.uid(),'booking_cancellation.decline','booking',b.id,trim(p_reason),jsonb_build_object('status',b.status),jsonb_build_object('status',b.status));
  return c;
end;
$$;
revoke all on function public.admin_decline_booking_cancellation(uuid,text) from public,anon;
grant execute on function public.admin_decline_booking_cancellation(uuid,text) to authenticated;

create or replace function public.admin_complete_booking_cancellation(
  p_cancellation_id uuid,p_refund_piasters bigint,p_external_reference text,p_reason text
) returns public.booking_cancellations language plpgsql security definer set search_path = '' as $$
declare c public.booking_cancellations; b public.bookings; paid bigint; already_refunded bigint; t public.trips; seats integer; remaining integer; cancel_list bigint; cancel_discount bigint; cancel_payable bigint; refund_total bigint;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_refund_piasters is null or p_refund_piasters<0 or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_refund_and_reason_required'; end if;
  if p_refund_piasters>0 and coalesce(char_length(trim(p_external_reference)),0) not between 1 and 180 then raise exception 'refund_reference_required'; end if;
  select * into c from public.booking_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into b from public.bookings where id=c.booking_id for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_status_changed'; end if;
  seats:=cardinality(c.participant_ids);
  select count(*) into remaining from public.booking_participants where booking_id=b.id and cancelled_at is null;
  if seats>remaining or (select count(*) from public.booking_participants where booking_id=b.id and id=any(c.participant_ids) and cancelled_at is null)<>seats then raise exception 'participants_not_available'; end if;
  select coalesce(sum(amount_piasters),0) into paid from public.payment_submissions where booking_id=b.id and status in ('verified','partially_refunded','refunded');
  select coalesce(sum(amount_piasters),0) into already_refunded from public.booking_refunds where booking_id=b.id;
  if p_refund_piasters>paid-already_refunded then raise exception 'refund_exceeds_verified_payments'; end if;
  if c.previous_status in ('approved_awaiting_payment','confirmed') then
    select * into t from public.trips where id=b.trip_id for update;
    if not found or t.allocated_seats<seats then raise exception 'allocated_capacity_inconsistent'; end if;
    update public.trips set allocated_seats=allocated_seats-seats,updated_at=now() where id=t.id;
  end if;
  cancel_list:=(c.original_list_total_piasters*seats)/c.original_participant_count;
  cancel_discount:=(c.original_discount_piasters*seats)/c.original_participant_count;
  cancel_payable:=cancel_list-cancel_discount;
  update public.booking_participants set cancelled_at=now(),cancellation_id=c.id where booking_id=b.id and id=any(c.participant_ids) and cancelled_at is null;
  remaining:=remaining-seats;
  insert into public.booking_refunds(booking_id,cancellation_id,amount_piasters,external_reference,note,recorded_by)
    values(b.id,c.id,p_refund_piasters,nullif(trim(p_external_reference),''),trim(p_reason),auth.uid());
  refund_total:=already_refunded+p_refund_piasters;
  if paid>0 and refund_total>0 then
    update public.payment_submissions set status=case when refund_total>=paid then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end,
      decision_reason=concat_ws(E'\n',decision_reason,'Cancellation refund: '||trim(p_reason))
      where booking_id=b.id and status in ('verified','partially_refunded','refunded');
  end if;
  update public.payment_submissions set status='rejected',verified_by=auth.uid(),verified_at=now(),decision_reason='Booking cancelled before payment verification.'
    where booking_id=b.id and status='submitted';
  update public.bookings set participant_count=remaining,list_total_piasters=list_total_piasters-cancel_list,discount_piasters=discount_piasters-cancel_discount,payable_total_piasters=payable_total_piasters-cancel_payable,status=case when remaining=0 then 'cancelled'::public.booking_status else b.status end,updated_at=now() where id=b.id;
  update public.booking_cancellations set status='completed',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  if remaining=0 then
    insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason,details)
      values(b.id,b.status,'cancelled',auth.uid(),'admin',trim(p_reason),jsonb_build_object('cancellation_id',c.id,'participant_ids',c.participant_ids,'refund_piasters',p_refund_piasters));
  end if;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details)
    values(c.id,'completed',auth.uid(),'admin',trim(p_reason),jsonb_build_object('participant_ids',c.participant_ids,'participant_count',seats,'refund_piasters',p_refund_piasters,'remaining_participants',remaining,'original_payable_total_piasters',c.original_payable_total_piasters,'cancelled_payable_piasters',cancel_payable));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(auth.uid(),'booking_cancellation.complete','booking',b.id,trim(p_reason),jsonb_build_object('status',b.status,'participant_count',c.original_participant_count,'payable_total_piasters',c.original_payable_total_piasters),jsonb_build_object('status',case when remaining=0 then 'cancelled' else b.status::text end,'participants_cancelled',seats,'refund_piasters',p_refund_piasters,'remaining_participants',remaining));
  return c;
end;
$$;
revoke all on function public.admin_complete_booking_cancellation(uuid,bigint,text,text) from public,anon;
grant execute on function public.admin_complete_booking_cancellation(uuid,bigint,text,text) to authenticated;

alter table public.booking_cancellations enable row level security;
alter table public.booking_refunds enable row level security;
alter table public.booking_cancellation_events enable row level security;
create policy "customers read own cancellations" on public.booking_cancellations for select to authenticated using (customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers read own refunds" on public.booking_refunds for select to authenticated using (exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=(select auth.uid())) or (select public.is_active_admin()));
create policy "customers read own cancellation events" on public.booking_cancellation_events for select to authenticated using (exists(select 1 from public.booking_cancellations c where c.id=cancellation_id and (c.customer_id=(select auth.uid()) or (select public.is_active_admin()))));
grant select on public.booking_cancellations,public.booking_refunds,public.booking_cancellation_events to authenticated;

commit;

-- Foundation schema for Egypt Discovery. Apply to an agency-owned Supabase project.
-- Money is stored as integer piastres. No demo/business records are seeded.
begin;

create extension if not exists pgcrypto with schema extensions;

create type public.trip_status as enum ('draft','published','booking_closed','sold_out','cancelled','completed','archived');
create type public.booking_status as enum ('requested','under_review','approved_awaiting_payment','confirmed','rejected','cancellation_requested','cancelled','completed');
create type public.payment_status as enum ('submitted','verified','rejected','refund_pending','partially_refunded','refunded');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 160),
  email text,
  preferred_language text not null default 'en' check (preferred_language in ('en','ar')),
  avatar_path text,
  contact_preferences jsonb not null default '{}'::jsonb,
  marketing_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_identities (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null,
  role_key text not null default 'administrator',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create or replace function public.is_active_admin()
returns boolean language sql stable security definer
set search_path = '' as $$
  select exists (
    select 1 from public.admin_identities a
    where a.user_id = (select auth.uid()) and a.is_active
      and coalesce(((nullif(current_setting('request.jwt.claims',true),'')::jsonb)->>'aal'),'aal1') = 'aal2'
  );
$$;
revoke all on function public.is_active_admin() from public, anon;
grant execute on function public.is_active_admin() to authenticated;
grant execute on function public.is_active_admin() to anon;

create table public.destinations (
  id uuid primary key default extensions.gen_random_uuid(),
  slug text not null unique,
  name_en text,
  name_ar text,
  governorate text,
  city_or_area text,
  story_en text,
  story_ar text,
  special_en text,
  special_ar text,
  practical_info_en text,
  practical_info_ar text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  seo_title_en text,
  seo_title_ar text,
  seo_description_en text,
  seo_description_ar text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

create table public.trip_categories (
  id uuid primary key default extensions.gen_random_uuid(),
  slug text not null unique,
  name_en text,
  name_ar text,
  is_published boolean not null default false,
  sort_order integer not null default 0
);

create table public.trips (
  id uuid primary key default extensions.gen_random_uuid(),
  slug text not null unique,
  destination_id uuid references public.destinations(id) on delete restrict,
  category_id uuid references public.trip_categories(id) on delete set null,
  name_en text,
  name_ar text,
  story_en text,
  story_ar text,
  description_en text,
  description_ar text,
  experience_type text,
  difficulty text,
  departure_at timestamptz,
  return_at timestamptz,
  booking_deadline_at timestamptz,
  price_piasters bigint check (price_piasters is null or price_piasters >= 0),
  capacity integer check (capacity is null or capacity >= 0),
  allocated_seats integer not null default 0 check (allocated_seats >= 0),
  minimum_participants integer check (minimum_participants is null or minimum_participants >= 0),
  meeting_point_en text,
  meeting_point_ar text,
  transport_en text,
  transport_ar text,
  inclusions jsonb not null default '[]'::jsonb,
  exclusions jsonb not null default '[]'::jsonb,
  itinerary jsonb not null default '[]'::jsonb,
  requirements jsonb not null default '[]'::jsonb,
  faq jsonb not null default '[]'::jsonb,
  status public.trip_status not null default 'draft',
  show_minimum_publicly boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (return_at is null or departure_at is null or return_at > departure_at),
  check (capacity is null or allocated_seats <= capacity)
);
create index trips_public_departure_idx on public.trips(status, departure_at) where status = 'published';
create index trips_destination_idx on public.trips(destination_id);

create table public.trip_media (
  id uuid primary key default extensions.gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  storage_path text not null,
  alt_en text,
  alt_ar text,
  media_kind text not null default 'image' check (media_kind in ('image','video')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default extensions.gen_random_uuid(),
  reference text not null unique default upper(encode(extensions.gen_random_bytes(6),'hex')),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  trip_id uuid not null references public.trips(id) on delete restrict,
  status public.booking_status not null default 'requested',
  participant_count integer not null check (participant_count between 1 and 40),
  currency char(3) not null default 'EGP' check (currency = 'EGP'),
  list_total_piasters bigint not null check (list_total_piasters >= 0),
  discount_piasters bigint not null default 0 check (discount_piasters >= 0),
  payable_total_piasters bigint not null check (payable_total_piasters >= 0),
  trip_snapshot jsonb not null,
  terms_version text,
  idempotency_key uuid not null,
  payment_deadline_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(customer_id, idempotency_key),
  check (payable_total_piasters = list_total_piasters - discount_piasters)
);
create index bookings_customer_idx on public.bookings(customer_id, created_at desc);
create index bookings_trip_status_idx on public.bookings(trip_id, status);

create table public.booking_participants (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  full_name text not null,
  age_band text,
  phone text,
  emergency_contact jsonb,
  nationality text,
  identity_document_path text,
  health_or_access_notes text,
  dietary_notes text,
  created_at timestamptz not null default now()
);

create table public.booking_events (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  from_status public.booking_status,
  to_status public.booking_status not null,
  actor_id uuid references auth.users(id),
  actor_kind text not null check (actor_kind in ('customer','admin','system')),
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.payment_submissions (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  payment_method text not null,
  amount_piasters bigint not null check (amount_piasters > 0),
  transaction_reference text not null,
  evidence_path text,
  status public.payment_status not null default 'submitted',
  verified_by uuid references auth.users(id),
  verified_at timestamptz,
  decision_reason text,
  idempotency_key uuid not null,
  created_at timestamptz not null default now()
);
create unique index payment_submission_idempotency_idx on public.payment_submissions(customer_id,idempotency_key);

create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  reason text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.confirm_booking(p_booking_id uuid, p_payment_deadline timestamptz, p_reason text)
returns public.bookings language plpgsql security definer
set search_path = '' as $$
declare
  b public.bookings;
  t public.trips;
  previous_status public.booking_status;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if p_payment_deadline is null or p_payment_deadline <= now() then raise exception 'future_payment_deadline_required'; end if;
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found'; end if;
  if b.status not in ('requested','under_review') then raise exception 'booking_not_reviewable'; end if;
  previous_status := b.status;
  select * into t from public.trips where id = b.trip_id for update;
  if not found or t.status <> 'published' then raise exception 'trip_unavailable'; end if;
  if t.booking_deadline_at is not null and now() > t.booking_deadline_at then raise exception 'booking_deadline_passed'; end if;
  if t.capacity is null or t.allocated_seats + b.participant_count > t.capacity then raise exception 'insufficient_capacity'; end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 then raise exception 'reason_required'; end if;
  update public.trips set allocated_seats = allocated_seats + b.participant_count, updated_at = now() where id = t.id;
  update public.bookings set status = 'approved_awaiting_payment', payment_deadline_at = p_payment_deadline, updated_at = now() where id = b.id returning * into b;
  insert into public.booking_events(booking_id, from_status, to_status, actor_id, actor_kind, reason)
    values (b.id, previous_status, b.status, auth.uid(), 'admin', p_reason);
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
    values (auth.uid(), 'booking.confirm_capacity', 'booking', b.id, p_reason);
  return b;
end;
$$;
revoke all on function public.confirm_booking(uuid,timestamptz,text) from public, anon;
grant execute on function public.confirm_booking(uuid,timestamptz,text) to authenticated;

create or replace function public.create_booking_request(
  p_trip_id uuid, p_idempotency_key uuid, p_terms_version text, p_participants jsonb
) returns public.bookings language plpgsql security definer
set search_path = '' as $$
declare
  trip public.trips;
  existing public.bookings;
  result public.bookings;
  participant jsonb;
  n integer;
  total bigint;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  if p_idempotency_key is null or jsonb_typeof(p_participants) <> 'array' then raise exception 'invalid_request'; end if;
  n := jsonb_array_length(p_participants);
  if n < 1 or n > 40 then raise exception 'invalid_participant_count'; end if;
  select * into existing from public.bookings where customer_id = auth.uid() and idempotency_key = p_idempotency_key;
  if found then return existing; end if;
  select * into trip from public.trips where id = p_trip_id and status = 'published';
  if not found then raise exception 'trip_unavailable'; end if;
  if trip.departure_at is null or trip.price_piasters is null or trip.capacity is null then raise exception 'trip_not_ready'; end if;
  if trip.booking_deadline_at is not null and now() > trip.booking_deadline_at then raise exception 'booking_deadline_passed'; end if;
  if trip.allocated_seats + n > trip.capacity then raise exception 'insufficient_capacity'; end if;
  total := trip.price_piasters * n;
  insert into public.bookings(customer_id, trip_id, participant_count, list_total_piasters, discount_piasters,
    payable_total_piasters, trip_snapshot, terms_version, idempotency_key)
    values (auth.uid(), trip.id, n, total, 0, total,
      jsonb_build_object('name_en',trip.name_en,'name_ar',trip.name_ar,'departure_at',trip.departure_at,
        'return_at',trip.return_at,'price_piasters',trip.price_piasters,'destination_id',trip.destination_id,
        'destination_name_en',(select d.name_en from public.destinations d where d.id=trip.destination_id),
        'destination_name_ar',(select d.name_ar from public.destinations d where d.id=trip.destination_id)),
      p_terms_version, p_idempotency_key) on conflict(customer_id,idempotency_key) do nothing returning * into result;
  if not found then
    select * into existing from public.bookings where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
    return existing;
  end if;
  for participant in select value from jsonb_array_elements(p_participants) loop
    if coalesce(char_length(trim(participant->>'full_name')),0) not between 1 and 160 then raise exception 'participant_name_required'; end if;
    insert into public.booking_participants(booking_id,full_name,age_band,phone,emergency_contact,nationality,health_or_access_notes,dietary_notes)
      values(result.id,trim(participant->>'full_name'),nullif(participant->>'age_band',''),nullif(participant->>'phone',''),
        participant->'emergency_contact',nullif(participant->>'nationality',''),nullif(participant->>'health_or_access_notes',''),nullif(participant->>'dietary_notes',''));
  end loop;
  insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind)
    values(result.id,null,'requested',auth.uid(),'customer');
  return result;
end;
$$;
revoke all on function public.create_booking_request(uuid,uuid,text,jsonb) from public, anon;
grant execute on function public.create_booking_request(uuid,uuid,text,jsonb) to authenticated;

create or replace function public.submit_booking_payment(
  p_booking_id uuid, p_method text, p_reference text, p_evidence_path text, p_idempotency_key uuid
) returns public.payment_submissions language plpgsql security definer
set search_path = '' as $$
declare
  b public.bookings;
  result public.payment_submissions;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_reference)),0) not between 1 and 180 then raise exception 'payment_reference_required'; end if;
  select * into result from public.payment_submissions where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status <> 'approved_awaiting_payment' then raise exception 'booking_not_payable'; end if;
  if b.payment_deadline_at is not null and now() > b.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if p_method not in ('instapay','bank_transfer','vodafone_cash','mobile_wallet') then raise exception 'unsupported_payment_method'; end if;
  if p_evidence_path is not null and p_evidence_path not like auth.uid()::text || '/' || b.id::text || '/%' then raise exception 'invalid_evidence_path'; end if;
  insert into public.payment_submissions(booking_id,customer_id,payment_method,amount_piasters,transaction_reference,evidence_path,idempotency_key)
    values(b.id,auth.uid(),p_method,b.payable_total_piasters,trim(p_reference),p_evidence_path,p_idempotency_key) returning * into result;
  return result;
end;
$$;
revoke all on function public.submit_booking_payment(uuid,text,text,text,uuid) from public, anon;
grant execute on function public.submit_booking_payment(uuid,text,text,text,uuid) to authenticated;

create or replace function public.review_booking_payment(p_submission_id uuid,p_decision public.payment_status,p_reason text)
returns public.payment_submissions language plpgsql security definer
set search_path = '' as $$
declare
  p public.payment_submissions;
  b public.bookings;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if p_decision not in ('verified','rejected') or p_reason is null or char_length(trim(p_reason)) < 3 then raise exception 'invalid_review'; end if;
  select * into p from public.payment_submissions where id=p_submission_id for update;
  if not found or p.status <> 'submitted' then raise exception 'payment_not_reviewable'; end if;
  select * into b from public.bookings where id=p.booking_id for update;
  if not found or b.status <> 'approved_awaiting_payment' then raise exception 'booking_not_payable'; end if;
  update public.payment_submissions set status=p_decision,verified_by=auth.uid(),verified_at=now(),decision_reason=trim(p_reason)
    where id=p.id returning * into p;
  if p_decision = 'verified' then
    update public.bookings set status='confirmed',updated_at=now() where id=b.id;
    insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason,details)
      values(b.id,b.status,'confirmed',auth.uid(),'admin',trim(p_reason),jsonb_build_object('payment_submission_id',p.id));
  end if;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data)
    values(auth.uid(),'payment.'||p_decision::text,'payment_submission',p.id,trim(p_reason),jsonb_build_object('booking_id',b.id,'amount_piasters',p.amount_piasters));
  return p;
end;
$$;
revoke all on function public.review_booking_payment(uuid,public.payment_status,text) from public, anon;
grant execute on function public.review_booking_payment(uuid,public.payment_status,text) to authenticated;

create or replace function public.admin_save_destination(
  p_id uuid,p_slug text,p_name_en text,p_name_ar text,p_governorate text,p_city_or_area text,
  p_story_en text,p_story_ar text,p_special_en text,p_special_ar text,p_practical_en text,p_practical_ar text,
  p_latitude numeric,p_longitude numeric,p_is_published boolean,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; before_row jsonb; after_row jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_slug)),0) not between 1 and 100 or lower(trim(p_slug)) !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or coalesce(char_length(trim(p_name_en)),0)=0 and coalesce(char_length(trim(p_name_ar)),0)=0 then raise exception 'destination_name_and_slug_required'; end if;
  if p_latitude is not null and (p_latitude < -90 or p_latitude > 90) or p_longitude is not null and (p_longitude < -180 or p_longitude > 180) then raise exception 'invalid_coordinates'; end if;
  if p_is_published and (coalesce(char_length(trim(p_governorate)),0)=0 or coalesce(char_length(trim(p_city_or_area)),0)=0) then raise exception 'destination_location_required'; end if;
  if p_id is null then
    insert into public.destinations(slug,name_en,name_ar,governorate,city_or_area,story_en,story_ar,special_en,special_ar,practical_info_en,practical_info_ar,latitude,longitude,is_published)
    values(lower(trim(p_slug)),nullif(trim(p_name_en),''),nullif(trim(p_name_ar),''),nullif(trim(p_governorate),''),nullif(trim(p_city_or_area),''),p_story_en,p_story_ar,p_special_en,p_special_ar,p_practical_en,p_practical_ar,p_latitude,p_longitude,p_is_published)
    returning id into saved_id;
    select to_jsonb(d) into after_row from public.destinations d where d.id=saved_id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'destination.create','destination',saved_id,nullif(trim(p_reason),''),after_row);
  else
    select to_jsonb(d) into before_row from public.destinations d where d.id=p_id for update;
    if before_row is null then raise exception 'destination_not_found'; end if;
    if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'change_reason_required'; end if;
    update public.destinations set slug=lower(trim(p_slug)),name_en=nullif(trim(p_name_en),''),name_ar=nullif(trim(p_name_ar),''),
      governorate=nullif(trim(p_governorate),''),city_or_area=nullif(trim(p_city_or_area),''),story_en=p_story_en,story_ar=p_story_ar,
      special_en=p_special_en,special_ar=p_special_ar,practical_info_en=p_practical_en,practical_info_ar=p_practical_ar,
      latitude=p_latitude,longitude=p_longitude,is_published=p_is_published,updated_at=now() where id=p_id returning id into saved_id;
    select to_jsonb(d) into after_row from public.destinations d where d.id=saved_id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'destination.update','destination',saved_id,trim(p_reason),before_row,after_row);
  end if;
  return saved_id;
end;
$$;
revoke all on function public.admin_save_destination(uuid,text,text,text,text,text,text,text,text,text,text,text,numeric,numeric,boolean,text) from public,anon;
grant execute on function public.admin_save_destination(uuid,text,text,text,text,text,text,text,text,text,text,text,numeric,numeric,boolean,text) to authenticated;

create or replace function public.admin_save_trip(
  p_id uuid,p_slug text,p_destination_id uuid,p_category_id uuid,p_name_en text,p_name_ar text,
  p_story_en text,p_story_ar text,p_description_en text,p_description_ar text,p_experience_type text,p_difficulty text,
  p_departure_at timestamptz,p_return_at timestamptz,p_booking_deadline_at timestamptz,p_price_piasters bigint,
  p_capacity integer,p_minimum_participants integer,p_meeting_point_en text,p_meeting_point_ar text,
  p_transport_en text,p_transport_ar text,p_itinerary jsonb,p_requirements jsonb,p_status public.trip_status,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; before_row jsonb; after_row jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_slug)),0) not between 1 and 120 or lower(trim(p_slug)) !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or coalesce(char_length(trim(p_name_en)),0)=0 and coalesce(char_length(trim(p_name_ar)),0)=0 then raise exception 'trip_name_and_slug_required'; end if;
  if p_departure_at is null or p_return_at is null or p_return_at<=p_departure_at or p_price_piasters is null or p_price_piasters<0 or p_capacity is null or p_capacity<1 then raise exception 'trip_schedule_price_and_capacity_required'; end if;
  if p_booking_deadline_at is not null and p_booking_deadline_at>p_departure_at then raise exception 'booking_deadline_after_departure'; end if;
  if p_minimum_participants is not null and (p_minimum_participants<0 or p_minimum_participants>p_capacity) then raise exception 'invalid_minimum_participants'; end if;
  if jsonb_typeof(coalesce(p_itinerary,'[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_requirements,'[]'::jsonb))<>'array' then raise exception 'invalid_trip_content'; end if;
  if p_status='published' and (p_destination_id is null or not exists(select 1 from public.destinations d where d.id=p_destination_id and d.is_published)) then raise exception 'published_destination_required'; end if;
  if p_id is null then
    insert into public.trips(slug,destination_id,category_id,name_en,name_ar,story_en,story_ar,description_en,description_ar,experience_type,difficulty,
      departure_at,return_at,booking_deadline_at,price_piasters,capacity,minimum_participants,meeting_point_en,meeting_point_ar,transport_en,transport_ar,itinerary,requirements,status,published_at)
    values(lower(trim(p_slug)),p_destination_id,p_category_id,nullif(trim(p_name_en),''),nullif(trim(p_name_ar),''),p_story_en,p_story_ar,p_description_en,p_description_ar,
      nullif(trim(p_experience_type),''),nullif(trim(p_difficulty),''),p_departure_at,p_return_at,p_booking_deadline_at,p_price_piasters,p_capacity,p_minimum_participants,
      p_meeting_point_en,p_meeting_point_ar,p_transport_en,p_transport_ar,coalesce(p_itinerary,'[]'::jsonb),coalesce(p_requirements,'[]'::jsonb),p_status,
      case when p_status='published' then now() else null end) returning id into saved_id;
    select to_jsonb(t) into after_row from public.trips t where t.id=saved_id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'trip.create','trip',saved_id,nullif(trim(p_reason),''),after_row);
  else
    select to_jsonb(t) into before_row from public.trips t where t.id=p_id for update;
    if before_row is null then raise exception 'trip_not_found'; end if;
    if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'change_reason_required'; end if;
    update public.trips set slug=lower(trim(p_slug)),destination_id=p_destination_id,category_id=p_category_id,name_en=nullif(trim(p_name_en),''),name_ar=nullif(trim(p_name_ar),''),
      story_en=p_story_en,story_ar=p_story_ar,description_en=p_description_en,description_ar=p_description_ar,experience_type=nullif(trim(p_experience_type),''),difficulty=nullif(trim(p_difficulty),''),
      departure_at=p_departure_at,return_at=p_return_at,booking_deadline_at=p_booking_deadline_at,price_piasters=p_price_piasters,capacity=p_capacity,minimum_participants=p_minimum_participants,
      meeting_point_en=p_meeting_point_en,meeting_point_ar=p_meeting_point_ar,transport_en=p_transport_en,transport_ar=p_transport_ar,itinerary=coalesce(p_itinerary,'[]'::jsonb),requirements=coalesce(p_requirements,'[]'::jsonb),
      status=p_status,published_at=case when p_status='published' then coalesce(published_at,now()) else published_at end,updated_at=now() where id=p_id returning id into saved_id;
    select to_jsonb(t) into after_row from public.trips t where t.id=saved_id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'trip.update','trip',saved_id,trim(p_reason),before_row,after_row);
  end if;
  return saved_id;
end;
$$;
revoke all on function public.admin_save_trip(uuid,text,uuid,uuid,text,text,text,text,text,text,text,text,timestamptz,timestamptz,timestamptz,bigint,integer,integer,text,text,text,text,jsonb,jsonb,public.trip_status,text) from public,anon;
grant execute on function public.admin_save_trip(uuid,text,uuid,uuid,text,text,text,text,text,text,text,text,timestamptz,timestamptz,timestamptz,bigint,integer,integer,text,text,text,text,jsonb,jsonb,public.trip_status,text) to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,full_name)
  values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),'New customer'))
  on conflict(id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.admin_identities enable row level security;
alter table public.destinations enable row level security;
alter table public.trip_categories enable row level security;
alter table public.trips enable row level security;
alter table public.trip_media enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_participants enable row level security;
alter table public.booking_events enable row level security;
alter table public.payment_submissions enable row level security;
alter table public.admin_audit_log enable row level security;

create policy "profile read own or admin" on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.is_active_admin()));
create policy "profile update own or admin" on public.profiles for update to authenticated using (id = (select auth.uid()) or (select public.is_active_admin())) with check (id = (select auth.uid()) or (select public.is_active_admin()));
create policy "admin identity private" on public.admin_identities for select to authenticated using (user_id = (select auth.uid()) and is_active);
create policy "public published destinations" on public.destinations for select to anon, authenticated using (is_published or (select public.is_active_admin()));
create policy "public published categories" on public.trip_categories for select to anon, authenticated using (is_published or (select public.is_active_admin()));
create policy "admin manages categories" on public.trip_categories for all to authenticated using ((select public.is_active_admin())) with check ((select public.is_active_admin()));
create policy "public published trips" on public.trips for select to anon, authenticated using (status = 'published' or (select public.is_active_admin()));
create policy "public media of published trips" on public.trip_media for select to anon, authenticated using (exists(select 1 from public.trips t where t.id = trip_id and t.status = 'published') or (select public.is_active_admin()));
create policy "admin manages trip media" on public.trip_media for all to authenticated using ((select public.is_active_admin())) with check ((select public.is_active_admin()));
create policy "booking read own or admin" on public.bookings for select to authenticated using (customer_id = (select auth.uid()) or (select public.is_active_admin()));
create policy "participant read owner or admin" on public.booking_participants for select to authenticated using (exists(select 1 from public.bookings b where b.id = booking_id and (b.customer_id = (select auth.uid()) or (select public.is_active_admin()))));
create policy "booking event owner read" on public.booking_events for select to authenticated using (exists(select 1 from public.bookings b where b.id = booking_id and (b.customer_id = (select auth.uid()) or (select public.is_active_admin()))));
create policy "payment read owner or admin" on public.payment_submissions for select to authenticated using (customer_id = (select auth.uid()) or (select public.is_active_admin()));
create policy "audit admin read" on public.admin_audit_log for select to authenticated using ((select public.is_active_admin()));

-- Explicit API grants work together with RLS; data writes are exposed only through RPCs.
grant select, update (full_name,email,preferred_language,avatar_path,contact_preferences) on public.profiles to authenticated;
grant select on public.admin_identities to authenticated;
grant select on public.destinations,public.trip_categories,public.trips,public.trip_media to anon,authenticated;
grant select on public.bookings,public.booking_participants,public.booking_events,public.payment_submissions,public.admin_audit_log to authenticated;

commit;

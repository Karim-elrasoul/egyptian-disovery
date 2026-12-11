begin;

alter table public.profiles add column phone text;
update public.profiles p set phone=u.phone from auth.users u where u.id=p.id and p.phone is null and u.phone is not null;
create unique index profiles_phone_unique_idx on public.profiles(phone) where phone is not null;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,full_name,phone)
  values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),'New customer'),new.phone)
  on conflict(id) do update set phone=excluded.phone;
  return new;
end;
$$;
create or replace function public.handle_auth_phone_updated()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.phone is distinct from new.phone then
    update public.profiles set phone=new.phone,updated_at=now() where id=new.id;
  end if;
  return new;
end;
$$;
create trigger on_auth_user_phone_updated after update of phone on auth.users
for each row when (old.phone is distinct from new.phone)
execute function public.handle_auth_phone_updated();

create table public.legal_policies (
  slug text primary key check (slug ~ '^[a-z0-9-]+$'),
  title_en text not null,
  title_ar text not null,
  body_en text not null,
  body_ar text not null,
  version text not null,
  is_published boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  check (char_length(trim(title_en)) > 0 and char_length(trim(title_ar)) > 0),
  check (char_length(trim(body_en)) > 0 and char_length(trim(body_ar)) > 0)
);

create table public.policy_acceptances (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  booking_id uuid not null references public.bookings(id) on delete restrict,
  policy_slug text not null references public.legal_policies(slug) on delete restrict,
  policy_version text not null,
  title_snapshot jsonb not null,
  body_snapshot jsonb not null,
  accepted_at timestamptz not null default now(),
  unique (booking_id, policy_slug)
);

create table public.payment_method_settings (
  id uuid primary key default extensions.gen_random_uuid(),
  method text not null unique check (method in ('instapay','bank_transfer','vodafone_cash','mobile_wallet')),
  account_name_en text not null,
  account_name_ar text not null,
  destination_identifier text not null,
  instructions_en text not null,
  instructions_ar text not null,
  is_enabled boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  check (char_length(trim(destination_identifier)) > 0)
);

create or replace function public.admin_save_legal_policy(
  p_slug text,p_title_en text,p_title_ar text,p_body_en text,p_body_ar text,p_version text,p_is_published boolean,p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare before_row jsonb; after_row jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_slug not in ('terms-and-conditions','privacy-policy','trip-booking','manual-payment','trip-cancellation','store-returns') then raise exception 'unsupported_policy'; end if;
  if coalesce(char_length(trim(p_version)),0)=0 or coalesce(char_length(trim(p_title_en)),0)=0 or coalesce(char_length(trim(p_title_ar)),0)=0 or coalesce(char_length(trim(p_body_en)),0)=0 or coalesce(char_length(trim(p_body_ar)),0)=0 then raise exception 'bilingual_policy_content_required'; end if;
  select to_jsonb(p) into before_row from public.legal_policies p where slug=p_slug for update;
  if before_row is not null then
    if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'change_reason_required'; end if;
    if (before_row->>'title_en' is distinct from p_title_en or before_row->>'title_ar' is distinct from p_title_ar or before_row->>'body_en' is distinct from p_body_en or before_row->>'body_ar' is distinct from p_body_ar) and before_row->>'version'=p_version then raise exception 'policy_version_must_change_with_content'; end if;
  end if;
  insert into public.legal_policies(slug,title_en,title_ar,body_en,body_ar,version,is_published,updated_by,updated_at)
  values(p_slug,trim(p_title_en),trim(p_title_ar),p_body_en,p_body_ar,trim(p_version),p_is_published,auth.uid(),now())
  on conflict(slug) do update set title_en=excluded.title_en,title_ar=excluded.title_ar,body_en=excluded.body_en,body_ar=excluded.body_ar,version=excluded.version,is_published=excluded.is_published,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  select to_jsonb(p) into after_row from public.legal_policies p where slug=p_slug;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
  values(auth.uid(),case when before_row is null then 'policy.create' else 'policy.update' end,'legal_policy',null,nullif(trim(p_reason),''),before_row,after_row);
end;
$$;
revoke all on function public.admin_save_legal_policy(text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.admin_save_legal_policy(text,text,text,text,text,text,boolean,text) to authenticated;

create or replace function public.admin_save_payment_method(
  p_method text,p_account_name_en text,p_account_name_ar text,p_identifier text,p_instructions_en text,p_instructions_ar text,p_is_enabled boolean,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare result_id uuid; before_row jsonb; after_row jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_method not in ('instapay','bank_transfer','vodafone_cash','mobile_wallet') then raise exception 'unsupported_payment_method'; end if;
  if coalesce(char_length(trim(p_account_name_en)),0)=0 or coalesce(char_length(trim(p_account_name_ar)),0)=0 or coalesce(char_length(trim(p_identifier)),0)=0 or coalesce(char_length(trim(p_instructions_en)),0)=0 or coalesce(char_length(trim(p_instructions_ar)),0)=0 then raise exception 'bilingual_payment_instructions_required'; end if;
  select to_jsonb(m) into before_row from public.payment_method_settings m where method=p_method for update;
  if before_row is not null and coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'change_reason_required'; end if;
  insert into public.payment_method_settings(method,account_name_en,account_name_ar,destination_identifier,instructions_en,instructions_ar,is_enabled,updated_by,updated_at)
    values(p_method,trim(p_account_name_en),trim(p_account_name_ar),trim(p_identifier),p_instructions_en,p_instructions_ar,p_is_enabled,auth.uid(),now())
    on conflict(method) do update set account_name_en=excluded.account_name_en,account_name_ar=excluded.account_name_ar,destination_identifier=excluded.destination_identifier,instructions_en=excluded.instructions_en,instructions_ar=excluded.instructions_ar,is_enabled=excluded.is_enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at
    returning id into result_id;
  select to_jsonb(m) into after_row from public.payment_method_settings m where id=result_id;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(auth.uid(),case when before_row is null then 'payment_method.create' else 'payment_method.update' end,'payment_method',result_id,nullif(trim(p_reason),''),before_row,after_row);
  return result_id;
end;
$$;
revoke all on function public.admin_save_payment_method(text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.admin_save_payment_method(text,text,text,text,text,text,boolean,text) to authenticated;

create or replace function public.create_booking_request(
  p_trip_id uuid, p_idempotency_key uuid, p_terms_version text, p_participants jsonb
) returns public.bookings language plpgsql security definer
set search_path = '' as $$
declare
  trip public.trips;
  existing public.bookings;
  result public.bookings;
  participant jsonb;
  policy public.legal_policies;
  policy_versions jsonb;
  required_count integer;
  n integer;
  total bigint;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  if p_idempotency_key is null or jsonb_typeof(p_participants) <> 'array' then raise exception 'invalid_request'; end if;
  n := jsonb_array_length(p_participants);
  if n < 1 or n > 40 then raise exception 'invalid_participant_count'; end if;
  select * into existing from public.bookings where customer_id = auth.uid() and idempotency_key = p_idempotency_key;
  if found then return existing; end if;
  begin policy_versions:=p_terms_version::jsonb; exception when others then raise exception 'current_policies_required'; end;
  if jsonb_typeof(policy_versions)<>'object' then raise exception 'current_policies_required'; end if;
  select count(*) into required_count from public.legal_policies where slug in ('trip-booking','terms-and-conditions','privacy-policy') and is_published and version=policy_versions->>slug;
  if required_count<>3 then raise exception 'current_policies_required'; end if;
  select * into policy from public.legal_policies where slug='trip-booking' and is_published;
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
  insert into public.policy_acceptances(customer_id,booking_id,policy_slug,policy_version,title_snapshot,body_snapshot)
    select auth.uid(),result.id,p.slug,p.version,jsonb_build_object('en',p.title_en,'ar',p.title_ar),jsonb_build_object('en',p.body_en,'ar',p.body_ar)
    from public.legal_policies p where p.slug in ('trip-booking','terms-and-conditions','privacy-policy') and p.is_published;
  insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind)
    values(result.id,null,'requested',auth.uid(),'customer');
  return result;
end;
$$;
revoke all on function public.create_booking_request(uuid,uuid,text,jsonb) from public, anon;
grant execute on function public.create_booking_request(uuid,uuid,text,jsonb) to authenticated;

create or replace function public.admin_reject_booking(p_booking_id uuid,p_reason text)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare b public.bookings; previous_status public.booking_status;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'reason_required'; end if;
  select * into b from public.bookings where id=p_booking_id for update;
  if not found or b.status not in ('requested','under_review') then raise exception 'booking_not_reviewable'; end if;
  previous_status:=b.status;
  update public.bookings set status='rejected',updated_at=now() where id=b.id returning * into b;
  insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason) values(b.id,previous_status,'rejected',auth.uid(),'admin',trim(p_reason));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(auth.uid(),'booking.reject','booking',b.id,trim(p_reason),jsonb_build_object('status',previous_status),jsonb_build_object('status','rejected'));
  return b;
end;
$$;
revoke all on function public.admin_reject_booking(uuid,text) from public,anon;
grant execute on function public.admin_reject_booking(uuid,text) to authenticated;

alter table public.legal_policies enable row level security;
alter table public.policy_acceptances enable row level security;
alter table public.payment_method_settings enable row level security;
create policy "public reads published policies" on public.legal_policies for select to anon,authenticated using (is_published or (select public.is_active_admin()));
create policy "customer reads own policy acceptances" on public.policy_acceptances for select to authenticated using (customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "public reads enabled payment methods" on public.payment_method_settings for select to anon,authenticated using (is_enabled or (select public.is_active_admin()));
grant select on public.legal_policies,public.payment_method_settings to anon,authenticated;
grant select on public.policy_acceptances to authenticated;

commit;

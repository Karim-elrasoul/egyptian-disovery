begin;

alter table public.booking_participants
  add column if not exists age integer,
  add column if not exists gender text,
  add column if not exists national_id_front_path text,
  add column if not exists national_id_back_path text;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('booking-id-documents', 'booking-id-documents', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=5242880, allowed_mime_types=array['image/jpeg','image/png','image/webp'];

create policy "owners and admins view booking ID documents"
on storage.objects for select to authenticated
using (
  bucket_id = 'booking-id-documents'
  and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_active_admin()))
);

create policy "owners upload booking ID documents"
on storage.objects for insert to authenticated
with check (bucket_id = 'booking-id-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "owners replace booking ID documents"
on storage.objects for update to authenticated
using (bucket_id = 'booking-id-documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'booking-id-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "owners and admins delete booking ID documents"
on storage.objects for delete to authenticated
using (bucket_id = 'booking-id-documents' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_active_admin())));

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
  front_path text;
  back_path text;
  participant_age integer;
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
    if coalesce(char_length(trim(participant->>'phone')),0) not between 1 and 40 then raise exception 'participant_phone_required'; end if;
    if coalesce(char_length(trim(participant->>'nationality')),0) not between 1 and 80 then raise exception 'participant_nationality_required'; end if;
    begin participant_age := (participant->>'age')::integer; exception when others then raise exception 'participant_age_invalid'; end;
    if participant_age not between 1 and 120 then raise exception 'participant_age_invalid'; end if;
    if participant->>'gender' not in ('female','male','prefer_not_to_say') then raise exception 'participant_gender_invalid'; end if;
    front_path := participant->>'national_id_front_path';
    back_path := participant->>'national_id_back_path';
    if front_path is null or back_path is null
      or split_part(front_path,'/',1) <> auth.uid()::text
      or split_part(back_path,'/',1) <> auth.uid()::text
      or front_path !~ '/front\.(jpg|png|webp)$'
      or back_path !~ '/back\.(jpg|png|webp)$'
      or not exists(select 1 from storage.objects o where o.bucket_id='booking-id-documents' and o.name=front_path)
      or not exists(select 1 from storage.objects o where o.bucket_id='booking-id-documents' and o.name=back_path)
      then raise exception 'participant_id_documents_required'; end if;
    insert into public.booking_participants(booking_id,full_name,phone,nationality,age,gender,national_id_front_path,national_id_back_path)
      values(result.id,trim(participant->>'full_name'),trim(participant->>'phone'),trim(participant->>'nationality'),participant_age,participant->>'gender',front_path,back_path);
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

grant select (age,gender,national_id_front_path,national_id_back_path) on public.booking_participants to authenticated;

commit;

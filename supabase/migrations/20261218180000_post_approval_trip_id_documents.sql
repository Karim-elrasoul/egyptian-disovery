begin;

-- Booking requests now store participant details first. ID photos are required
-- through customer_upload_booking_id_documents after the request is approved.
create or replace function public.create_booking_request(
  p_trip_id uuid, p_idempotency_key uuid, p_terms_version text, p_participants jsonb
) returns public.bookings language plpgsql security definer
set search_path = '' as $$
declare trip public.trips; existing public.bookings; result public.bookings; participant jsonb;
 policy public.legal_policies; policy_versions jsonb; required_count integer; n integer; total bigint; participant_age integer;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_idempotency_key is null or jsonb_typeof(p_participants)<>'array' then raise exception 'invalid_request'; end if;
 n:=jsonb_array_length(p_participants); if n<1 or n>40 then raise exception 'invalid_participant_count'; end if;
 select * into existing from public.bookings where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
 if found then return existing; end if;
 begin policy_versions:=p_terms_version::jsonb; exception when others then raise exception 'current_policies_required'; end;
 if jsonb_typeof(policy_versions)<>'object' then raise exception 'current_policies_required'; end if;
 select count(*) into required_count from public.legal_policies where slug in ('trip-booking','terms-and-conditions','privacy-policy') and is_published and version=policy_versions->>slug;
 if required_count<>3 then raise exception 'current_policies_required'; end if;
 select * into policy from public.legal_policies where slug='trip-booking' and is_published;
 select * into trip from public.trips where id=p_trip_id and status='published';
 if not found then raise exception 'trip_unavailable'; end if;
 if trip.departure_at is null or trip.price_piasters is null or trip.capacity is null then raise exception 'trip_not_ready'; end if;
 if trip.booking_deadline_at is not null and now()>trip.booking_deadline_at then raise exception 'booking_deadline_passed'; end if;
 if trip.allocated_seats+n>trip.capacity then raise exception 'insufficient_capacity'; end if;
 total:=trip.price_piasters*n;
 insert into public.bookings(customer_id,trip_id,participant_count,list_total_piasters,discount_piasters,payable_total_piasters,trip_snapshot,terms_version,idempotency_key)
 values(auth.uid(),trip.id,n,total,0,total,jsonb_build_object('name_en',trip.name_en,'name_ar',trip.name_ar,'departure_at',trip.departure_at,'return_at',trip.return_at,'price_piasters',trip.price_piasters,'destination_id',trip.destination_id,'destination_name_en',(select d.name_en from public.destinations d where d.id=trip.destination_id),'destination_name_ar',(select d.name_ar from public.destinations d where d.id=trip.destination_id)),p_terms_version,p_idempotency_key)
 on conflict(customer_id,idempotency_key) do nothing returning * into result;
 if not found then select * into existing from public.bookings where customer_id=auth.uid() and idempotency_key=p_idempotency_key; return existing; end if;
 for participant in select value from jsonb_array_elements(p_participants) loop
  if coalesce(char_length(trim(participant->>'full_name')),0) not between 1 and 160 then raise exception 'participant_name_required'; end if;
  if coalesce(char_length(trim(participant->>'phone')),0) not between 1 and 40 then raise exception 'participant_phone_required'; end if;
  if coalesce(char_length(trim(participant->>'nationality')),0) not between 1 and 80 then raise exception 'participant_nationality_required'; end if;
  begin participant_age:=(participant->>'age')::integer; exception when others then raise exception 'participant_age_invalid'; end;
  if participant_age not between 1 and 120 then raise exception 'participant_age_invalid'; end if;
  if participant->>'gender' not in ('female','male','prefer_not_to_say') then raise exception 'participant_gender_invalid'; end if;
  insert into public.booking_participants(booking_id,full_name,phone,nationality,age,gender)
  values(result.id,trim(participant->>'full_name'),trim(participant->>'phone'),trim(participant->>'nationality'),participant_age,participant->>'gender');
 end loop;
 insert into public.policy_acceptances(customer_id,booking_id,policy_slug,policy_version,title_snapshot,body_snapshot)
 select auth.uid(),result.id,p.slug,p.version,jsonb_build_object('en',p.title_en,'ar',p.title_ar),jsonb_build_object('en',p.body_en,'ar',p.body_ar) from public.legal_policies p where p.slug in ('trip-booking','terms-and-conditions','privacy-policy') and p.is_published;
 insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind) values(result.id,null,'requested',auth.uid(),'customer');
 return result;
end; $$;
revoke all on function public.create_booking_request(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.create_booking_request(uuid,uuid,text,jsonb) to authenticated;

create or replace function public.customer_upload_booking_id_documents(p_booking_id uuid,p_documents jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings; item jsonb; front_path text; back_path text;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_not_approved'; end if;
  if jsonb_typeof(p_documents)<>'array' or jsonb_array_length(p_documents)<>b.participant_count then raise exception 'documents_required_for_each_participant'; end if;
  for item in select value from jsonb_array_elements(p_documents) loop
    front_path:=item->>'front_path'; back_path:=item->>'back_path';
    if coalesce(item->>'participant_id','')='' or front_path not like auth.uid()::text||'/'||b.id::text||'/%/front.%' or back_path not like auth.uid()::text||'/'||b.id::text||'/%/back.%'
      or front_path !~ '\.(jpg|png|webp)$' or back_path !~ '\.(jpg|png|webp)$'
      or not exists(select 1 from storage.objects where bucket_id='booking-id-documents' and name=front_path)
      or not exists(select 1 from storage.objects where bucket_id='booking-id-documents' and name=back_path)
      then raise exception 'participant_id_documents_required'; end if;
    update public.booking_participants set national_id_front_path=front_path,national_id_back_path=back_path
      where id=(item->>'participant_id')::uuid and booking_id=b.id;
    if not found then raise exception 'participant_not_found'; end if;
  end loop;
end; $$;
revoke all on function public.customer_upload_booking_id_documents(uuid,jsonb) from public,anon;
grant execute on function public.customer_upload_booking_id_documents(uuid,jsonb) to authenticated;

commit;

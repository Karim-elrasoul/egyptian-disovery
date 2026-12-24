begin;

create or replace function public.admin_delete_payment_method(p_scope text,p_method text,p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare previous_row jsonb; method_id uuid;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'change_reason_required'; end if;
  if p_scope='trips' and p_method not in ('instapay','bank_transfer','vodafone_cash') then raise exception 'unsupported_payment_method'; end if;
  if p_scope='store' and p_method not in ('instapay','vodafone_cash','cash_on_pickup','cash_on_delivery') then raise exception 'unsupported_payment_method'; end if;
  if p_scope not in ('trips','store') then raise exception 'unsupported_payment_scope'; end if;

  select to_jsonb(m),m.id into previous_row,method_id
  from public.payment_method_settings as m
  where m.scope=p_scope and m.method=p_method
  for update;
  if previous_row is null then raise exception 'payment_method_not_found'; end if;

  delete from public.payment_method_settings where id=method_id;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
  values(auth.uid(),'payment_method.delete','payment_method',method_id,trim(p_reason),previous_row,null);
end;
$$;
revoke all on function public.admin_delete_payment_method(text,text,text) from public,anon;
grant execute on function public.admin_delete_payment_method(text,text,text) to authenticated;

create or replace function public.request_booking_cancellation(p_booking_id uuid,p_participant_ids uuid[],p_reason text)
returns public.booking_cancellations
language plpgsql
security definer
set search_path = ''
as $$
declare b public.bookings; c public.booking_cancellations; selected_count integer;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0) not between 3 and 1000 then raise exception 'cancellation_reason_required'; end if;
  if p_participant_ids is null or cardinality(p_participant_ids)=0 then raise exception 'participants_required'; end if;
  select count(*) into selected_count from (select distinct unnest(p_participant_ids) as id) s;
  if selected_count<>cardinality(p_participant_ids) then raise exception 'duplicate_participants'; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_not_cancellable'; end if;
  if exists(select 1 from public.booking_cancellations as existing where existing.booking_id=b.id) then
    raise exception 'cancellation_already_requested';
  end if;
  if (select count(*) from public.booking_participants as p where p.booking_id=b.id and p.id=any(p_participant_ids) and p.cancelled_at is null)<>selected_count then raise exception 'participants_not_available'; end if;
  insert into public.booking_cancellations(booking_id,customer_id,previous_status,participant_ids,original_participant_count,original_list_total_piasters,original_discount_piasters,original_payable_total_piasters,customer_reason)
    values(b.id,auth.uid(),b.status,p_participant_ids,b.participant_count,b.list_total_piasters,b.discount_piasters,b.payable_total_piasters,trim(p_reason)) returning * into c;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details)
    values(c.id,'requested',auth.uid(),'customer',trim(p_reason),jsonb_build_object('participant_ids',p_participant_ids));
  return c;
end;
$$;
revoke all on function public.request_booking_cancellation(uuid,uuid[],text) from public,anon;
grant execute on function public.request_booking_cancellation(uuid,uuid[],text) to authenticated;

commit;

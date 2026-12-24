begin;

create or replace function public.place_store_order_with_payment(
  p_items jsonb,
  p_fulfillment_method text,
  p_delivery_address jsonb,
  p_policy_versions jsonb,
  p_order_idempotency_key uuid,
  p_checkout_id uuid,
  p_payment_method text,
  p_payment_proof_path text,
  p_payment_idempotency_key uuid
)
returns public.store_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.store_orders;
  existing public.store_payments;
  cash_method boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_checkout_id is null or p_payment_idempotency_key is null then raise exception 'payment_idempotency_key_required'; end if;
  if p_fulfillment_method not in ('pickup','delivery') then raise exception 'invalid_fulfillment_method'; end if;
  if p_payment_method not in ('instapay','vodafone_cash','cash_on_pickup','cash_on_delivery') then raise exception 'unsupported_payment_method'; end if;
  if (p_payment_method='cash_on_pickup' and p_fulfillment_method<>'pickup')
     or (p_payment_method='cash_on_delivery' and p_fulfillment_method<>'delivery') then
    raise exception 'payment_method_does_not_match_fulfillment';
  end if;
  cash_method := p_payment_method in ('cash_on_pickup','cash_on_delivery');
  if cash_method then
    if nullif(trim(p_payment_proof_path),'') is not null then raise exception 'cash_payment_does_not_use_proof'; end if;
  else
    if coalesce(char_length(trim(p_payment_proof_path)),0) not between 1 and 500
       or p_payment_proof_path not like auth.uid()::text||'/store-order/'||p_checkout_id::text||'/%' then
      raise exception 'invalid_payment_proof';
    end if;
  end if;
  if not exists(select 1 from public.payment_method_settings m where m.scope='store' and m.method=p_payment_method and m.is_enabled) then
    raise exception 'payment_method_unavailable';
  end if;

  o := public.create_store_order(p_items,p_fulfillment_method,p_delivery_address,p_policy_versions,p_order_idempotency_key);
  select * into existing from public.store_payments where customer_id=auth.uid() and idempotency_key=p_payment_idempotency_key;
  if found then
    if existing.order_id<>o.id then raise exception 'payment_key_already_used'; end if;
    return o;
  end if;
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,idempotency_key)
  values(o.id,auth.uid(),p_payment_method,o.payable_total_piasters,null,p_payment_proof_path,p_payment_idempotency_key);
  return o;
end;
$$;
revoke all on function public.place_store_order_with_payment(jsonb,text,jsonb,jsonb,uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.place_store_order_with_payment(jsonb,text,jsonb,jsonb,uuid,uuid,text,text,uuid) to authenticated;

create or replace function public.customer_withdraw_booking_request(p_booking_id uuid)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare b public.bookings; previous_status public.booking_status;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status not in ('requested','under_review') then raise exception 'booking_no_longer_withdrawable'; end if;
  previous_status:=b.status;
  update public.bookings set status='cancelled',updated_at=now() where id=b.id returning * into b;
  insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason)
    values(b.id,previous_status,'cancelled',auth.uid(),'customer','Withdrawn by customer before agency approval');
  return b;
end;
$$;
revoke all on function public.customer_withdraw_booking_request(uuid) from public,anon;
grant execute on function public.customer_withdraw_booking_request(uuid) to authenticated;

create or replace function public.admin_send_trip_group_announcement(
  p_trip_id uuid,p_title_en text,p_title_ar text,p_body_en text,p_body_ar text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare sent_count integer; trip_slug text;
begin
  if auth.uid() is null or not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_trip_id is null or length(btrim(coalesce(p_title_en,'')))=0 or length(btrim(coalesce(p_title_ar,'')))=0
     or length(btrim(coalesce(p_body_en,'')))=0 or length(btrim(coalesce(p_body_ar,'')))=0
     or length(p_title_en)>120 or length(p_title_ar)>120 or length(p_body_en)>2000 or length(p_body_ar)>2000 then
    raise exception 'invalid_announcement' using errcode='22023';
  end if;
  select slug into trip_slug from public.trips where id=p_trip_id;
  if trip_slug is null then raise exception 'trip_not_found'; end if;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
  select distinct b.customer_id,'system',
    jsonb_build_object('en',btrim(p_title_en),'ar',btrim(p_title_ar)),
    jsonb_build_object('en',btrim(p_body_en),'ar',btrim(p_body_ar)),
    '/trips/'||trip_slug,'trip_announcement',p_trip_id,auth.uid()
  from public.bookings b
  where b.trip_id=p_trip_id and b.status in ('requested','under_review','approved_awaiting_payment','confirmed');
  get diagnostics sent_count=row_count;
  return sent_count;
end;
$$;
revoke all on function public.admin_send_trip_group_announcement(uuid,text,text,text,text) from public,anon;
grant execute on function public.admin_send_trip_group_announcement(uuid,text,text,text,text) to authenticated;

commit;

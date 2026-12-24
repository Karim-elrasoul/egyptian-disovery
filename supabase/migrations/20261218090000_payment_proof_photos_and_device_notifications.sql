begin;

-- Store customer payment receipts in a private bucket.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('payment-proofs','payment-proofs',false,5242880,array['image/jpeg','image/png','image/webp','image/avif'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

alter table public.payment_submissions alter column transaction_reference drop not null;
alter table public.store_payments alter column transaction_reference drop not null;
alter table public.store_payments add column if not exists payment_proof_path text;

create policy "customers and admins upload payment proof photos"
on storage.objects for insert to authenticated
with check(bucket_id='payment-proofs' and (storage.foldername(name))[1]=auth.uid()::text);

create policy "owners and admins read payment proof photos"
on storage.objects for select to authenticated
using(bucket_id='payment-proofs' and (
  (select public.is_active_admin())
  or exists(select 1 from public.payment_submissions p where p.evidence_path=name and p.customer_id=auth.uid())
  or exists(select 1 from public.store_payments p where p.payment_proof_path=name and p.customer_id=auth.uid())
  or exists(select 1 from public.booking_refunds r join public.bookings b on b.id=r.booking_id where r.external_reference=name and b.customer_id=auth.uid())
  or exists(select 1 from public.store_order_refunds r join public.store_orders o on o.id=r.order_id where r.external_reference=name and o.customer_id=auth.uid())
));

create or replace function public.submit_booking_payment(
  p_booking_id uuid,p_method text,p_reference text,p_evidence_path text,p_idempotency_key uuid
) returns public.payment_submissions language plpgsql security definer set search_path='' as $$
declare b public.bookings; result public.payment_submissions;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_evidence_path)),0) not between 1 and 500 then raise exception 'payment_proof_required'; end if;
  select * into result from public.payment_submissions where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status<>'approved_awaiting_payment' then raise exception 'booking_not_payable'; end if;
  if b.payment_deadline_at is not null and now()>b.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if p_method not in ('instapay','bank_transfer','vodafone_cash','mobile_wallet') then raise exception 'unsupported_payment_method'; end if;
  if p_evidence_path not like auth.uid()::text||'/booking/'||b.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
  insert into public.payment_submissions(booking_id,customer_id,payment_method,amount_piasters,transaction_reference,evidence_path,idempotency_key)
    values(b.id,auth.uid(),p_method,b.payable_total_piasters,null,p_evidence_path,p_idempotency_key) returning * into result;
  return result;
end; $$;
revoke all on function public.submit_booking_payment(uuid,text,text,text,uuid) from public,anon;
grant execute on function public.submit_booking_payment(uuid,text,text,text,uuid) to authenticated;

create or replace function public.submit_store_payment(p_order_id uuid,p_method text,p_reference text,p_idempotency_key uuid)
returns public.store_payments language plpgsql security definer set search_path='' as $$
declare o public.store_orders; m public.payment_method_settings; result public.store_payments;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_reference)),0) not between 1 and 500 then raise exception 'payment_proof_required'; end if;
  select * into result from public.store_payments where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into o from public.store_orders where id=p_order_id and customer_id=auth.uid() for update;
  if not found or o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;
  if o.payment_deadline_at is not null and now()>o.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if exists(select 1 from public.store_order_cancellations c where c.order_id=o.id and c.status='requested') then raise exception 'order_cancellation_review_pending'; end if;
  select * into m from public.payment_method_settings where method=p_method and is_enabled;
  if not found then raise exception 'payment_method_unavailable'; end if;
  if p_reference not like auth.uid()::text||'/store-order/'||o.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,idempotency_key)
    values(o.id,auth.uid(),p_method,o.payable_total_piasters,null,p_reference,p_idempotency_key) returning * into result;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details)
    values(o.id,o.status,o.status,auth.uid(),'customer','Payment proof photo submitted',jsonb_build_object('payment_id',result.id));
  return result;
end; $$;
revoke all on function public.submit_store_payment(uuid,text,text,uuid) from public,anon;
grant execute on function public.submit_store_payment(uuid,text,text,uuid) to authenticated;

-- Refund forms reuse their existing reference parameter to pass the uploaded image path.
create or replace function public.admin_complete_booking_cancellation(
  p_cancellation_id uuid,p_refund_piasters bigint,p_external_reference text,p_reason text
) returns public.booking_cancellations language plpgsql security definer set search_path='' as $$
declare c public.booking_cancellations; b public.bookings; paid bigint; already_refunded bigint; t public.trips; seats integer; remaining integer; cancel_list bigint; cancel_discount bigint; cancel_payable bigint; refund_total bigint;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_refund_piasters is null or p_refund_piasters<0 or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_refund_and_reason_required'; end if;
  if p_refund_piasters>0 and coalesce(char_length(trim(p_external_reference)),0) not between 1 and 500 then raise exception 'refund_proof_required'; end if;
  select * into c from public.booking_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into b from public.bookings where id=c.booking_id for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_status_changed'; end if;
  if p_refund_piasters>0 and p_external_reference not like auth.uid()::text||'/refund/'||c.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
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
    values(b.id,c.id,p_refund_piasters,case when p_refund_piasters>0 then trim(p_external_reference) else null end,trim(p_reason),auth.uid());
  refund_total:=already_refunded+p_refund_piasters;
  if paid>0 and refund_total>0 then
    update public.payment_submissions set status=case when refund_total>=paid then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end,
      decision_reason=concat_ws(E'\n',decision_reason,'Cancellation refund: '||trim(p_reason)) where booking_id=b.id and status in ('verified','partially_refunded','refunded');
  end if;
  update public.payment_submissions set status='rejected',verified_by=auth.uid(),verified_at=now(),decision_reason='Booking cancelled before payment verification.' where booking_id=b.id and status='submitted';
  update public.bookings set participant_count=remaining,list_total_piasters=list_total_piasters-cancel_list,discount_piasters=discount_piasters-cancel_discount,payable_total_piasters=payable_total_piasters-cancel_payable,status=case when remaining=0 then 'cancelled'::public.booking_status else b.status end,updated_at=now() where id=b.id;
  update public.booking_cancellations set status='completed',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  if remaining=0 then insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason,details) values(b.id,b.status,'cancelled',auth.uid(),'admin',trim(p_reason),jsonb_build_object('cancellation_id',c.id,'participant_ids',c.participant_ids,'refund_piasters',p_refund_piasters)); end if;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details) values(c.id,'completed',auth.uid(),'admin',trim(p_reason),jsonb_build_object('participant_ids',c.participant_ids,'participant_count',seats,'refund_piasters',p_refund_piasters,'remaining_participants',remaining,'original_payable_total_piasters',c.original_payable_total_piasters,'cancelled_payable_piasters',cancel_payable));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'booking_cancellation.complete','booking',b.id,trim(p_reason),jsonb_build_object('status',b.status,'participant_count',c.original_participant_count,'payable_total_piasters',c.original_payable_total_piasters),jsonb_build_object('status',case when remaining=0 then 'cancelled' else b.status::text end,'participants_cancelled',seats,'refund_piasters',p_refund_piasters,'remaining_participants',remaining));
  return c;
end; $$;
revoke all on function public.admin_complete_booking_cancellation(uuid,bigint,text,text) from public,anon;
grant execute on function public.admin_complete_booking_cancellation(uuid,bigint,text,text) to authenticated;

create or replace function public.admin_complete_store_order_cancellation(p_cancellation_id uuid,p_refund_piasters bigint,p_external_reference text,p_reason text)
returns public.store_order_cancellations language plpgsql security definer set search_path='' as $$
declare c public.store_order_cancellations; o public.store_orders; paid bigint; prior_refunds bigint; line public.store_order_items; v public.store_variants; unpaid boolean;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_refund_piasters is null or p_refund_piasters<0 or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_refund_and_reason_required'; end if;
  if p_refund_piasters>0 and coalesce(char_length(trim(p_external_reference)),0) not between 1 and 500 then raise exception 'refund_proof_required'; end if;
  select * into c from public.store_order_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into o from public.store_orders where id=c.order_id for update;
  if not found or o.status in ('shipped','delivered','cancelled') then raise exception 'order_status_changed'; end if;
  if p_refund_piasters>0 and p_external_reference not like auth.uid()::text||'/refund/'||c.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
  select coalesce(sum(amount_piasters),0) into paid from public.store_payments where order_id=o.id and status in ('verified','partially_refunded','refunded');
  select coalesce(sum(amount_piasters),0) into prior_refunds from public.store_order_refunds where order_id=o.id;
  if p_refund_piasters>paid-prior_refunds then raise exception 'refund_exceeds_verified_payments'; end if;
  unpaid:=o.status in ('requested','approved_awaiting_payment');
  for line in select * from public.store_order_items where order_id=o.id order by variant_id loop
    select * into v from public.store_variants where id=line.variant_id for update;
    if not found then raise exception 'order_inventory_missing'; end if;
    if unpaid then
      if v.reserved_quantity<line.quantity then raise exception 'reserved_inventory_inconsistent'; end if;
      update public.store_variants set reserved_quantity=reserved_quantity-line.quantity,updated_at=now() where id=v.id;
      insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,o.id,'reservation_released',-line.quantity,trim(p_reason),auth.uid());
    else
      update public.store_variants set stock_quantity=stock_quantity+line.quantity,updated_at=now() where id=v.id;
      insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,o.id,'restocked',line.quantity,'Pre-shipment cancellation: '||trim(p_reason),auth.uid());
    end if;
  end loop;
  insert into public.store_order_refunds(order_id,cancellation_id,amount_piasters,external_reference,reason,recorded_by) values(o.id,c.id,p_refund_piasters,case when p_refund_piasters>0 then trim(p_external_reference) else null end,trim(p_reason),auth.uid());
  if paid>0 and prior_refunds+p_refund_piasters>0 then update public.store_payments set status=case when prior_refunds+p_refund_piasters>=paid then 'refunded' else 'partially_refunded' end,decision_reason=concat_ws(E'\n',decision_reason,'Order cancellation refund: '||trim(p_reason)) where order_id=o.id and status in ('verified','partially_refunded','refunded'); end if;
  update public.store_payments set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),decision_reason='Order cancelled before payment verification.' where order_id=o.id and status='submitted';
  update public.store_orders set status='cancelled',updated_at=now() where id=o.id;
  update public.store_order_cancellations set status='completed',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  insert into public.store_order_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details) values(c.id,'completed',auth.uid(),'admin',trim(p_reason),jsonb_build_object('refund_piasters',p_refund_piasters));
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details) values(o.id,o.status,'cancelled',auth.uid(),'admin',trim(p_reason),jsonb_build_object('cancellation_id',c.id,'refund_piasters',p_refund_piasters));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_order_cancellation.complete','store_order',o.id,trim(p_reason),jsonb_build_object('cancellation_id',c.id,'refund_piasters',p_refund_piasters));
  return c;
end; $$;
revoke all on function public.admin_complete_store_order_cancellation(uuid,bigint,text,text) from public,anon;
grant execute on function public.admin_complete_store_order_cancellation(uuid,bigint,text,text) to authenticated;

-- Realtime inserts let the open website display native device notifications.
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='customer_notifications') then
    alter publication supabase_realtime add table public.customer_notifications;
  end if;
end $$;

commit;

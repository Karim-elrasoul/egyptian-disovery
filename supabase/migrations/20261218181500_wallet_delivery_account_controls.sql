begin;

alter table public.loyalty_settings add column if not exists wallet_piasters_per_point integer not null default 100 check(wallet_piasters_per_point between 0 and 100000);

create table public.customer_wallet_ledger(
 id uuid primary key default extensions.gen_random_uuid(),
 customer_id uuid not null references public.profiles(id) on delete restrict,
 amount_piasters bigint not null check(amount_piasters<>0),
 event_key text not null unique,
 reason text not null check(char_length(trim(reason))>=3),
 actor_id uuid references auth.users(id), created_at timestamptz not null default now()
);
create index customer_wallet_customer_idx on public.customer_wallet_ledger(customer_id,created_at desc);
alter table public.customer_wallet_ledger enable row level security;
create policy "Customers view own wallet" on public.customer_wallet_ledger for select to authenticated using(customer_id=auth.uid() or public.is_active_admin());
grant select on public.customer_wallet_ledger to authenticated;

create or replace function public.customer_wallet_balance()
returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(amount_piasters),0)::bigint from public.customer_wallet_ledger where customer_id=auth.uid();
$$;
revoke all on function public.customer_wallet_balance() from public,anon;
grant execute on function public.customer_wallet_balance() to authenticated;

create or replace function public.customer_redeem_loyalty(p_points integer,p_idempotency_key uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare available integer; rate integer; credit bigint; key text;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_points<1 or p_points>1000000 or p_idempotency_key is null then raise exception 'invalid_redemption'; end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 key:='loyalty-redemption:'||p_idempotency_key::text;
 if exists(select 1 from public.customer_wallet_ledger where event_key=key) then select amount_piasters into credit from public.customer_wallet_ledger where event_key=key; return credit; end if;
 select coalesce(sum(points),0) into available from public.loyalty_ledger where customer_id=auth.uid();
 select wallet_piasters_per_point into rate from public.loyalty_settings where singleton;
 if p_points>available then raise exception 'insufficient_loyalty_points'; end if;
 if coalesce(rate,0)<=0 then raise exception 'wallet_redemption_disabled'; end if;
 credit:=p_points::bigint*rate;
 insert into public.loyalty_ledger(customer_id,points,source_type,source_id,reason,actor_id)
 values(auth.uid(),-p_points,'manual_adjustment',extensions.gen_random_uuid(),'Redeemed for wallet credit',auth.uid());
 insert into public.customer_wallet_ledger(customer_id,amount_piasters,event_key,reason,actor_id)
 values(auth.uid(),credit,key,'Loyalty points redeemed',auth.uid());
 return credit;
end; $$;
revoke all on function public.customer_redeem_loyalty(integer,uuid) from public,anon;
grant execute on function public.customer_redeem_loyalty(integer,uuid) to authenticated;

create policy "Customers read wallet conversion rate" on public.loyalty_settings for select to authenticated using(true);
create or replace function public.admin_set_wallet_conversion(p_rate integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_rate not between 0 and 100000 or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'invalid_wallet_rate'; end if;
 update public.loyalty_settings set wallet_piasters_per_point=p_rate,updated_by=auth.uid(),updated_at=now() where singleton;
 insert into public.admin_audit_log(actor_id,action,entity_type,reason,after_data) values(auth.uid(),'wallet.conversion.update','loyalty_settings',trim(p_reason),jsonb_build_object('wallet_piasters_per_point',p_rate));
end; $$;
revoke all on function public.admin_set_wallet_conversion(integer,text) from public,anon;
grant execute on function public.admin_set_wallet_conversion(integer,text) to authenticated;

create or replace function public.customer_pay_booking_from_wallet(p_booking_id uuid,p_amount_piasters bigint,p_method text,p_evidence_path text,p_idempotency_key uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare b public.bookings; balance bigint; remaining bigint; payment_key uuid; existing public.payment_submissions;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_idempotency_key is null or p_amount_piasters<0 then raise exception 'invalid_wallet_payment'; end if;
 select * into existing from public.payment_submissions where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
 if found then return existing.amount_piasters; end if;
 if exists(select 1 from public.customer_wallet_ledger where event_key='booking-payment:'||p_idempotency_key::text) then return 0; end if;
 select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
 if not found or b.status<>'approved_awaiting_payment' then raise exception 'booking_not_payable'; end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 select coalesce(sum(amount_piasters),0) into balance from public.customer_wallet_ledger where customer_id=auth.uid();
 if p_amount_piasters>least(balance,b.payable_total_piasters) then raise exception 'wallet_amount_exceeds_balance_or_due'; end if;
 remaining:=b.payable_total_piasters-p_amount_piasters;
 if remaining>0 and (p_method not in ('instapay','bank_transfer','vodafone_cash','mobile_wallet') or coalesce(char_length(trim(p_evidence_path)),0)=0 or p_evidence_path not like auth.uid()::text||'/booking/'||b.id::text||'/%') then raise exception 'payment_proof_required'; end if;
 if remaining>0 and not exists(select 1 from public.payment_method_settings where scope='trips' and method=p_method and is_enabled) then raise exception 'payment_method_unavailable'; end if;
 if p_amount_piasters>0 then
  insert into public.payment_submissions(booking_id,customer_id,payment_method,amount_piasters,transaction_reference,evidence_path,status,verified_by,verified_at,idempotency_key)
  values(b.id,auth.uid(),'wallet',p_amount_piasters,null,null,'verified',auth.uid(),now(),extensions.gen_random_uuid());
  insert into public.customer_wallet_ledger(customer_id,amount_piasters,event_key,reason,actor_id)
  values(auth.uid(),-p_amount_piasters,'booking-payment:'||p_idempotency_key::text,'Wallet payment for booking '||b.reference,auth.uid());
 end if;
 if remaining>0 then
  payment_key:=p_idempotency_key;
  insert into public.payment_submissions(booking_id,customer_id,payment_method,amount_piasters,transaction_reference,evidence_path,idempotency_key)
  values(b.id,auth.uid(),p_method,remaining,null,p_evidence_path,payment_key);
 end if;
 if remaining=0 then
  update public.bookings set status='confirmed',updated_at=now() where id=b.id;
  insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason,details)
  values(b.id,b.status,'confirmed',auth.uid(),'customer','Paid using wallet',jsonb_build_object('wallet_amount_piasters',p_amount_piasters));
 end if;
 return remaining;
end; $$;
revoke all on function public.customer_pay_booking_from_wallet(uuid,bigint,text,text,uuid) from public,anon;
grant execute on function public.customer_pay_booking_from_wallet(uuid,bigint,text,text,uuid) to authenticated;

create or replace function public.admin_complete_booking_cancellation_to_wallet(p_cancellation_id uuid,p_refund_piasters bigint,p_reason text)
returns public.booking_cancellations language plpgsql security definer set search_path='' as $$
declare c public.booking_cancellations; b public.bookings; result public.booking_cancellations; paid bigint; already_refunded bigint;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 select * into c from public.booking_cancellations where id=p_cancellation_id;
 if not found then raise exception 'cancellation_not_found'; end if;
 select * into b from public.bookings where id=c.booking_id;
 select coalesce(sum(amount_piasters),0) into paid from public.payment_submissions where booking_id=b.id and status in ('verified','partially_refunded','refunded');
 select coalesce(sum(amount_piasters),0) into already_refunded from public.booking_refunds where booking_id=b.id;
 if p_refund_piasters<0 or p_refund_piasters>paid-already_refunded then raise exception 'refund_exceeds_verified_payments'; end if;
 result:=public.admin_complete_booking_cancellation(c.id,0,null,p_reason);
 if p_refund_piasters>0 then
  update public.booking_refunds set amount_piasters=p_refund_piasters,note=trim(p_reason) where cancellation_id=c.id;
  insert into public.customer_wallet_ledger(customer_id,amount_piasters,event_key,reason,actor_id)
  values(b.customer_id,p_refund_piasters,'booking-cancellation:'||c.id::text,trim(p_reason),auth.uid());
 end if;
 return result;
end; $$;
revoke all on function public.admin_complete_booking_cancellation_to_wallet(uuid,bigint,text) from public,anon;
grant execute on function public.admin_complete_booking_cancellation_to_wallet(uuid,bigint,text) to authenticated;

create table public.store_delivery_zones(id uuid primary key default extensions.gen_random_uuid(),name_en text not null,name_ar text not null,fee_piasters bigint not null check(fee_piasters>=0),is_active boolean not null default true,updated_by uuid references auth.users(id),updated_at timestamptz not null default now());
alter table public.store_delivery_zones enable row level security;
create policy "Public sees active store delivery zones" on public.store_delivery_zones for select using(is_active or public.is_active_admin());
grant select on public.store_delivery_zones to anon,authenticated;
alter table public.store_orders add column if not exists pickup_trip_id uuid references public.trips(id) on delete set null;

create or replace function public.apply_store_fulfillment_rules()
returns trigger language plpgsql security definer set search_path='' as $$
declare fee bigint; trip_id uuid;
begin
 if new.fulfillment_method='delivery' then
  if coalesce(new.delivery_address->>'zone_id','')='' then raise exception 'delivery_zone_required'; end if;
  select fee_piasters into fee from public.store_delivery_zones where id=(new.delivery_address->>'zone_id')::uuid and is_active;
  if not found then raise exception 'delivery_zone_unavailable'; end if;
  new.delivery_fee_piasters:=fee; new.payable_total_piasters:=new.items_total_piasters+fee;
  new.pickup_trip_id:=null;
 elsif new.fulfillment_method='pickup' then
  trip_id:=nullif(new.policy_versions->>'pickup_trip_id','')::uuid;
  if trip_id is null or not exists(select 1 from public.bookings b join public.trips t on t.id=b.trip_id where b.customer_id=new.customer_id and b.trip_id=trip_id and b.status='confirmed' and t.departure_at>now()) then raise exception 'upcoming_confirmed_trip_required_for_pickup'; end if;
  new.pickup_trip_id:=trip_id; new.delivery_fee_piasters:=0; new.payable_total_piasters:=new.items_total_piasters;
 end if;
 return new;
end; $$;
create trigger store_order_fulfillment_rules before insert or update of fulfillment_method,delivery_address,policy_versions,items_total_piasters,delivery_fee_piasters,payable_total_piasters on public.store_orders for each row execute function public.apply_store_fulfillment_rules();

create or replace function public.admin_save_store_delivery_zone(p_id uuid,p_name_en text,p_name_ar text,p_fee_piasters bigint,p_is_active boolean,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result_id uuid;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if coalesce(char_length(trim(p_name_en)),0)=0 or coalesce(char_length(trim(p_name_ar)),0)=0 or p_fee_piasters<0 then raise exception 'valid_zone_required'; end if;
 if p_id is null then insert into public.store_delivery_zones(name_en,name_ar,fee_piasters,is_active,updated_by) values(trim(p_name_en),trim(p_name_ar),p_fee_piasters,p_is_active,auth.uid()) returning id into result_id;
 else update public.store_delivery_zones set name_en=trim(p_name_en),name_ar=trim(p_name_ar),fee_piasters=p_fee_piasters,is_active=p_is_active,updated_by=auth.uid(),updated_at=now() where id=p_id returning id into result_id; if result_id is null then raise exception 'delivery_zone_not_found'; end if; end if;
 return result_id;
end; $$;
revoke all on function public.admin_save_store_delivery_zone(uuid,text,text,bigint,boolean,text) from public,anon;
grant execute on function public.admin_save_store_delivery_zone(uuid,text,text,bigint,boolean,text) to authenticated;

create or replace function public.place_store_order_with_wallet(
 p_items jsonb,p_fulfillment_method text,p_delivery_address jsonb,p_policy_versions jsonb,
 p_order_idempotency_key uuid,p_checkout_id uuid,p_payment_method text,p_payment_proof_path text,
 p_payment_idempotency_key uuid,p_wallet_amount_piasters bigint
) returns public.store_orders language plpgsql security definer set search_path='' as $$
declare balance bigint; o public.store_orders; paid_payment public.store_payments; method_to_use text; proof_to_use text; remaining bigint; key text;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_wallet_amount_piasters<0 then raise exception 'invalid_wallet_payment'; end if;
 select coalesce(sum(amount_piasters),0) into balance from public.customer_wallet_ledger where customer_id=auth.uid();
 if p_wallet_amount_piasters>balance then raise exception 'insufficient_wallet_balance'; end if;
 key:='store-wallet-payment:'||p_payment_idempotency_key::text;
 if p_wallet_amount_piasters>0 and exists(select 1 from public.customer_wallet_ledger where event_key=key) then
  select * into o from public.store_orders where customer_id=auth.uid() and idempotency_key=p_order_idempotency_key; return o;
 end if;
 if p_wallet_amount_piasters=0 or (p_wallet_amount_piasters>0 and p_payment_method in ('cash_on_pickup','cash_on_delivery')) then method_to_use:=p_payment_method;proof_to_use:=p_payment_proof_path;
 elsif p_wallet_amount_piasters<0 then raise exception 'invalid_wallet_payment';
 else
  select method into method_to_use from public.payment_method_settings where scope='store' and is_enabled and method in ('instapay','vodafone_cash') order by case method when 'instapay' then 0 else 1 end limit 1;
  if method_to_use is null then raise exception 'payment_method_unavailable'; end if;
  proof_to_use:=case when p_wallet_amount_piasters>=1 then coalesce(p_payment_proof_path,auth.uid()::text||'/store-order/'||p_checkout_id::text||'/wallet-payment') else p_payment_proof_path end;
 end if;
 o:=public.place_store_order_with_payment(p_items,p_fulfillment_method,p_delivery_address,p_policy_versions,p_order_idempotency_key,p_checkout_id,method_to_use,proof_to_use,p_payment_idempotency_key);
 remaining:=o.payable_total_piasters-p_wallet_amount_piasters;
 if remaining<0 then raise exception 'wallet_amount_exceeds_order_total'; end if;
 if p_wallet_amount_piasters>0 then
  select * into paid_payment from public.store_payments where customer_id=auth.uid() and idempotency_key=p_payment_idempotency_key for update;
  if remaining=0 then
   update public.store_payments set payment_method='wallet',amount_piasters=p_wallet_amount_piasters,transaction_reference=null,payment_proof_path=null,status='verified',decision_reason='Paid in full from customer wallet',reviewed_at=now() where id=paid_payment.id;
   update public.store_orders set status='paid',updated_at=now() where id=o.id;
  else update public.store_payments set amount_piasters=remaining where id=paid_payment.id;
  end if;
  insert into public.customer_wallet_ledger(customer_id,amount_piasters,event_key,reason,actor_id)
  values(auth.uid(),-p_wallet_amount_piasters,key,'Wallet payment for store order '||o.reference,auth.uid());
  if remaining>0 then
   insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,status,decision_reason,reviewed_at,idempotency_key)
   values(o.id,auth.uid(),'wallet',p_wallet_amount_piasters,null,'verified','Paid from customer wallet',now(),extensions.gen_random_uuid());
  end if;
 end if;
 return o;
end; $$;
revoke all on function public.place_store_order_with_wallet(jsonb,text,jsonb,jsonb,uuid,uuid,text,text,uuid,bigint) from public,anon;
grant execute on function public.place_store_order_with_wallet(jsonb,text,jsonb,jsonb,uuid,uuid,text,text,uuid,bigint) to authenticated;

create or replace function public.customer_pay_store_order_from_wallet(p_order_id uuid,p_amount_piasters bigint,p_method text,p_proof_path text,p_idempotency_key uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare o public.store_orders; balance bigint; remaining bigint; existing public.store_payments; key text;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_idempotency_key is null or p_amount_piasters<0 then raise exception 'invalid_wallet_payment'; end if;
 key:='store-order-wallet:'||p_idempotency_key::text;
 select * into existing from public.store_payments where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
 if found then return existing.amount_piasters; end if;
 if exists(select 1 from public.customer_wallet_ledger where event_key=key) then return 0; end if;
 select * into o from public.store_orders where id=p_order_id and customer_id=auth.uid() for update;
 if not found or o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;
 select coalesce(sum(amount_piasters),0) into balance from public.customer_wallet_ledger where customer_id=auth.uid();
 if p_amount_piasters>least(balance,o.payable_total_piasters) then raise exception 'wallet_amount_exceeds_balance_or_due'; end if;
 remaining:=o.payable_total_piasters-p_amount_piasters;
 if remaining>0 then
  if p_method not in ('instapay','vodafone_cash','cash_on_pickup','cash_on_delivery') then raise exception 'payment_method_unavailable'; end if;
  if (p_method='cash_on_pickup' and o.fulfillment_method<>'pickup') or (p_method='cash_on_delivery' and o.fulfillment_method<>'delivery') then raise exception 'payment_method_does_not_match_fulfillment'; end if;
  if p_method not like 'cash_%' and (coalesce(char_length(trim(p_proof_path)),0)=0 or p_proof_path not like auth.uid()::text||'/store-order/'||o.id::text||'/%') then raise exception 'payment_proof_required'; end if;
  if not exists(select 1 from public.payment_method_settings where scope='store' and method=p_method and is_enabled) then raise exception 'payment_method_unavailable'; end if;
 end if;
 if p_amount_piasters>0 then
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,status,decision_reason,reviewed_at,idempotency_key)
  values(o.id,auth.uid(),'wallet',p_amount_piasters,null,null,'verified','Paid from customer wallet',now(),extensions.gen_random_uuid());
  insert into public.customer_wallet_ledger(customer_id,amount_piasters,event_key,reason,actor_id)
  values(auth.uid(),-p_amount_piasters,key,'Wallet payment for store order '||o.reference,auth.uid());
 end if;
 if remaining>0 then
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,idempotency_key)
  values(o.id,auth.uid(),p_method,remaining,null,p_proof_path,p_idempotency_key);
 else update public.store_orders set status='paid',updated_at=now() where id=o.id;
 end if;
 return remaining;
end; $$;
revoke all on function public.customer_pay_store_order_from_wallet(uuid,bigint,text,text,uuid) from public,anon;
grant execute on function public.customer_pay_store_order_from_wallet(uuid,bigint,text,text,uuid) to authenticated;

create table public.account_deletion_requests(customer_id uuid primary key references public.profiles(id) on delete restrict,reason text,requested_at timestamptz not null default now(),resolved_at timestamptz,resolved_by uuid references auth.users(id));
alter table public.account_deletion_requests enable row level security;
create policy "Customers view own account deletion request" on public.account_deletion_requests for select to authenticated using(customer_id=auth.uid() or public.is_active_admin());
grant select on public.account_deletion_requests to authenticated;
create or replace function public.customer_request_account_deletion(p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
begin if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if; insert into public.account_deletion_requests(customer_id,reason) values(auth.uid(),nullif(trim(p_reason),'')) on conflict(customer_id) do update set requested_at=now(),resolved_at=null,resolved_by=null; end; $$;
revoke all on function public.customer_request_account_deletion(text) from public,anon;
grant execute on function public.customer_request_account_deletion(text) to authenticated;

commit;

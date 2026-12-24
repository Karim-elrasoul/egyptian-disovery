begin;

create or replace function public.notify_store_order_event()
returns trigger language plpgsql security definer set search_path=''
as $$
declare customer uuid; order_reference text; title jsonb; body jsonb; category text:='store_order';
begin
  if current_setting('app.store_checkout',true)='true' then return new; end if;
  if new.from_status is not distinct from new.to_status and new.to_status<>'requested' then return new; end if;
  select o.customer_id,o.reference into customer,order_reference from public.store_orders o where o.id=new.order_id;
  if customer is null then return new; end if;
  case new.to_status
    when 'requested' then title:='{"en":"Store order received","ar":"تم استلام طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is awaiting availability review.','ar','الطلب '||order_reference||' بانتظار مراجعة التوافر.');
    when 'approved_awaiting_payment' then title:='{"en":"Store order accepted","ar":"تم قبول طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is ready for manual payment. See the amount and deadline in your account.','ar','الطلب '||order_reference||' جاهز للدفع اليدوي. راجع المبلغ والموعد في حسابك.');category:='payment';
    when 'paid' then title:='{"en":"Store payment verified","ar":"تم التحقق من دفع المتجر"}'::jsonb;body:=jsonb_build_object('en','Payment for order '||order_reference||' was verified.','ar','تم التحقق من الدفع للطلب '||order_reference||'.');category:='payment';
    when 'processing' then title:='{"en":"Store order processing","ar":"طلب المتجر قيد التجهيز"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is being prepared.','ar','يجري تجهيز الطلب '||order_reference||'.');
    when 'ready_for_pickup' then title:='{"en":"Order ready for pickup","ar":"الطلب جاهز للاستلام"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is ready for pickup.','ar','الطلب '||order_reference||' جاهز للاستلام.');
    when 'shipped' then title:='{"en":"Store order shipped","ar":"تم شحن طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' was shipped. Check the tracking details in your account.','ar','تم شحن الطلب '||order_reference||'. راجع بيانات التتبع في حسابك.');
    when 'delivered' then title:='{"en":"Store order delivered","ar":"تم تسليم طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is marked delivered.','ar','تم تسجيل الطلب '||order_reference||' على أنه تم تسليمه.');
    when 'cancelled' then title:='{"en":"Store order cancelled","ar":"تم إلغاء طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' was cancelled. Review its refund history in your account.','ar','تم إلغاء الطلب '||order_reference||'. راجع سجل المبلغ المسترد في حسابك.');category:='cancellation';
    else return new;
  end case;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
    values(customer,category,title,body,'/account#store-order-'||new.order_id::text,'store_order',new.order_id,new.actor_id);
  return new;
end;
$$;

create or replace function public.place_store_order_with_payment(
  p_items jsonb,p_fulfillment_method text,p_delivery_address jsonb,p_policy_versions jsonb,
  p_order_idempotency_key uuid,p_checkout_id uuid,p_payment_method text,
  p_payment_proof_path text,p_payment_idempotency_key uuid
)
returns public.store_orders
language plpgsql
security definer
set search_path = ''
as $$
declare o public.store_orders; existing public.store_payments; previous_status text; cash_method boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_checkout_id is null or p_payment_idempotency_key is null then raise exception 'payment_idempotency_key_required'; end if;
  if p_fulfillment_method not in ('pickup','delivery') then raise exception 'invalid_fulfillment_method'; end if;
  if p_payment_method not in ('instapay','vodafone_cash','cash_on_pickup','cash_on_delivery') then raise exception 'unsupported_payment_method'; end if;
  if (p_payment_method='cash_on_pickup' and p_fulfillment_method<>'pickup')
     or (p_payment_method='cash_on_delivery' and p_fulfillment_method<>'delivery') then raise exception 'payment_method_does_not_match_fulfillment'; end if;
  cash_method:=p_payment_method in ('cash_on_pickup','cash_on_delivery');
  if cash_method then
    if nullif(trim(p_payment_proof_path),'') is not null then raise exception 'cash_payment_does_not_use_proof'; end if;
  elsif coalesce(char_length(trim(p_payment_proof_path)),0) not between 1 and 500
     or p_payment_proof_path not like auth.uid()::text||'/store-order/'||p_checkout_id::text||'/%' then raise exception 'invalid_payment_proof'; end if;
  if not exists(select 1 from public.payment_method_settings m where m.scope='store' and m.method=p_payment_method and m.is_enabled) then raise exception 'payment_method_unavailable'; end if;

  perform set_config('app.store_checkout','true',true);
  o:=public.create_store_order(p_items,p_fulfillment_method,p_delivery_address,p_policy_versions,p_order_idempotency_key);
  select * into existing from public.store_payments where customer_id=auth.uid() and idempotency_key=p_payment_idempotency_key;
  if found then
    if existing.order_id<>o.id then raise exception 'payment_key_already_used'; end if;
    perform set_config('app.store_checkout','false',true);
    return o;
  end if;
  previous_status:=o.status::text;
  if o.status='requested' then
    update public.store_orders set status='approved_awaiting_payment',updated_at=now() where id=o.id returning * into o;
  elsif o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;

  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,idempotency_key)
    values(o.id,auth.uid(),p_payment_method,o.payable_total_piasters,null,p_payment_proof_path,p_payment_idempotency_key);
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details)
    values(o.id,previous_status,'approved_awaiting_payment',auth.uid(),'system','Order placed with payment selection',jsonb_build_object('payment_method',p_payment_method,'payment_proof_submitted',not cash_method));
  perform set_config('app.store_checkout','false',true);
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
    values(auth.uid(),'store_order','{"en":"Store order confirmed","ar":"تم تأكيد طلب المتجر"}'::jsonb,
      jsonb_build_object(
        'en','Order '||o.reference||' is confirmed. '||case when cash_method then 'Pay by cash when you receive it.' else 'Your payment proof has been submitted for review.' end,
        'ar','تم تأكيد الطلب '||o.reference||'. '||case when cash_method then 'ادفع نقداً عند استلام الطلب.' else 'تم إرسال إثبات الدفع للمراجعة.' end
      ),'/account#store-order-'||o.id::text,'store_order',o.id,auth.uid());
  return o;
end;
$$;
revoke all on function public.place_store_order_with_payment(jsonb,text,jsonb,jsonb,uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.place_store_order_with_payment(jsonb,text,jsonb,jsonb,uuid,uuid,text,text,uuid) to authenticated;

commit;

begin;

alter table public.payment_method_settings
  drop constraint if exists payment_method_settings_method_check;
alter table public.payment_method_settings
  add constraint payment_method_settings_method_check check (
    method in ('instapay','bank_transfer','vodafone_cash','mobile_wallet','cash_on_pickup','cash_on_delivery')
  );

update public.payment_method_settings
set is_enabled = false, updated_at = now()
where (scope = 'trips' and method = 'mobile_wallet')
   or (scope = 'store' and method in ('bank_transfer','mobile_wallet'));

insert into public.payment_method_settings(
  scope,method,account_name_en,account_name_ar,destination_identifier,
  instructions_en,instructions_ar,is_enabled,updated_at
)
values
  (
    'store','cash_on_pickup','Cash on trip pickup','الدفع نقداً عند نقطة استلام الرحلة',
    'Pay when collecting your trip-pickup order',
    'Pay the order total in cash when collecting it at the trip pickup point. The order will be marked paid after the agency confirms receipt.',
    'ادفع إجمالي الطلب نقداً عند استلامه من نقطة التجمع للرحلة. سيتم تأكيد الدفع بعد استلام الوكالة للمبلغ.',
    true,now()
  ),
  (
    'trips','bank_transfer','CIB bank deposit or transfer','إيداع أو تحويل بنكي عبر CIB',
    'Request bank details from the agency',
    'Contact the agency first for the current CIB account details and availability. After receiving the details, make the deposit or transfer and upload a photo of the receipt.',
    'تواصل مع الوكالة أولاً لمعرفة بيانات حساب CIB الحالية وتأكيد توفر الأماكن. بعد استلام البيانات، أجرِ الإيداع أو التحويل وارفع صورة الإيصال.',
    true,now()
  ),
  (
    'store','cash_on_delivery','Cash on delivery','الدفع نقداً عند الاستلام',
    'Pay the courier when your order is delivered',
    'Pay the order total in cash to the courier when your order is delivered. The order will be marked paid after the agency confirms receipt.',
    'ادفع إجمالي الطلب نقداً لمندوب التوصيل عند استلام الطلب. سيتم تأكيد الدفع بعد استلام الوكالة للمبلغ.',
    true,now()
  )
on conflict (scope,method) do update set
  account_name_en=excluded.account_name_en,
  account_name_ar=excluded.account_name_ar,
  destination_identifier=excluded.destination_identifier,
  instructions_en=excluded.instructions_en,
  instructions_ar=excluded.instructions_ar,
  is_enabled=true,
  updated_at=excluded.updated_at;

create or replace function public.admin_save_payment_method(
  p_scope text,p_method text,p_account_name_en text,p_account_name_ar text,
  p_identifier text,p_instructions_en text,p_instructions_ar text,p_is_enabled boolean,p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare result_id uuid; before_row jsonb; after_row jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_scope is null or p_scope not in ('trips','store') then raise exception 'unsupported_payment_scope'; end if;
  if p_scope='trips' and p_method not in ('instapay','bank_transfer','vodafone_cash') then raise exception 'unsupported_payment_method'; end if;
  if p_scope='store' and p_method not in ('instapay','vodafone_cash','cash_on_pickup','cash_on_delivery') then raise exception 'unsupported_payment_method'; end if;
  if coalesce(char_length(trim(p_account_name_en)),0)=0 or coalesce(char_length(trim(p_account_name_ar)),0)=0
    or coalesce(char_length(trim(p_identifier)),0)=0 or coalesce(char_length(trim(p_instructions_en)),0)=0
    or coalesce(char_length(trim(p_instructions_ar)),0)=0 then
    raise exception 'bilingual_payment_instructions_required';
  end if;
  select to_jsonb(m) into before_row from public.payment_method_settings as m where m.scope=p_scope and m.method=p_method for update;
  if before_row is not null and coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'change_reason_required'; end if;
  insert into public.payment_method_settings(scope,method,account_name_en,account_name_ar,destination_identifier,instructions_en,instructions_ar,is_enabled,updated_by,updated_at)
  values(p_scope,p_method,trim(p_account_name_en),trim(p_account_name_ar),trim(p_identifier),p_instructions_en,p_instructions_ar,p_is_enabled,auth.uid(),now())
  on conflict(scope,method) do update set account_name_en=excluded.account_name_en,account_name_ar=excluded.account_name_ar,
    destination_identifier=excluded.destination_identifier,instructions_en=excluded.instructions_en,instructions_ar=excluded.instructions_ar,
    is_enabled=excluded.is_enabled,updated_by=excluded.updated_by,updated_at=excluded.updated_at
  returning id into result_id;
  select to_jsonb(m) into after_row from public.payment_method_settings as m where m.id=result_id;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
  values(auth.uid(),case when before_row is null then 'payment_method.create' else 'payment_method.update' end,'payment_method',result_id,nullif(trim(p_reason),''),before_row,after_row);
  return result_id;
end;
$$;
revoke all on function public.admin_save_payment_method(text,text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.admin_save_payment_method(text,text,text,text,text,text,text,boolean,text) to authenticated;

create or replace function public.submit_booking_payment(
  p_booking_id uuid,p_method text,p_reference text,p_evidence_path text,p_idempotency_key uuid
)
returns public.payment_submissions
language plpgsql
security definer
set search_path = ''
as $$
declare b public.bookings; result public.payment_submissions;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_evidence_path)),0) not between 1 and 500 then raise exception 'payment_proof_required'; end if;
  select * into result from public.payment_submissions where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status<>'approved_awaiting_payment' then raise exception 'booking_not_payable'; end if;
  if b.payment_deadline_at is not null and now()>b.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if p_method not in ('instapay','bank_transfer','vodafone_cash') then raise exception 'unsupported_payment_method'; end if;
  if not exists(select 1 from public.payment_method_settings as m where m.scope='trips' and m.method=p_method and m.is_enabled) then
    raise exception 'payment_method_unavailable';
  end if;
  if p_evidence_path not like auth.uid()::text||'/booking/'||b.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
  insert into public.payment_submissions(booking_id,customer_id,payment_method,amount_piasters,transaction_reference,evidence_path,idempotency_key)
  values(b.id,auth.uid(),p_method,b.payable_total_piasters,null,p_evidence_path,p_idempotency_key) returning * into result;
  return result;
end;
$$;
revoke all on function public.submit_booking_payment(uuid,text,text,text,uuid) from public,anon;
grant execute on function public.submit_booking_payment(uuid,text,text,text,uuid) to authenticated;

create or replace function public.submit_store_payment(p_order_id uuid,p_method text,p_reference text,p_idempotency_key uuid)
returns public.store_payments
language plpgsql
security definer
set search_path = ''
as $$
declare o public.store_orders; result public.store_payments; cash_method boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null then raise exception 'payment_idempotency_key_required'; end if;
  select * into result from public.store_payments where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into o from public.store_orders where id=p_order_id and customer_id=auth.uid() for update;
  if not found or o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;
  if o.payment_deadline_at is not null and now()>o.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if exists(select 1 from public.store_order_cancellations as c where c.order_id=o.id and c.status='requested') then raise exception 'order_cancellation_review_pending'; end if;
  if p_method not in ('instapay','vodafone_cash','cash_on_pickup','cash_on_delivery') then raise exception 'unsupported_payment_method'; end if;
  if (p_method='cash_on_pickup' and o.fulfillment_method<>'pickup')
    or (p_method='cash_on_delivery' and o.fulfillment_method<>'delivery') then
    raise exception 'payment_method_does_not_match_fulfillment';
  end if;
  cash_method := p_method in ('cash_on_pickup','cash_on_delivery');
  if not exists(select 1 from public.payment_method_settings as m where m.scope='store' and m.method=p_method and m.is_enabled) then
    raise exception 'payment_method_unavailable';
  end if;
  if cash_method then
    if nullif(trim(p_reference),'') is not null then raise exception 'cash_payment_does_not_use_proof'; end if;
  else
    if coalesce(char_length(trim(p_reference)),0) not between 1 and 500 then raise exception 'payment_proof_required'; end if;
    if p_reference not like auth.uid()::text||'/store-order/'||o.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
  end if;
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,idempotency_key)
  values(o.id,auth.uid(),p_method,o.payable_total_piasters,null,p_reference,p_idempotency_key) returning * into result;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details)
  values(o.id,o.status,o.status,auth.uid(),'customer',case when cash_method then 'Cash payment selected' else 'Payment proof photo submitted' end,jsonb_build_object('payment_id',result.id,'payment_method',p_method));
  return result;
end;
$$;
revoke all on function public.submit_store_payment(uuid,text,text,uuid) from public,anon;
grant execute on function public.submit_store_payment(uuid,text,text,uuid) to authenticated;

commit;

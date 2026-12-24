begin;

alter table public.payment_method_settings
  add column scope text not null default 'trips' check (scope in ('trips', 'store'));

alter table public.payment_method_settings
  drop constraint if exists payment_method_settings_method_key;
alter table public.payment_method_settings
  add constraint payment_method_settings_scope_method_key unique (scope, method);

-- Seed an independent store copy of current methods so existing payment options stay available.
insert into public.payment_method_settings(
  scope, method, account_name_en, account_name_ar, destination_identifier,
  instructions_en, instructions_ar, is_enabled, updated_by, updated_at
)
select
  'store', method, account_name_en, account_name_ar, destination_identifier,
  instructions_en, instructions_ar, is_enabled, updated_by, updated_at
from public.payment_method_settings as trip_method
where trip_method.scope = 'trips'
on conflict (scope, method) do nothing;

drop function if exists public.admin_save_payment_method(text,text,text,text,text,text,boolean,text);
create function public.admin_save_payment_method(
  p_scope text,
  p_method text,
  p_account_name_en text,
  p_account_name_ar text,
  p_identifier text,
  p_instructions_en text,
  p_instructions_ar text,
  p_is_enabled boolean,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result_id uuid;
  before_row jsonb;
  after_row jsonb;
begin
  if not public.is_active_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_scope is null or p_scope not in ('trips', 'store') then
    raise exception 'unsupported_payment_scope';
  end if;
  if p_method not in ('instapay','bank_transfer','vodafone_cash','mobile_wallet') then
    raise exception 'unsupported_payment_method';
  end if;
  if coalesce(char_length(trim(p_account_name_en)),0)=0
    or coalesce(char_length(trim(p_account_name_ar)),0)=0
    or coalesce(char_length(trim(p_identifier)),0)=0
    or coalesce(char_length(trim(p_instructions_en)),0)=0
    or coalesce(char_length(trim(p_instructions_ar)),0)=0 then
    raise exception 'bilingual_payment_instructions_required';
  end if;

  select to_jsonb(m) into before_row
  from public.payment_method_settings as m
  where m.scope = p_scope and m.method = p_method
  for update;
  if before_row is not null and coalesce(char_length(trim(p_reason)),0)<3 then
    raise exception 'change_reason_required';
  end if;

  insert into public.payment_method_settings(
    scope,method,account_name_en,account_name_ar,destination_identifier,
    instructions_en,instructions_ar,is_enabled,updated_by,updated_at
  ) values (
    p_scope,p_method,trim(p_account_name_en),trim(p_account_name_ar),trim(p_identifier),
    p_instructions_en,p_instructions_ar,p_is_enabled,auth.uid(),now()
  ) on conflict(scope,method) do update set
    account_name_en=excluded.account_name_en,
    account_name_ar=excluded.account_name_ar,
    destination_identifier=excluded.destination_identifier,
    instructions_en=excluded.instructions_en,
    instructions_ar=excluded.instructions_ar,
    is_enabled=excluded.is_enabled,
    updated_by=excluded.updated_by,
    updated_at=excluded.updated_at
  returning id into result_id;

  select to_jsonb(m) into after_row
  from public.payment_method_settings as m where m.id=result_id;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
  values(
    auth.uid(),
    case when before_row is null then 'payment_method.create' else 'payment_method.update' end,
    'payment_method',result_id,nullif(trim(p_reason),''),before_row,after_row
  );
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
declare
  b public.bookings;
  result public.payment_submissions;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_evidence_path)),0) not between 1 and 500 then
    raise exception 'payment_proof_required';
  end if;
  select * into result from public.payment_submissions
  where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status<>'approved_awaiting_payment' then raise exception 'booking_not_payable'; end if;
  if b.payment_deadline_at is not null and now()>b.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if p_method not in ('instapay','bank_transfer','vodafone_cash','mobile_wallet') then raise exception 'unsupported_payment_method'; end if;
  if not exists (
    select 1 from public.payment_method_settings as method_setting
    where method_setting.scope='trips' and method_setting.method=p_method and method_setting.is_enabled
  ) then raise exception 'payment_method_unavailable'; end if;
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
declare
  o public.store_orders;
  result public.store_payments;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_reference)),0) not between 1 and 500 then
    raise exception 'payment_proof_required';
  end if;
  select * into result from public.store_payments
  where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into o from public.store_orders where id=p_order_id and customer_id=auth.uid() for update;
  if not found or o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;
  if o.payment_deadline_at is not null and now()>o.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  if exists(select 1 from public.store_order_cancellations as c where c.order_id=o.id and c.status='requested') then
    raise exception 'order_cancellation_review_pending';
  end if;
  if not exists (
    select 1 from public.payment_method_settings as method_setting
    where method_setting.scope='store' and method_setting.method=p_method and method_setting.is_enabled
  ) then raise exception 'payment_method_unavailable'; end if;
  if p_reference not like auth.uid()::text||'/store-order/'||o.id::text||'/%' then raise exception 'invalid_evidence_path'; end if;
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,payment_proof_path,idempotency_key)
  values(o.id,auth.uid(),p_method,o.payable_total_piasters,null,p_reference,p_idempotency_key) returning * into result;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details)
  values(o.id,o.status,o.status,auth.uid(),'customer','Payment proof photo submitted',jsonb_build_object('payment_id',result.id));
  return result;
end;
$$;
revoke all on function public.submit_store_payment(uuid,text,text,uuid) from public,anon;
grant execute on function public.submit_store_payment(uuid,text,text,uuid) to authenticated;

commit;

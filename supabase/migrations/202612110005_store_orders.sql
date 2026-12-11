begin;

create table public.store_products (
  id uuid primary key default extensions.gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name_en text not null,
  name_ar text not null,
  description_en text not null default '',
  description_ar text not null default '',
  category text,
  brand text,
  image_url text,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index store_products_public_idx on public.store_products(category,created_at desc) where status='published';

create table public.store_variants (
  id uuid primary key default extensions.gen_random_uuid(),
  product_id uuid not null references public.store_products(id) on delete restrict,
  sku text not null unique,
  label_en text not null default 'Standard',
  label_ar text not null default 'أساسي',
  attributes jsonb not null default '{}'::jsonb,
  price_piasters bigint not null check (price_piasters>=0),
  stock_quantity integer not null default 0 check (stock_quantity>=0),
  reserved_quantity integer not null default 0 check (reserved_quantity between 0 and stock_quantity),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index store_variants_product_idx on public.store_variants(product_id,is_active);

create view public.store_variant_availability as
  select v.id as variant_id,v.product_id,(v.stock_quantity>v.reserved_quantity) as is_available
  from public.store_variants v join public.store_products p on p.id=v.product_id
  where v.is_active and p.status='published';
revoke all on public.store_variant_availability from public;
grant select on public.store_variant_availability to anon,authenticated;

create table public.store_settings (
  id boolean primary key default true check(id),
  pickup_enabled boolean not null default true,
  delivery_enabled boolean not null default false,
  delivery_fee_piasters bigint not null default 0 check(delivery_fee_piasters>=0),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.store_settings(id) values(true);

create table public.store_orders (
  id uuid primary key default extensions.gen_random_uuid(),
  reference text not null unique default upper(encode(extensions.gen_random_bytes(6),'hex')),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'requested' check(status in ('requested','approved_awaiting_payment','paid','processing','ready_for_pickup','shipped','delivered','cancelled')),
  fulfillment_method text not null check(fulfillment_method in ('pickup','delivery')),
  delivery_address jsonb,
  delivery_fee_piasters bigint not null default 0 check(delivery_fee_piasters>=0),
  items_total_piasters bigint not null default 0 check(items_total_piasters>=0),
  payable_total_piasters bigint not null default 0 check(payable_total_piasters=items_total_piasters+delivery_fee_piasters),
  payment_deadline_at timestamptz,
  tracking_reference text,
  policy_versions jsonb not null,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(customer_id,idempotency_key),
  check((fulfillment_method='pickup' and delivery_address is null) or (fulfillment_method='delivery' and jsonb_typeof(delivery_address)='object'))
);
create index store_orders_customer_idx on public.store_orders(customer_id,created_at desc);
create index store_orders_status_idx on public.store_orders(status,created_at desc);

create table public.store_order_items (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete restrict,
  product_id uuid not null references public.store_products(id) on delete restrict,
  variant_id uuid not null references public.store_variants(id) on delete restrict,
  product_name_snapshot jsonb not null,
  variant_label_snapshot jsonb not null,
  sku_snapshot text not null,
  unit_price_piasters bigint not null check(unit_price_piasters>=0),
  quantity integer not null check(quantity between 1 and 99),
  line_total_piasters bigint not null check(line_total_piasters=unit_price_piasters*quantity)
);
create index store_order_items_order_idx on public.store_order_items(order_id);

create table public.store_order_policy_acceptances (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete restrict,
  policy_slug text not null references public.legal_policies(slug) on delete restrict,
  policy_version text not null,
  title_snapshot jsonb not null,
  body_snapshot jsonb not null,
  accepted_at timestamptz not null default now(),
  unique(order_id,policy_slug)
);

create table public.store_payments (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  payment_method text not null,
  amount_piasters bigint not null check(amount_piasters>0),
  transaction_reference text not null check(char_length(trim(transaction_reference)) between 1 and 180),
  status text not null default 'submitted' check(status in ('submitted','verified','rejected','partially_refunded','refunded')),
  decision_reason text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  unique(customer_id,idempotency_key)
);

create table public.store_order_events (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete restrict,
  from_status text,
  to_status text not null,
  actor_id uuid references auth.users(id),
  actor_kind text not null check(actor_kind in ('customer','admin','system')),
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.store_order_cancellations (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  customer_reason text not null check(char_length(trim(customer_reason)) between 3 and 1000),
  status text not null default 'requested' check(status in ('requested','declined','completed')),
  decision_reason text,
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index store_order_one_open_cancellation on public.store_order_cancellations(order_id) where status='requested';

create table public.store_order_refunds (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete restrict,
  cancellation_id uuid not null unique references public.store_order_cancellations(id) on delete restrict,
  amount_piasters bigint not null check(amount_piasters>=0),
  external_reference text,
  reason text not null check(char_length(trim(reason))>=3),
  recorded_by uuid not null references auth.users(id),
  refunded_at timestamptz not null default now(),
  check(amount_piasters=0 or coalesce(char_length(trim(external_reference)),0) between 1 and 180)
);

create table public.store_order_cancellation_events (
  id uuid primary key default extensions.gen_random_uuid(),
  cancellation_id uuid not null references public.store_order_cancellations(id) on delete restrict,
  event_key text not null check(event_key in ('requested','declined','completed')),
  actor_id uuid references auth.users(id),
  actor_kind text not null check(actor_kind in ('customer','admin','system')),
  reason text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.inventory_movements (
  id uuid primary key default extensions.gen_random_uuid(),
  variant_id uuid not null references public.store_variants(id) on delete restrict,
  order_id uuid references public.store_orders(id) on delete restrict,
  movement_type text not null check(movement_type in ('reserved','sale','reservation_released','adjustment','return_received','restocked','damaged')),
  quantity integer not null check(quantity<>0),
  reason text not null,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index inventory_movements_variant_idx on public.inventory_movements(variant_id,created_at desc);

create or replace function public.create_store_order(p_items jsonb,p_fulfillment_method text,p_delivery_address jsonb,p_policy_versions jsonb,p_idempotency_key uuid)
returns public.store_orders language plpgsql security definer set search_path='' as $$
declare existing public.store_orders; o public.store_orders; item jsonb; v public.store_variants; p public.store_products; q integer; line_total bigint; total bigint:=0; delivery_fee bigint:=0; s public.store_settings; duplicate_count integer; policy_count integer;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'invalid_order'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) x where coalesce(x->>'quantity','') !~ '^[1-9][0-9]?$' or coalesce(x->>'variant_id','') !~* '^[0-9a-f-]{36}$') then raise exception 'invalid_order_item'; end if;
  select count(*) into duplicate_count from (select value->>'variant_id' from jsonb_array_elements(p_items) group by value->>'variant_id' having count(*)>1) d;
  if duplicate_count>0 then raise exception 'duplicate_order_variants'; end if;
  if jsonb_typeof(p_policy_versions)<>'object' then raise exception 'current_store_policies_required'; end if;
  select count(*) into policy_count from public.legal_policies where slug in ('terms-and-conditions','store-returns') and is_published and version=p_policy_versions->>slug;
  if policy_count<>2 then raise exception 'current_store_policies_required'; end if;
  select * into existing from public.store_orders where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return existing; end if;
  select * into s from public.store_settings where id=true;
  if p_fulfillment_method='pickup' and not s.pickup_enabled then raise exception 'pickup_unavailable'; end if;
  if p_fulfillment_method='delivery' then
    if not s.delivery_enabled then raise exception 'delivery_unavailable'; end if;
    if jsonb_typeof(p_delivery_address)<>'object' or coalesce(char_length(trim(p_delivery_address->>'recipient_name')),0) not between 1 and 160 or coalesce(char_length(trim(p_delivery_address->>'phone')),0) not between 5 and 40 or coalesce(char_length(trim(p_delivery_address->>'address')),0) not between 5 and 1000 then raise exception 'complete_delivery_address_required'; end if;
    delivery_fee:=s.delivery_fee_piasters;
  elsif p_fulfillment_method<>'pickup' then raise exception 'invalid_fulfillment_method'; end if;
  insert into public.store_orders(customer_id,fulfillment_method,delivery_address,delivery_fee_piasters,policy_versions,idempotency_key)
    values(auth.uid(),p_fulfillment_method,p_delivery_address,delivery_fee,p_policy_versions,p_idempotency_key) on conflict(customer_id,idempotency_key) do nothing returning * into o;
  if not found then select * into existing from public.store_orders where customer_id=auth.uid() and idempotency_key=p_idempotency_key; return existing; end if;
  insert into public.store_order_policy_acceptances(order_id,policy_slug,policy_version,title_snapshot,body_snapshot)
    select o.id,p.slug,p.version,jsonb_build_object('en',p.title_en,'ar',p.title_ar),jsonb_build_object('en',p.body_en,'ar',p.body_ar)
    from public.legal_policies p where p.slug in ('terms-and-conditions','store-returns') and p.is_published;
  for item in select value from jsonb_array_elements(p_items) order by value->>'variant_id' loop
    q:=(item->>'quantity')::integer;
    select * into v from public.store_variants where id=(item->>'variant_id')::uuid and is_active for update;
    if not found then raise exception 'variant_unavailable'; end if;
    if v.stock_quantity-v.reserved_quantity<q then raise exception 'insufficient_stock'; end if;
    select * into p from public.store_products where id=v.product_id and status='published';
    if not found then raise exception 'product_unavailable'; end if;
    line_total:=v.price_piasters*q; total:=total+line_total;
    insert into public.store_order_items(order_id,product_id,variant_id,product_name_snapshot,variant_label_snapshot,sku_snapshot,unit_price_piasters,quantity,line_total_piasters)
      values(o.id,p.id,v.id,jsonb_build_object('en',p.name_en,'ar',p.name_ar),jsonb_build_object('en',v.label_en,'ar',v.label_ar),v.sku,v.price_piasters,q,line_total);
    update public.store_variants set reserved_quantity=reserved_quantity+q,updated_at=now() where id=v.id;
    insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,o.id,'reserved',q,'Customer checkout reservation',auth.uid());
  end loop;
  update public.store_orders set items_total_piasters=total,payable_total_piasters=total+delivery_fee,updated_at=now() where id=o.id returning * into o;
  insert into public.store_order_events(order_id,to_status,actor_id,actor_kind,reason,details) values(o.id,'requested',auth.uid(),'customer','Order submitted',jsonb_build_object('items',jsonb_array_length(p_items),'stock_reserved',true));
  return o;
end;
$$;
revoke all on function public.create_store_order(jsonb,text,jsonb,jsonb,uuid) from public,anon;
grant execute on function public.create_store_order(jsonb,text,jsonb,jsonb,uuid) to authenticated;

create or replace function public.submit_store_payment(p_order_id uuid,p_method text,p_reference text,p_idempotency_key uuid)
returns public.store_payments language plpgsql security definer set search_path='' as $$
declare o public.store_orders; m public.payment_method_settings; result public.store_payments;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_idempotency_key is null or coalesce(char_length(trim(p_reference)),0) not between 1 and 180 then raise exception 'payment_reference_required'; end if;
  select * into result from public.store_payments where customer_id=auth.uid() and idempotency_key=p_idempotency_key;
  if found then return result; end if;
  select * into o from public.store_orders where id=p_order_id and customer_id=auth.uid() for update;
  if not found or o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;
  if o.payment_deadline_at is not null and now()>o.payment_deadline_at then raise exception 'payment_deadline_passed'; end if;
  select * into m from public.payment_method_settings where method=p_method and is_enabled;
  if not found then raise exception 'payment_method_unavailable'; end if;
  insert into public.store_payments(order_id,customer_id,payment_method,amount_piasters,transaction_reference,idempotency_key)
    values(o.id,auth.uid(),p_method,o.payable_total_piasters,trim(p_reference),p_idempotency_key) returning * into result;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details)
    values(o.id,o.status,o.status,auth.uid(),'customer','Payment details submitted',jsonb_build_object('payment_id',result.id));
  return result;
end;
$$;
revoke all on function public.submit_store_payment(uuid,text,text,uuid) from public,anon;
grant execute on function public.submit_store_payment(uuid,text,text,uuid) to authenticated;

create or replace function public.prevent_store_payment_during_cancellation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.store_order_cancellations c where c.order_id=new.order_id and c.status='requested') then raise exception 'order_cancellation_review_pending'; end if;
  return new;
end;
$$;
revoke all on function public.prevent_store_payment_during_cancellation() from public,anon,authenticated;
create trigger prevent_store_payment_during_cancellation before insert on public.store_payments for each row execute function public.prevent_store_payment_during_cancellation();

create or replace function public.request_store_order_cancellation(p_order_id uuid,p_reason text)
returns public.store_order_cancellations language plpgsql security definer set search_path='' as $$
declare o public.store_orders; c public.store_order_cancellations;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0) not between 3 and 1000 then raise exception 'cancellation_reason_required'; end if;
  select * into o from public.store_orders where id=p_order_id and customer_id=auth.uid() for update;
  if not found or o.status not in ('requested','approved_awaiting_payment','paid','processing','ready_for_pickup') then raise exception 'order_not_cancellable'; end if;
  insert into public.store_order_cancellations(order_id,customer_id,customer_reason) values(o.id,auth.uid(),trim(p_reason)) returning * into c;
  insert into public.store_order_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason) values(c.id,'requested',auth.uid(),'customer',trim(p_reason));
  return c;
end;
$$;
revoke all on function public.request_store_order_cancellation(uuid,text) from public,anon;
grant execute on function public.request_store_order_cancellation(uuid,text) to authenticated;

create or replace function public.admin_decline_store_order_cancellation(p_cancellation_id uuid,p_reason text)
returns public.store_order_cancellations language plpgsql security definer set search_path='' as $$
declare c public.store_order_cancellations; o public.store_orders;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'decision_reason_required'; end if;
  select * into c from public.store_order_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into o from public.store_orders where id=c.order_id for update;
  if not found or o.status in ('shipped','delivered','cancelled') then raise exception 'order_status_changed'; end if;
  update public.store_order_cancellations set status='declined',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  insert into public.store_order_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason) values(c.id,'declined',auth.uid(),'admin',trim(p_reason));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_order_cancellation.decline','store_order',o.id,trim(p_reason),jsonb_build_object('cancellation_id',c.id));
  return c;
end;
$$;
revoke all on function public.admin_decline_store_order_cancellation(uuid,text) from public,anon;
grant execute on function public.admin_decline_store_order_cancellation(uuid,text) to authenticated;

create or replace function public.admin_complete_store_order_cancellation(p_cancellation_id uuid,p_refund_piasters bigint,p_external_reference text,p_reason text)
returns public.store_order_cancellations language plpgsql security definer set search_path='' as $$
declare c public.store_order_cancellations; o public.store_orders; paid bigint; prior_refunds bigint; line public.store_order_items; v public.store_variants; unpaid boolean;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_refund_piasters is null or p_refund_piasters<0 or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_refund_and_reason_required'; end if;
  if p_refund_piasters>0 and coalesce(char_length(trim(p_external_reference)),0) not between 1 and 180 then raise exception 'refund_reference_required'; end if;
  select * into c from public.store_order_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into o from public.store_orders where id=c.order_id for update;
  if not found or o.status in ('shipped','delivered','cancelled') then raise exception 'order_status_changed'; end if;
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
  insert into public.store_order_refunds(order_id,cancellation_id,amount_piasters,external_reference,reason,recorded_by) values(o.id,c.id,p_refund_piasters,nullif(trim(p_external_reference),''),trim(p_reason),auth.uid());
  if paid>0 and prior_refunds+p_refund_piasters>0 then
    update public.store_payments set status=case when prior_refunds+p_refund_piasters>=paid then 'refunded' else 'partially_refunded' end,decision_reason=concat_ws(E'\n',decision_reason,'Order cancellation refund: '||trim(p_reason)) where order_id=o.id and status in ('verified','partially_refunded','refunded');
  end if;
  update public.store_payments set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),decision_reason='Order cancelled before payment verification.' where order_id=o.id and status='submitted';
  update public.store_orders set status='cancelled',updated_at=now() where id=o.id;
  update public.store_order_cancellations set status='completed',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  insert into public.store_order_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details) values(c.id,'completed',auth.uid(),'admin',trim(p_reason),jsonb_build_object('refund_piasters',p_refund_piasters));
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details) values(o.id,o.status,'cancelled',auth.uid(),'admin',trim(p_reason),jsonb_build_object('cancellation_id',c.id,'refund_piasters',p_refund_piasters));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_order_cancellation.complete','store_order',o.id,trim(p_reason),jsonb_build_object('cancellation_id',c.id,'refund_piasters',p_refund_piasters));
  return c;
end;
$$;
revoke all on function public.admin_complete_store_order_cancellation(uuid,bigint,text,text) from public,anon;
grant execute on function public.admin_complete_store_order_cancellation(uuid,bigint,text,text) to authenticated;

create or replace function public.admin_approve_store_order(p_order_id uuid,p_payment_deadline timestamptz,p_reason text)
returns public.store_orders language plpgsql security definer set search_path='' as $$
declare o public.store_orders;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_payment_deadline is null or p_payment_deadline<=now() or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'future_deadline_and_reason_required'; end if;
  select * into o from public.store_orders where id=p_order_id for update;
  if not found or o.status<>'requested' then raise exception 'order_not_reviewable'; end if;
  if exists(select 1 from public.store_order_cancellations c where c.order_id=o.id and c.status='requested') then raise exception 'order_cancellation_review_pending'; end if;
  update public.store_orders set status='approved_awaiting_payment',payment_deadline_at=p_payment_deadline,updated_at=now() where id=o.id returning * into o;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason) values(o.id,'requested',o.status,auth.uid(),'admin',trim(p_reason));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'store_order.approve','store_order',o.id,trim(p_reason),jsonb_build_object('status','requested'),jsonb_build_object('status',o.status,'payment_deadline_at',p_payment_deadline));
  return o;
end;
$$;
revoke all on function public.admin_approve_store_order(uuid,timestamptz,text) from public,anon;
grant execute on function public.admin_approve_store_order(uuid,timestamptz,text) to authenticated;

create or replace function public.admin_review_store_payment(p_payment_id uuid,p_decision text,p_reason text)
returns public.store_payments language plpgsql security definer set search_path='' as $$
declare pay public.store_payments; o public.store_orders; line public.store_order_items; v public.store_variants; previous_status text;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_decision not in ('verified','rejected') or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_payment_decision_required'; end if;
  select * into pay from public.store_payments where id=p_payment_id for update;
  if not found or pay.status<>'submitted' then raise exception 'payment_not_reviewable'; end if;
  select * into o from public.store_orders where id=pay.order_id for update;
  if not found or o.status<>'approved_awaiting_payment' then raise exception 'order_not_payable'; end if;
  update public.store_payments set status=p_decision,decision_reason=trim(p_reason),reviewed_by=auth.uid(),reviewed_at=now() where id=pay.id returning * into pay;
  if p_decision='verified' then
    update public.store_orders set status='paid',updated_at=now() where id=o.id;
    for line in select * from public.store_order_items where order_id=o.id order by variant_id loop
      select * into v from public.store_variants where id=line.variant_id for update;
      if not found or v.reserved_quantity<line.quantity or v.stock_quantity<line.quantity then raise exception 'reserved_inventory_inconsistent'; end if;
      update public.store_variants set reserved_quantity=reserved_quantity-line.quantity,stock_quantity=stock_quantity-line.quantity,updated_at=now() where id=v.id;
      insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,o.id,'sale',-line.quantity,'Verified store order payment',auth.uid());
    end loop;
  end if;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details) values(o.id,o.status,case when p_decision='verified' then 'paid' else o.status end,auth.uid(),'admin',trim(p_reason),jsonb_build_object('payment_id',pay.id));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_payment.'||p_decision,'store_payment',pay.id,trim(p_reason),jsonb_build_object('order_id',o.id,'amount_piasters',pay.amount_piasters));
  return pay;
end;
$$;
revoke all on function public.admin_review_store_payment(uuid,text,text) from public,anon;
grant execute on function public.admin_review_store_payment(uuid,text,text) to authenticated;

create or replace function public.admin_update_store_order(p_order_id uuid,p_status text,p_tracking_reference text,p_reason text)
returns public.store_orders language plpgsql security definer set search_path='' as $$
declare o public.store_orders; line public.store_order_items; v public.store_variants; previous_status text;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_status not in ('processing','ready_for_pickup','shipped','delivered','cancelled') or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_order_update_required'; end if;
  select * into o from public.store_orders where id=p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  previous_status:=o.status;
  if p_status in ('shipped','delivered') and exists(select 1 from public.store_order_cancellations c where c.order_id=o.id and c.status='requested') then raise exception 'order_cancellation_review_pending'; end if;
  if p_status='cancelled' then
    if exists(select 1 from public.store_order_cancellations c where c.order_id=o.id and c.status='requested') then raise exception 'order_cancellation_must_be_reviewed'; end if;
    if o.status not in ('requested','approved_awaiting_payment','paid') then raise exception 'order_too_far_along_to_cancel'; end if;
    if o.status='paid' then raise exception 'paid_order_refund_workflow_required'; end if;
    for line in select * from public.store_order_items where order_id=o.id order by variant_id loop
      select * into v from public.store_variants where id=line.variant_id for update;
      if found and v.reserved_quantity>=line.quantity then
        update public.store_variants set reserved_quantity=reserved_quantity-line.quantity,updated_at=now() where id=v.id;
        insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,o.id,'reservation_released',-line.quantity,trim(p_reason),auth.uid());
      end if;
    end loop;
    update public.store_payments set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),decision_reason='Order cancelled before payment verification.' where order_id=o.id and status='submitted';
  elsif (o.status,p_status) not in (('paid','processing'),('processing','ready_for_pickup'),('processing','shipped'),('ready_for_pickup','delivered'),('shipped','delivered')) then raise exception 'invalid_order_status_transition';
  end if;
  update public.store_orders set status=p_status,tracking_reference=coalesce(nullif(trim(p_tracking_reference),''),tracking_reference),updated_at=now() where id=o.id returning * into o;
  insert into public.store_order_events(order_id,from_status,to_status,actor_id,actor_kind,reason,details) values(o.id,previous_status,p_status,auth.uid(),'admin',trim(p_reason),jsonb_build_object('tracking_reference',p_tracking_reference));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_order.status','store_order',o.id,trim(p_reason),jsonb_build_object('status',p_status));
  return o;
end;
$$;
revoke all on function public.admin_update_store_order(uuid,text,text,text) from public,anon;
grant execute on function public.admin_update_store_order(uuid,text,text,text) to authenticated;

create or replace function public.admin_save_store_product(
  p_product_id uuid,p_slug text,p_name_en text,p_name_ar text,p_description_en text,p_description_ar text,
  p_category text,p_brand text,p_image_url text,p_status text,p_variant_id uuid,p_sku text,p_label_en text,p_label_ar text,
  p_attributes jsonb,p_price_piasters bigint,p_stock_quantity integer,p_reason text
) returns uuid language plpgsql security definer set search_path='' as $$
declare product_id uuid; v public.store_variants; old_product jsonb; old_stock integer;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_slug)),0)<1 or coalesce(char_length(trim(p_name_en)),0)<1 or coalesce(char_length(trim(p_name_ar)),0)<1 or p_status not in ('draft','published','archived') or coalesce(char_length(trim(p_sku)),0)<1 or p_price_piasters is null or p_price_piasters<0 or p_stock_quantity is null or p_stock_quantity<0 or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_product_and_inventory_required'; end if;
  if p_product_id is null then
    insert into public.store_products(slug,name_en,name_ar,description_en,description_ar,category,brand,image_url,status,created_by,updated_by)
      values(trim(p_slug),trim(p_name_en),trim(p_name_ar),coalesce(p_description_en,''),coalesce(p_description_ar,''),nullif(trim(p_category),''),nullif(trim(p_brand),''),nullif(trim(p_image_url),''),p_status,auth.uid(),auth.uid()) returning id into product_id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_product.create','store_product',product_id,trim(p_reason),jsonb_build_object('slug',p_slug,'status',p_status));
  else
    select to_jsonb(p) into old_product from public.store_products p where id=p_product_id for update;
    if old_product is null then raise exception 'product_not_found'; end if;
    update public.store_products set slug=trim(p_slug),name_en=trim(p_name_en),name_ar=trim(p_name_ar),description_en=coalesce(p_description_en,''),description_ar=coalesce(p_description_ar,''),category=nullif(trim(p_category),''),brand=nullif(trim(p_brand),''),image_url=nullif(trim(p_image_url),''),status=p_status,updated_by=auth.uid(),updated_at=now() where id=p_product_id;
    product_id:=p_product_id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'store_product.update','store_product',product_id,trim(p_reason),old_product,jsonb_build_object('slug',p_slug,'status',p_status));
  end if;
  if p_variant_id is null then
    insert into public.store_variants(product_id,sku,label_en,label_ar,attributes,price_piasters,stock_quantity)
      values(product_id,trim(p_sku),coalesce(nullif(trim(p_label_en),''),'Standard'),coalesce(nullif(trim(p_label_ar),''),'أساسي'),coalesce(p_attributes,'{}'::jsonb),p_price_piasters,p_stock_quantity) returning * into v;
    if p_stock_quantity>0 then insert into public.inventory_movements(variant_id,movement_type,quantity,reason,actor_id) values(v.id,'adjustment',p_stock_quantity,'Initial stock: '||trim(p_reason),auth.uid()); end if;
  else
    select * into v from public.store_variants sv where sv.id=p_variant_id and sv.product_id=p_product_id for update;
    if not found then raise exception 'variant_not_found'; end if;
    old_stock:=v.stock_quantity;
    if p_stock_quantity<v.reserved_quantity then raise exception 'stock_below_reserved_quantity'; end if;
    update public.store_variants set sku=trim(p_sku),label_en=coalesce(nullif(trim(p_label_en),''),'Standard'),label_ar=coalesce(nullif(trim(p_label_ar),''),'أساسي'),attributes=coalesce(p_attributes,'{}'::jsonb),price_piasters=p_price_piasters,stock_quantity=p_stock_quantity,updated_at=now() where id=p_variant_id;
    if old_stock<>p_stock_quantity then insert into public.inventory_movements(variant_id,movement_type,quantity,reason,actor_id) values(v.id,'adjustment',p_stock_quantity-old_stock,trim(p_reason),auth.uid()); end if;
  end if;
  return product_id;
end;
$$;
revoke all on function public.admin_save_store_product(uuid,text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,bigint,integer,text) from public,anon;
grant execute on function public.admin_save_store_product(uuid,text,text,text,text,text,text,text,text,text,uuid,text,text,text,jsonb,bigint,integer,text) to authenticated;

create or replace function public.admin_save_store_settings(p_pickup_enabled boolean,p_delivery_enabled boolean,p_delivery_fee_piasters bigint,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare previous jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_delivery_fee_piasters is null or p_delivery_fee_piasters<0 or coalesce(char_length(trim(p_reason)),0)<3 or (not p_pickup_enabled and not p_delivery_enabled) then raise exception 'valid_fulfillment_settings_required'; end if;
  select to_jsonb(s) into previous from public.store_settings s where id=true for update;
  update public.store_settings set pickup_enabled=p_pickup_enabled,delivery_enabled=p_delivery_enabled,delivery_fee_piasters=p_delivery_fee_piasters,updated_by=auth.uid(),updated_at=now() where id=true;
  insert into public.admin_audit_log(actor_id,action,entity_type,reason,before_data,after_data) values(auth.uid(),'store.settings.update','store_settings',trim(p_reason),previous,jsonb_build_object('pickup_enabled',p_pickup_enabled,'delivery_enabled',p_delivery_enabled,'delivery_fee_piasters',p_delivery_fee_piasters));
end;
$$;
revoke all on function public.admin_save_store_settings(boolean,boolean,bigint,text) from public,anon;
grant execute on function public.admin_save_store_settings(boolean,boolean,bigint,text) to authenticated;

create or replace function public.admin_list_store_inventory()
returns table(product_id uuid,variant_id uuid,slug text,name_en text,name_ar text,description_en text,description_ar text,category text,brand text,image_url text,product_status text,sku text,label_en text,label_ar text,attributes jsonb,price_piasters bigint,stock_quantity integer,reserved_quantity integer,variant_active boolean)
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  return query select p.id,v.id,p.slug,p.name_en,p.name_ar,p.description_en,p.description_ar,p.category,p.brand,p.image_url,p.status,v.sku,v.label_en,v.label_ar,v.attributes,v.price_piasters,v.stock_quantity,v.reserved_quantity,v.is_active
    from public.store_products p left join public.store_variants v on v.product_id=p.id order by p.created_at desc,v.sku;
end;
$$;
revoke all on function public.admin_list_store_inventory() from public,anon;
grant execute on function public.admin_list_store_inventory() to authenticated;

alter table public.store_products enable row level security;
alter table public.store_variants enable row level security;
alter table public.store_settings enable row level security;
alter table public.store_orders enable row level security;
alter table public.store_order_items enable row level security;
alter table public.store_order_policy_acceptances enable row level security;
alter table public.store_payments enable row level security;
alter table public.store_order_cancellations enable row level security;
alter table public.store_order_refunds enable row level security;
alter table public.store_order_events enable row level security;
alter table public.store_order_cancellation_events enable row level security;
alter table public.inventory_movements enable row level security;
create policy "public reads published products" on public.store_products for select to anon,authenticated using(status='published' or (select public.is_active_admin()));
create policy "public reads active variants of published products" on public.store_variants for select to anon,authenticated using(is_active and exists(select 1 from public.store_products p where p.id=product_id and p.status='published') or (select public.is_active_admin()));
create policy "public reads enabled store settings" on public.store_settings for select to anon,authenticated using(true);
create policy "customers read own store orders" on public.store_orders for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers read own order items" on public.store_order_items for select to authenticated using(exists(select 1 from public.store_orders o where o.id=order_id and (o.customer_id=(select auth.uid()) or (select public.is_active_admin()))));
create policy "customers read own store policy acceptances" on public.store_order_policy_acceptances for select to authenticated using(exists(select 1 from public.store_orders o where o.id=order_id and (o.customer_id=(select auth.uid()) or (select public.is_active_admin()))));
create policy "customers read own store payments" on public.store_payments for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers read own order cancellations" on public.store_order_cancellations for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers read own order refunds" on public.store_order_refunds for select to authenticated using(exists(select 1 from public.store_orders o where o.id=order_id and o.customer_id=(select auth.uid())) or (select public.is_active_admin()));
create policy "customers read own store order events" on public.store_order_events for select to authenticated using(exists(select 1 from public.store_orders o where o.id=order_id and (o.customer_id=(select auth.uid()) or (select public.is_active_admin()))));
create policy "customers read own order cancellation events" on public.store_order_cancellation_events for select to authenticated using(exists(select 1 from public.store_order_cancellations c where c.id=cancellation_id and (c.customer_id=(select auth.uid()) or (select public.is_active_admin()))));
create policy "admins read inventory movements" on public.inventory_movements for select to authenticated using((select public.is_active_admin()));
grant select on public.store_products,public.store_settings to anon,authenticated;
grant select (id,product_id,sku,label_en,label_ar,attributes,price_piasters,is_active,created_at,updated_at) on public.store_variants to anon,authenticated;
grant select on public.store_orders,public.store_order_items,public.store_order_policy_acceptances,public.store_payments,public.store_order_cancellations,public.store_order_refunds,public.store_order_events,public.store_order_cancellation_events to authenticated;
grant select on public.inventory_movements to authenticated;

commit;

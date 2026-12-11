-- BEGIN 202612110003_cancellation_refunds.sql
begin;

create table public.booking_cancellations (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  previous_status public.booking_status not null check (previous_status in ('approved_awaiting_payment','confirmed')),
  participant_ids uuid[] not null check (cardinality(participant_ids)>0),
  original_participant_count integer not null,
  original_list_total_piasters bigint not null,
  original_discount_piasters bigint not null,
  original_payable_total_piasters bigint not null,
  status text not null default 'requested' check (status in ('requested','declined','completed')),
  customer_reason text not null check (char_length(trim(customer_reason)) between 3 and 1000),
  decision_reason text,
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_open_cancellation_per_booking on public.booking_cancellations(booking_id) where status='requested';
create index booking_cancellations_queue_idx on public.booking_cancellations(status,created_at) where status='requested';

create table public.booking_cancellation_events (
  id uuid primary key default extensions.gen_random_uuid(),
  cancellation_id uuid not null references public.booking_cancellations(id) on delete restrict,
  event_key text not null check (event_key in ('requested','declined','completed')),
  actor_id uuid references auth.users(id),
  actor_kind text not null check (actor_kind in ('customer','admin','system')),
  reason text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index booking_cancellation_events_history_idx on public.booking_cancellation_events(cancellation_id,created_at);

alter table public.booking_participants add column cancelled_at timestamptz;
alter table public.booking_participants add column cancellation_id uuid references public.booking_cancellations(id) on delete restrict;
alter table public.bookings drop constraint bookings_participant_count_check;
alter table public.bookings add constraint bookings_participant_count_check check (participant_count between 0 and 40);

create table public.booking_refunds (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  cancellation_id uuid not null unique references public.booking_cancellations(id) on delete restrict,
  amount_piasters bigint not null check (amount_piasters >= 0),
  external_reference text,
  note text not null check (char_length(trim(note)) >= 3),
  recorded_by uuid not null references auth.users(id),
  refunded_at timestamptz not null default now(),
  check (amount_piasters = 0 or coalesce(char_length(trim(external_reference)),0) between 1 and 180)
);

create or replace function public.prevent_payment_during_cancellation_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.booking_id is not null and exists(select 1 from public.booking_cancellations c where c.booking_id=new.booking_id and c.status='requested') then
    raise exception 'booking_cancellation_review_pending';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_payment_during_cancellation_review() from public,anon,authenticated;
create trigger prevent_payment_during_cancellation_review
before insert on public.payment_submissions for each row execute function public.prevent_payment_during_cancellation_review();

create or replace function public.request_booking_cancellation(p_booking_id uuid,p_participant_ids uuid[],p_reason text)
returns public.booking_cancellations language plpgsql security definer set search_path = '' as $$
declare b public.bookings; c public.booking_cancellations; selected_count integer;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0) not between 3 and 1000 then raise exception 'cancellation_reason_required'; end if;
  if p_participant_ids is null or cardinality(p_participant_ids)=0 then raise exception 'participants_required'; end if;
  select count(*) into selected_count from (select distinct unnest(p_participant_ids) as id) s;
  if selected_count<>cardinality(p_participant_ids) then raise exception 'duplicate_participants'; end if;
  select * into b from public.bookings where id=p_booking_id and customer_id=auth.uid() for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_not_cancellable'; end if;
  if (select count(*) from public.booking_participants p where p.booking_id=b.id and p.id=any(p_participant_ids) and p.cancelled_at is null)<>selected_count then raise exception 'participants_not_available'; end if;
  insert into public.booking_cancellations(booking_id,customer_id,previous_status,participant_ids,original_participant_count,original_list_total_piasters,original_discount_piasters,original_payable_total_piasters,customer_reason)
    values(b.id,auth.uid(),b.status,p_participant_ids,b.participant_count,b.list_total_piasters,b.discount_piasters,b.payable_total_piasters,trim(p_reason)) returning * into c;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details)
    values(c.id,'requested',auth.uid(),'customer',trim(p_reason),jsonb_build_object('participant_ids',p_participant_ids));
  return c;
end;
$$;
revoke all on function public.request_booking_cancellation(uuid,uuid[],text) from public,anon;
grant execute on function public.request_booking_cancellation(uuid,uuid[],text) to authenticated;

create or replace function public.admin_decline_booking_cancellation(p_cancellation_id uuid,p_reason text)
returns public.booking_cancellations language plpgsql security definer set search_path = '' as $$
declare c public.booking_cancellations; b public.bookings;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'decision_reason_required'; end if;
  select * into c from public.booking_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into b from public.bookings where id=c.booking_id for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_status_changed'; end if;
  update public.booking_cancellations set status='declined',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason)
    values(c.id,'declined',auth.uid(),'admin',trim(p_reason));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(auth.uid(),'booking_cancellation.decline','booking',b.id,trim(p_reason),jsonb_build_object('status',b.status),jsonb_build_object('status',b.status));
  return c;
end;
$$;
revoke all on function public.admin_decline_booking_cancellation(uuid,text) from public,anon;
grant execute on function public.admin_decline_booking_cancellation(uuid,text) to authenticated;

create or replace function public.admin_complete_booking_cancellation(
  p_cancellation_id uuid,p_refund_piasters bigint,p_external_reference text,p_reason text
) returns public.booking_cancellations language plpgsql security definer set search_path = '' as $$
declare c public.booking_cancellations; b public.bookings; paid bigint; already_refunded bigint; t public.trips; seats integer; remaining integer; cancel_list bigint; cancel_discount bigint; cancel_payable bigint; refund_total bigint;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if p_refund_piasters is null or p_refund_piasters<0 or coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'valid_refund_and_reason_required'; end if;
  if p_refund_piasters>0 and coalesce(char_length(trim(p_external_reference)),0) not between 1 and 180 then raise exception 'refund_reference_required'; end if;
  select * into c from public.booking_cancellations where id=p_cancellation_id for update;
  if not found or c.status<>'requested' then raise exception 'cancellation_not_reviewable'; end if;
  select * into b from public.bookings where id=c.booking_id for update;
  if not found or b.status not in ('approved_awaiting_payment','confirmed') then raise exception 'booking_status_changed'; end if;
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
    values(b.id,c.id,p_refund_piasters,nullif(trim(p_external_reference),''),trim(p_reason),auth.uid());
  refund_total:=already_refunded+p_refund_piasters;
  if paid>0 and refund_total>0 then
    update public.payment_submissions set status=case when refund_total>=paid then 'refunded'::public.payment_status else 'partially_refunded'::public.payment_status end,
      decision_reason=concat_ws(E'\n',decision_reason,'Cancellation refund: '||trim(p_reason))
      where booking_id=b.id and status in ('verified','partially_refunded','refunded');
  end if;
  update public.payment_submissions set status='rejected',verified_by=auth.uid(),verified_at=now(),decision_reason='Booking cancelled before payment verification.'
    where booking_id=b.id and status='submitted';
  update public.bookings set participant_count=remaining,list_total_piasters=list_total_piasters-cancel_list,discount_piasters=discount_piasters-cancel_discount,payable_total_piasters=payable_total_piasters-cancel_payable,status=case when remaining=0 then 'cancelled'::public.booking_status else b.status end,updated_at=now() where id=b.id;
  update public.booking_cancellations set status='completed',decision_reason=trim(p_reason),decided_by=auth.uid(),decided_at=now(),updated_at=now() where id=c.id returning * into c;
  if remaining=0 then
    insert into public.booking_events(booking_id,from_status,to_status,actor_id,actor_kind,reason,details)
      values(b.id,b.status,'cancelled',auth.uid(),'admin',trim(p_reason),jsonb_build_object('cancellation_id',c.id,'participant_ids',c.participant_ids,'refund_piasters',p_refund_piasters));
  end if;
  insert into public.booking_cancellation_events(cancellation_id,event_key,actor_id,actor_kind,reason,details)
    values(c.id,'completed',auth.uid(),'admin',trim(p_reason),jsonb_build_object('participant_ids',c.participant_ids,'participant_count',seats,'refund_piasters',p_refund_piasters,'remaining_participants',remaining,'original_payable_total_piasters',c.original_payable_total_piasters,'cancelled_payable_piasters',cancel_payable));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(auth.uid(),'booking_cancellation.complete','booking',b.id,trim(p_reason),jsonb_build_object('status',b.status,'participant_count',c.original_participant_count,'payable_total_piasters',c.original_payable_total_piasters),jsonb_build_object('status',case when remaining=0 then 'cancelled' else b.status::text end,'participants_cancelled',seats,'refund_piasters',p_refund_piasters,'remaining_participants',remaining));
  return c;
end;
$$;
revoke all on function public.admin_complete_booking_cancellation(uuid,bigint,text,text) from public,anon;
grant execute on function public.admin_complete_booking_cancellation(uuid,bigint,text,text) to authenticated;

alter table public.booking_cancellations enable row level security;
alter table public.booking_refunds enable row level security;
alter table public.booking_cancellation_events enable row level security;
create policy "customers read own cancellations" on public.booking_cancellations for select to authenticated using (customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers read own refunds" on public.booking_refunds for select to authenticated using (exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=(select auth.uid())) or (select public.is_active_admin()));
create policy "customers read own cancellation events" on public.booking_cancellation_events for select to authenticated using (exists(select 1 from public.booking_cancellations c where c.id=cancellation_id and (c.customer_id=(select auth.uid()) or (select public.is_active_admin()))));
grant select on public.booking_cancellations,public.booking_refunds,public.booking_cancellation_events to authenticated;

commit;

-- END 202612110003_cancellation_refunds.sql

-- BEGIN 202612110004_trip_wishlist.sql
begin;

create table public.customer_wishlist (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(customer_id,trip_id)
);
create index customer_wishlist_customer_idx on public.customer_wishlist(customer_id,created_at desc);

alter table public.customer_wishlist enable row level security;
create policy "customers read own wishlist" on public.customer_wishlist for select to authenticated using (customer_id=(select auth.uid()));
create policy "customers save published trips" on public.customer_wishlist for insert to authenticated with check (customer_id=(select auth.uid()) and exists(select 1 from public.trips t where t.id=trip_id and t.status='published'));
create policy "customers remove own saved trips" on public.customer_wishlist for delete to authenticated using (customer_id=(select auth.uid()));
grant select,insert,delete on public.customer_wishlist to authenticated;

commit;

-- END 202612110004_trip_wishlist.sql

-- BEGIN 202612110005_store_orders.sql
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

-- END 202612110005_store_orders.sql

-- BEGIN 202612110006_in_app_notifications.sql
begin;

create table public.customer_notifications (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check(category in ('booking','payment','cancellation','store_order','support','system')),
  title jsonb not null,
  body jsonb not null,
  href text not null,
  entity_type text not null,
  entity_id uuid not null,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index customer_notifications_unread_idx on public.customer_notifications(customer_id,created_at desc) where read_at is null;

create or replace function public.notify_booking_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare customer uuid; booking_reference text; title jsonb; body jsonb; category text:='booking';
begin
  select b.customer_id,b.reference into customer,booking_reference from public.bookings b where b.id=new.booking_id;
  if customer is null then return new; end if;
  case new.to_status::text
    when 'requested' then title:='{"en":"Trip request received","ar":"تم استلام طلب الرحلة"}'::jsonb;body:=jsonb_build_object('en','Your request '||booking_reference||' is awaiting agency review. It does not reserve seats.','ar','طلبك '||booking_reference||' بانتظار مراجعة الوكالة ولا يحجز مقاعد.');
    when 'approved_awaiting_payment' then title:='{"en":"Trip request accepted","ar":"تم قبول طلب الرحلة"}'::jsonb;body:=jsonb_build_object('en','Booking '||booking_reference||' was accepted. Review the amount and payment deadline in your account.','ar','تم قبول الحجز '||booking_reference||'. راجع المبلغ وموعد الدفع في حسابك.');category:='payment';
    when 'rejected' then title:='{"en":"Trip request update","ar":"تحديث طلب الرحلة"}'::jsonb;body:=jsonb_build_object('en','The agency reviewed booking '||booking_reference||'. See the reason in your account.','ar','راجعت الوكالة الحجز '||booking_reference||'. راجع السبب في حسابك.');
    when 'confirmed' then title:='{"en":"Trip booking confirmed","ar":"تم تأكيد حجز الرحلة"}'::jsonb;body:=jsonb_build_object('en','Payment was verified for booking '||booking_reference||'.','ar','تم التحقق من الدفع للحجز '||booking_reference||'.');category:='payment';
    when 'cancelled' then title:='{"en":"Trip booking cancelled","ar":"تم إلغاء حجز الرحلة"}'::jsonb;body:=jsonb_build_object('en','Booking '||booking_reference||' was cancelled. Review its cancellation and refund history.','ar','تم إلغاء الحجز '||booking_reference||'. راجع سجل الإلغاء والاسترداد.');category:='cancellation';
    else return new;
  end case;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
    values(customer,category,title,body,'/account#booking-'||new.booking_id::text,'booking',new.booking_id,new.actor_id);
  return new;
end;
$$;

create or replace function public.notify_booking_payment_rejection()
returns trigger language plpgsql security definer set search_path='' as $$
declare booking_reference text;
begin
  if old.status is not distinct from new.status or new.status<>'rejected' then return new; end if;
  if new.booking_id is not null and (exists(select 1 from public.bookings b where b.id=new.booking_id and b.status='cancelled') or exists(select 1 from public.booking_cancellations c where c.booking_id=new.booking_id and c.status='requested')) then return new; end if;
  select reference into booking_reference from public.bookings where id=new.booking_id;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
    values(new.customer_id,'payment','{"en":"Payment needs attention","ar":"بيانات الدفع تحتاج إلى مراجعة"}'::jsonb,
      jsonb_build_object('en','The payment for booking '||coalesce(booking_reference,'')||' was not verified. Review the agency note and submit corrected details.','ar','لم يتم التحقق من الدفع للحجز '||coalesce(booking_reference,'')||'. راجع ملاحظة الوكالة وأرسل البيانات المصححة.'),
      '/account#booking-'||coalesce(new.booking_id::text,''),'booking',coalesce(new.booking_id,new.id),new.verified_by);
  return new;
end;
$$;

create or replace function public.notify_trip_cancellation_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare c public.booking_cancellations; booking_reference text; title jsonb; body jsonb;
begin
  if new.event_key not in ('declined','completed') then return new; end if;
  select * into c from public.booking_cancellations where id=new.cancellation_id;
  select reference into booking_reference from public.bookings where id=c.booking_id;
  if new.event_key='declined' then title:='{"en":"Cancellation request declined","ar":"تم رفض طلب الإلغاء"}'::jsonb;body:=jsonb_build_object('en','The agency declined the cancellation request for booking '||booking_reference||'. Review its note in your account.','ar','رفضت الوكالة طلب إلغاء الحجز '||booking_reference||'. راجع الملاحظة في حسابك.');
  else title:='{"en":"Cancellation completed","ar":"اكتمل الإلغاء"}'::jsonb;body:=jsonb_build_object('en','The cancellation for booking '||booking_reference||' was completed. See the affected participants and refund record in your account.','ar','اكتمل إلغاء الحجز '||booking_reference||'. راجع المشاركين وسجل المبلغ المسترد في حسابك.');end if;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(c.customer_id,'cancellation',title,body,'/account#booking-'||c.booking_id::text,'booking_cancellation',c.id,new.actor_id);
  return new;
end;
$$;

create or replace function public.notify_store_order_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare customer uuid; order_reference text; title jsonb; body jsonb; category text:='store_order';
begin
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
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(customer,category,title,body,'/account#store-order-'||new.order_id::text,'store_order',new.order_id,new.actor_id);
  return new;
end;
$$;

create or replace function public.notify_store_cancellation_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare c public.store_order_cancellations; o public.store_orders; title jsonb; body jsonb;
begin
  if new.event_key not in ('declined','completed') then return new; end if;
  select * into c from public.store_order_cancellations where id=new.cancellation_id;
  select * into o from public.store_orders where id=c.order_id;
  if new.event_key='declined' then title:='{"en":"Order cancellation declined","ar":"تم رفض إلغاء الطلب"}'::jsonb;body:=jsonb_build_object('en','The cancellation request for order '||o.reference||' was declined. See the agency note in your account.','ar','تم رفض طلب إلغاء الطلب '||o.reference||'. راجع ملاحظة الوكالة في حسابك.');
  else title:='{"en":"Order cancellation completed","ar":"اكتمل إلغاء الطلب"}'::jsonb;body:=jsonb_build_object('en','The cancellation for order '||o.reference||' is complete. See the refund record in your account.','ar','اكتمل إلغاء الطلب '||o.reference||'. راجع سجل المبلغ المسترد في حسابك.');end if;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(c.customer_id,'cancellation',title,body,'/account#store-order-'||o.id::text,'store_order_cancellation',c.id,new.actor_id);
  return new;
end;
$$;

create trigger notify_booking_event_insert after insert on public.booking_events for each row execute function public.notify_booking_event();
create trigger notify_booking_payment_update after update of status on public.payment_submissions for each row execute function public.notify_booking_payment_rejection();
create trigger notify_booking_cancellation_insert after insert on public.booking_cancellation_events for each row execute function public.notify_trip_cancellation_decision();
create trigger notify_store_order_event_insert after insert on public.store_order_events for each row execute function public.notify_store_order_event();
create trigger notify_store_cancellation_insert after insert on public.store_order_cancellation_events for each row execute function public.notify_store_cancellation_decision();

create or replace function public.mark_customer_notification_read(p_notification_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.customer_notifications set read_at=coalesce(read_at,now()) where id=p_notification_id and customer_id=auth.uid();
end;
$$;
revoke all on function public.mark_customer_notification_read(uuid) from public,anon;
grant execute on function public.mark_customer_notification_read(uuid) to authenticated;

create or replace function public.mark_all_customer_notifications_read()
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.customer_notifications set read_at=now() where customer_id=auth.uid() and read_at is null;
end;
$$;
revoke all on function public.mark_all_customer_notifications_read() from public,anon;
grant execute on function public.mark_all_customer_notifications_read() to authenticated;

alter table public.customer_notifications enable row level security;
create policy "customers read own notifications" on public.customer_notifications for select to authenticated using(customer_id=(select auth.uid()));
grant select on public.customer_notifications to authenticated;

commit;

-- END 202612110006_in_app_notifications.sql

-- BEGIN 202612110007_trip_waitlist.sql
begin;

create table public.trip_waitlist (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  trip_id uuid not null references public.trips(id) on delete restrict,
  participant_count integer not null check(participant_count between 1 and 40),
  status text not null default 'waiting' check(status in ('waiting','notified','converted','cancelled')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_active_trip_waitlist_entry on public.trip_waitlist(customer_id,trip_id) where status in ('waiting','notified');
create index trip_waitlist_queue_idx on public.trip_waitlist(trip_id,status,created_at);
alter table public.trip_waitlist enable row level security;
create policy "customers read own waitlist entries" on public.trip_waitlist for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
grant select on public.trip_waitlist to authenticated;

create or replace function public.request_trip_waitlist(p_trip_id uuid,p_participant_count integer)
returns public.trip_waitlist language plpgsql security definer set search_path='' as $$
declare t public.trips; entry public.trip_waitlist;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_participant_count is null or p_participant_count not between 1 and 40 then raise exception 'invalid_participant_count'; end if;
  select * into t from public.trips where id=p_trip_id and status='published';
  if not found or t.departure_at<=now() or t.capacity is null then raise exception 'trip_unavailable'; end if;
  if t.booking_deadline_at is not null and now()>t.booking_deadline_at then raise exception 'booking_deadline_passed'; end if;
  if t.capacity is not null and t.capacity-t.allocated_seats>=p_participant_count then raise exception 'seats_currently_available'; end if;
  select * into entry from public.trip_waitlist where customer_id=auth.uid() and trip_id=t.id and status in ('waiting','notified') for update;
  if found then return entry; end if;
  begin
    insert into public.trip_waitlist(customer_id,trip_id,participant_count) values(auth.uid(),t.id,p_participant_count) returning * into entry;
  exception when unique_violation then
    select * into entry from public.trip_waitlist where customer_id=auth.uid() and trip_id=t.id and status in ('waiting','notified');
  end;
  return entry;
end;
$$;
revoke all on function public.request_trip_waitlist(uuid,integer) from public,anon;
grant execute on function public.request_trip_waitlist(uuid,integer) to authenticated;

create or replace function public.customer_cancel_trip_waitlist(p_waitlist_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.trip_waitlist set status='cancelled',updated_at=now() where id=p_waitlist_id and customer_id=auth.uid() and status in ('waiting','notified');
end;
$$;
revoke all on function public.customer_cancel_trip_waitlist(uuid) from public,anon;
grant execute on function public.customer_cancel_trip_waitlist(uuid) to authenticated;

create or replace function public.admin_notify_trip_waitlist(p_waitlist_id uuid,p_reason text)
returns public.trip_waitlist language plpgsql security definer set search_path='' as $$
declare entry public.trip_waitlist; t public.trips; title jsonb; body jsonb;
begin
  if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
  if coalesce(char_length(trim(p_reason)),0)<3 then raise exception 'reason_required'; end if;
  select * into entry from public.trip_waitlist where id=p_waitlist_id for update;
  if not found or entry.status not in ('waiting','notified') then raise exception 'waitlist_entry_not_notifiable'; end if;
  select * into t from public.trips where id=entry.trip_id for update;
  if not found or t.status<>'published' or t.departure_at<=now() or t.capacity is null or t.capacity-t.allocated_seats<entry.participant_count then raise exception 'requested_capacity_not_available'; end if;
  update public.trip_waitlist set status='notified',notified_at=now(),updated_at=now() where id=entry.id returning * into entry;
  title:='{"en":"Trip seats may be available","ar":"قد تتوفر مقاعد للرحلة"}'::jsonb;
  body:=jsonb_build_object('en','Seats for '||coalesce(t.name_en,t.name_ar,'your trip')||' may now be available. This notice does not reserve seats; submit a new booking request if you still want to go.','ar','قد تتوفر مقاعد في '||coalesce(t.name_ar,t.name_en,'رحلتك')||'. هذا التنبيه لا يحجز مقاعد؛ أرسل طلب حجز جديداً إذا كنت ما زلت ترغب في الرحلة.');
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(entry.customer_id,'booking',title,body,'/trips/'||t.slug,'trip_waitlist',entry.id,auth.uid());
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'trip_waitlist.notify','trip_waitlist',entry.id,trim(p_reason),jsonb_build_object('trip_id',t.id,'participant_count',entry.participant_count));
  return entry;
end;
$$;
revoke all on function public.admin_notify_trip_waitlist(uuid,text) from public,anon;
grant execute on function public.admin_notify_trip_waitlist(uuid,text) to authenticated;

commit;

-- END 202612110007_trip_waitlist.sql

-- BEGIN 202612110008_support_inbox.sql
begin;

alter table public.customer_notifications drop constraint if exists customer_notifications_category_check;
alter table public.customer_notifications add constraint customer_notifications_category_check check(category in ('booking','payment','cancellation','store_order','support','system'));

create sequence if not exists public.support_reference_seq;
create table public.support_threads(
 id uuid primary key default extensions.gen_random_uuid(),
 reference text not null unique default ('ED-'||to_char(now(),'YYMMDD')||'-'||lpad(nextval('public.support_reference_seq')::text,5,'0')),
 customer_id uuid not null references public.profiles(id) on delete restrict,
 category text not null check(category in ('trip_booking','payment','store_order','delivery','refund','technical','general','complaint','suggestion')),
 subject text not null check(char_length(trim(subject)) between 3 and 160),
 status text not null default 'new' check(status in ('new','in_progress','waiting_customer','resolved','closed')),
 priority text not null default 'normal' check(priority in ('normal','urgent')),
 booking_id uuid references public.bookings(id) on delete set null,
 store_order_id uuid references public.store_orders(id) on delete set null,
 assigned_to uuid references auth.users(id) on delete set null,
 last_message_at timestamptz not null default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index support_thread_customer_idx on public.support_threads(customer_id,last_message_at desc);
create index support_thread_queue_idx on public.support_threads(status,priority,last_message_at desc);
create table public.support_messages(
 id uuid primary key default extensions.gen_random_uuid(), thread_id uuid not null references public.support_threads(id) on delete cascade,
 author_id uuid references auth.users(id) on delete set null, author_kind text not null check(author_kind in ('customer','admin','system')),
 body text not null check(char_length(trim(body)) between 1 and 8000), is_internal boolean not null default false,
 created_at timestamptz not null default now(), check(not (is_internal and author_kind='customer'))
);
create index support_message_thread_idx on public.support_messages(thread_id,created_at);
create table public.support_thread_events(
 id uuid primary key default extensions.gen_random_uuid(), thread_id uuid not null references public.support_threads(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null, action text not null, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_thread_events enable row level security;
create policy support_customer_threads on public.support_threads for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy support_customer_messages on public.support_messages for select to authenticated using((not is_internal and exists(select 1 from public.support_threads t where t.id=thread_id and t.customer_id=(select auth.uid()))) or (select public.is_active_admin()));
create policy support_customer_events on public.support_thread_events for select to authenticated using(exists(select 1 from public.support_threads t where t.id=thread_id and t.customer_id=(select auth.uid())) or (select public.is_active_admin()));
grant select on public.support_threads,public.support_messages,public.support_thread_events to authenticated;

create or replace function public.customer_create_support_thread(p_category text,p_subject text,p_body text,p_booking_id uuid default null,p_store_order_id uuid default null)
returns public.support_threads language plpgsql security definer set search_path='' as $$
declare t public.support_threads; m public.support_messages;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_category not in ('trip_booking','payment','store_order','delivery','refund','technical','general','complaint','suggestion') then raise exception 'invalid_category'; end if;
 if char_length(trim(coalesce(p_subject,''))) not between 3 and 160 or char_length(trim(coalesce(p_body,''))) not between 1 and 8000 then raise exception 'invalid_message'; end if;
 if p_booking_id is not null and not exists(select 1 from public.bookings b where b.id=p_booking_id and b.customer_id=auth.uid()) then raise exception 'booking_not_owned' using errcode='42501'; end if;
 if p_store_order_id is not null and not exists(select 1 from public.store_orders o where o.id=p_store_order_id and o.customer_id=auth.uid()) then raise exception 'order_not_owned' using errcode='42501'; end if;
 insert into public.support_threads(customer_id,category,subject,booking_id,store_order_id,priority) values(auth.uid(),p_category,trim(p_subject),p_booking_id,p_store_order_id,case when p_category='complaint' then 'urgent' else 'normal' end) returning * into t;
 insert into public.support_messages(thread_id,author_id,author_kind,body) values(t.id,auth.uid(),'customer',trim(p_body)) returning * into m;
 insert into public.support_thread_events(thread_id,actor_id,action,details) values(t.id,auth.uid(),'thread.created',jsonb_build_object('category',p_category));
 return t;
end; $$;
revoke all on function public.customer_create_support_thread(text,text,text,uuid,uuid) from public,anon;
grant execute on function public.customer_create_support_thread(text,text,text,uuid,uuid) to authenticated;

create or replace function public.support_send_message(p_thread_id uuid,p_body text,p_internal boolean default false)
returns public.support_messages language plpgsql security definer set search_path='' as $$
declare t public.support_threads; m public.support_messages; admin boolean;
begin
 if auth.uid() is null or char_length(trim(coalesce(p_body,''))) not between 1 and 8000 then raise exception 'invalid_message'; end if;
 admin:=public.is_active_admin();
 select * into t from public.support_threads where id=p_thread_id for update;
 if not found or (not admin and t.customer_id<>auth.uid()) then raise exception 'thread_not_found' using errcode='42501'; end if;
 if not admin and t.status in ('closed','resolved') then raise exception 'thread_closed'; end if;
 if p_internal and not admin then raise exception 'not_authorized' using errcode='42501'; end if;
 insert into public.support_messages(thread_id,author_id,author_kind,body,is_internal) values(t.id,auth.uid(),case when admin then 'admin' else 'customer' end,trim(p_body),p_internal) returning * into m;
 update public.support_threads set last_message_at=now(),updated_at=now(),status=case when admin and not p_internal then 'waiting_customer' when not admin then 'in_progress' else status end where id=t.id;
 insert into public.support_thread_events(thread_id,actor_id,action,details) values(t.id,auth.uid(),case when p_internal then 'note.added' else 'message.sent' end,'{}'::jsonb);
 if not p_internal then
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
  select case when admin then t.customer_id else null end,'support',jsonb_build_object('en','Support update','ar','تحديث الدعم'),jsonb_build_object('en','There is a new reply on support request '||t.reference||'.','ar','يوجد رد جديد على طلب الدعم '||t.reference||'.'),'/account/support/'||t.id,'support_thread',t.id,auth.uid() where admin;
 end if;
 return m;
end; $$;
revoke all on function public.support_send_message(uuid,text,boolean) from public,anon;
grant execute on function public.support_send_message(uuid,text,boolean) to authenticated;

create or replace function public.admin_update_support_thread(p_thread_id uuid,p_status text,p_priority text,p_internal_note text default null)
returns void language plpgsql security definer set search_path='' as $$
declare t public.support_threads;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_status not in ('new','in_progress','waiting_customer','resolved','closed') or p_priority not in ('normal','urgent') then raise exception 'invalid_thread_state'; end if;
 update public.support_threads set status=p_status,priority=p_priority,updated_at=now() where id=p_thread_id returning * into t;
 if not found then raise exception 'thread_not_found'; end if;
 insert into public.support_thread_events(thread_id,actor_id,action,details) values(t.id,auth.uid(),'thread.updated',jsonb_build_object('status',p_status,'priority',p_priority));
 if nullif(trim(coalesce(p_internal_note,'')),'') is not null then perform public.support_send_message(t.id,p_internal_note,true); end if;
end; $$;
revoke all on function public.admin_update_support_thread(uuid,text,text,text) from public,anon;
grant execute on function public.admin_update_support_thread(uuid,text,text,text) to authenticated;
commit;

-- END 202612110008_support_inbox.sql

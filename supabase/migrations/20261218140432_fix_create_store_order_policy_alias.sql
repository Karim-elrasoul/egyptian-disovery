begin;

create or replace function public.create_store_order(
  p_items jsonb,
  p_fulfillment_method text,
  p_delivery_address jsonb,
  p_policy_versions jsonb,
  p_idempotency_key uuid
)
returns public.store_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.store_orders;
  o public.store_orders;
  item jsonb;
  v public.store_variants;
  p public.store_products;
  q integer;
  line_total bigint;
  total bigint := 0;
  delivery_fee bigint := 0;
  s public.store_settings;
  duplicate_count integer;
  policy_count integer;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if p_idempotency_key is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid_order';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x
    where coalesce(x->>'quantity', '') !~ '^[1-9][0-9]?$'
       or coalesce(x->>'variant_id', '') !~* '^[0-9a-f-]{36}$'
  ) then
    raise exception 'invalid_order_item';
  end if;
  select count(*) into duplicate_count
  from (
    select value->>'variant_id'
    from jsonb_array_elements(p_items)
    group by value->>'variant_id'
    having count(*) > 1
  ) d;
  if duplicate_count > 0 then raise exception 'duplicate_order_variants'; end if;
  if jsonb_typeof(p_policy_versions) <> 'object' then raise exception 'current_store_policies_required'; end if;
  select count(*) into policy_count
  from public.legal_policies
  where slug in ('terms-and-conditions', 'store-returns')
    and is_published
    and version = p_policy_versions->>slug;
  if policy_count <> 2 then raise exception 'current_store_policies_required'; end if;

  select * into existing from public.store_orders
  where customer_id = auth.uid() and idempotency_key = p_idempotency_key;
  if found then return existing; end if;

  select * into s from public.store_settings where id = true;
  if p_fulfillment_method = 'pickup' and not s.pickup_enabled then raise exception 'pickup_unavailable'; end if;
  if p_fulfillment_method = 'delivery' then
    if not s.delivery_enabled then raise exception 'delivery_unavailable'; end if;
    if jsonb_typeof(p_delivery_address) <> 'object'
       or coalesce(char_length(trim(p_delivery_address->>'recipient_name')), 0) not between 1 and 160
       or coalesce(char_length(trim(p_delivery_address->>'phone')), 0) not between 5 and 40
       or coalesce(char_length(trim(p_delivery_address->>'address')), 0) not between 5 and 1000 then
      raise exception 'complete_delivery_address_required';
    end if;
    delivery_fee := s.delivery_fee_piasters;
  elsif p_fulfillment_method <> 'pickup' then
    raise exception 'invalid_fulfillment_method';
  end if;

  insert into public.store_orders
    (customer_id, fulfillment_method, delivery_address, delivery_fee_piasters, policy_versions, idempotency_key)
  values
    (auth.uid(), p_fulfillment_method, p_delivery_address, delivery_fee, p_policy_versions, p_idempotency_key)
  on conflict (customer_id, idempotency_key) do nothing
  returning * into o;
  if not found then
    select * into existing from public.store_orders
    where customer_id = auth.uid() and idempotency_key = p_idempotency_key;
    return existing;
  end if;

  insert into public.store_order_policy_acceptances
    (order_id, policy_slug, policy_version, title_snapshot, body_snapshot)
  select o.id, legal_policy.slug, legal_policy.version,
    jsonb_build_object('en', legal_policy.title_en, 'ar', legal_policy.title_ar),
    jsonb_build_object('en', legal_policy.body_en, 'ar', legal_policy.body_ar)
  from public.legal_policies as legal_policy
  where legal_policy.slug in ('terms-and-conditions', 'store-returns')
    and legal_policy.is_published;

  for item in select value from jsonb_array_elements(p_items) order by value->>'variant_id' loop
    q := (item->>'quantity')::integer;
    select * into v from public.store_variants
    where id = (item->>'variant_id')::uuid and is_active
    for update;
    if not found then raise exception 'variant_unavailable'; end if;
    if v.stock_quantity - v.reserved_quantity < q then raise exception 'insufficient_stock'; end if;
    select * into p from public.store_products where id = v.product_id and status = 'published';
    if not found then raise exception 'product_unavailable'; end if;
    line_total := v.price_piasters * q;
    total := total + line_total;
    insert into public.store_order_items
      (order_id, product_id, variant_id, product_name_snapshot, variant_label_snapshot, sku_snapshot, unit_price_piasters, quantity, line_total_piasters)
    values
      (o.id, p.id, v.id, jsonb_build_object('en', p.name_en, 'ar', p.name_ar),
       jsonb_build_object('en', v.label_en, 'ar', v.label_ar), v.sku, v.price_piasters, q, line_total);
    update public.store_variants
    set reserved_quantity = reserved_quantity + q, updated_at = now()
    where id = v.id;
    insert into public.inventory_movements(variant_id, order_id, movement_type, quantity, reason, actor_id)
    values(v.id, o.id, 'reserved', q, 'Customer checkout reservation', auth.uid());
  end loop;

  update public.store_orders
  set items_total_piasters = total, payable_total_piasters = total + delivery_fee, updated_at = now()
  where id = o.id returning * into o;
  insert into public.store_order_events(order_id, to_status, actor_id, actor_kind, reason, details)
  values(o.id, 'requested', auth.uid(), 'customer', 'Order submitted', jsonb_build_object('items', jsonb_array_length(p_items), 'stock_reserved', true));
  return o;
end;
$$;

revoke all on function public.create_store_order(jsonb, text, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.create_store_order(jsonb, text, jsonb, jsonb, uuid) to authenticated;

commit;

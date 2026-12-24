begin;

create table public.homepage_store_products (
  product_id uuid primary key references public.store_products(id) on delete cascade,
  sort_order smallint not null unique check (sort_order between 0 and 3),
  created_at timestamptz not null default now()
);

alter table public.homepage_store_products enable row level security;

create policy "public reads homepage picks for published products"
on public.homepage_store_products for select to anon, authenticated
using (exists (
  select 1 from public.store_products p
  where p.id = product_id and p.status = 'published'
));

grant select on public.homepage_store_products to anon, authenticated;

create or replace function public.admin_save_homepage_store_products(
  p_product_ids uuid[],
  p_reason text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  previous_ids jsonb;
  next_ids jsonb;
  unique_count integer;
begin
  if not public.is_active_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if coalesce(char_length(trim(p_reason)), 0) < 3 then
    raise exception 'reason_required';
  end if;
  if coalesce(cardinality(p_product_ids), 0) > 4 then
    raise exception 'too_many_homepage_products';
  end if;

  select count(distinct product_id) into unique_count
  from unnest(coalesce(p_product_ids, array[]::uuid[])) as selected(product_id);
  if unique_count <> coalesce(cardinality(p_product_ids), 0) then
    raise exception 'duplicate_homepage_product';
  end if;
  if exists (
    select 1
    from unnest(coalesce(p_product_ids, array[]::uuid[])) as selected(product_id)
    left join public.store_products p on p.id = selected.product_id
    where p.id is null or p.status <> 'published'
  ) then
    raise exception 'homepage_products_must_be_published';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', product_id, 'sort_order', sort_order) order by sort_order), '[]'::jsonb)
    into previous_ids
  from public.homepage_store_products;

  delete from public.homepage_store_products;
  insert into public.homepage_store_products(product_id, sort_order)
  select selected.product_id, (selected.ordinality - 1)::smallint
  from unnest(coalesce(p_product_ids, array[]::uuid[])) with ordinality as selected(product_id, ordinality);

  select coalesce(jsonb_agg(jsonb_build_object('product_id', product_id, 'sort_order', sort_order) order by sort_order), '[]'::jsonb)
    into next_ids
  from public.homepage_store_products;

  insert into public.admin_audit_log(actor_id, action, entity_type, reason, before_data, after_data)
  values (auth.uid(), 'store.homepage_products.update', 'homepage_store_products', trim(p_reason), previous_ids, next_ids);
end;
$$;

revoke all on function public.admin_save_homepage_store_products(uuid[], text) from public, anon;
grant execute on function public.admin_save_homepage_store_products(uuid[], text) to authenticated;

with available_products as (
  select p.id, row_number() over (order by p.created_at desc, p.id) as position
  from public.store_products p
  where p.status = 'published'
    and exists (
      select 1 from public.store_variants v
      where v.product_id = p.id and v.is_active and v.stock_quantity > v.reserved_quantity
    )
)
insert into public.homepage_store_products(product_id, sort_order)
select id, (position - 1)::smallint
from available_products
where position <= 4;

commit;

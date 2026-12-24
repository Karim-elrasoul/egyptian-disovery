begin;

create table public.trip_store_recommendations (
  trip_id uuid not null references public.trips(id) on delete cascade,
  product_id uuid not null references public.store_products(id) on delete cascade,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (trip_id, product_id)
);

create index trip_store_recommendations_order_idx
  on public.trip_store_recommendations(trip_id, sort_order);

alter table public.trip_store_recommendations enable row level security;

create policy "public reads recommendations for published trips"
on public.trip_store_recommendations for select to anon, authenticated
using (
  exists (
    select 1
    from public.trips t
    join public.store_products p on p.id = product_id
    where t.id = trip_id
      and t.status = 'published'
      and p.status = 'published'
  )
  or (select public.is_active_admin())
);

create policy "admins manage trip store recommendations"
on public.trip_store_recommendations for all to authenticated
using ((select public.is_active_admin()))
with check ((select public.is_active_admin()));

grant select on public.trip_store_recommendations to anon, authenticated;
grant insert, update, delete on public.trip_store_recommendations to authenticated;

create or replace function public.admin_set_trip_store_recommendations(
  p_trip_id uuid,
  p_product_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_active_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trips where id = p_trip_id) then
    raise exception 'trip_not_found';
  end if;
  if coalesce(cardinality(p_product_ids), 0) > 3 then
    raise exception 'too_many_recommendations';
  end if;
  if (
    select count(*) <> count(distinct product_id)
    from unnest(coalesce(p_product_ids, '{}'::uuid[])) as selected(product_id)
  ) then
    raise exception 'duplicate_recommendations';
  end if;
  if exists (
    select 1
    from unnest(coalesce(p_product_ids, '{}'::uuid[])) as selected(product_id)
    where not exists (select 1 from public.store_products p where p.id = selected.product_id)
  ) then
    raise exception 'product_not_found';
  end if;

  delete from public.trip_store_recommendations where trip_id = p_trip_id;
  insert into public.trip_store_recommendations(trip_id, product_id, sort_order)
  select p_trip_id, selected.product_id, (selected.ordinality - 1)::integer
  from unnest(coalesce(p_product_ids, '{}'::uuid[])) with ordinality as selected(product_id, ordinality);
end;
$$;

revoke all on function public.admin_set_trip_store_recommendations(uuid, uuid[]) from public, anon;
grant execute on function public.admin_set_trip_store_recommendations(uuid, uuid[]) to authenticated;

commit;

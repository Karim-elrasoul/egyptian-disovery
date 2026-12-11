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

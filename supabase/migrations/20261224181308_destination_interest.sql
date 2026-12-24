begin;

create table public.destination_interests (
  destination_id uuid not null references public.destinations(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (destination_id, customer_id)
);

create index destination_interests_customer_idx on public.destination_interests(customer_id);

alter table public.destination_interests enable row level security;

create policy "Customers read own destination interests and admins read all"
on public.destination_interests for select to authenticated
using (customer_id = (select auth.uid()) or (select public.is_active_admin()));

create policy "Customers express interest in unscheduled published destinations"
on public.destination_interests for insert to authenticated
with check (
  customer_id = (select auth.uid())
  and exists (select 1 from public.destinations d where d.id = destination_interests.destination_id and d.is_published)
  and not exists (
    select 1 from public.trips t
    where t.destination_id = destination_interests.destination_id and t.status = 'published' and t.departure_at > now()
  )
);

create policy "Customers withdraw own destination interests"
on public.destination_interests for delete to authenticated
using (customer_id = (select auth.uid()));

grant select, insert, delete on public.destination_interests to authenticated;

commit;

begin;

-- Publish a boolean availability snapshot without exposing exact stock counts.
create table if not exists public.store_variant_public_availability(
  variant_id uuid primary key references public.store_variants(id) on delete cascade,
  product_id uuid not null references public.store_products(id) on delete cascade,
  is_available boolean not null default false
);
alter table public.store_variant_public_availability enable row level security;
drop policy if exists "public reads published variant availability" on public.store_variant_public_availability;
create policy "public reads published variant availability" on public.store_variant_public_availability for select to anon,authenticated using(exists(select 1 from public.store_products p where p.id=product_id and p.status='published'));
grant select on public.store_variant_public_availability to anon,authenticated;

create or replace function public.sync_store_variant_public_availability()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.store_variant_public_availability(variant_id,product_id,is_available)
  select new.id,new.product_id,new.is_active and p.status='published' and new.stock_quantity>new.reserved_quantity
  from public.store_products p where p.id=new.product_id
  on conflict(variant_id) do update set product_id=excluded.product_id,is_available=excluded.is_available;
  return new;
end; $$;
revoke all on function public.sync_store_variant_public_availability() from public,anon,authenticated;
drop trigger if exists sync_store_variant_public_availability on public.store_variants;
drop trigger if exists sync_store_variant_public_availability_update on public.store_variants;
create trigger sync_store_variant_public_availability_insert after insert on public.store_variants
for each row execute function public.sync_store_variant_public_availability();
create trigger sync_store_variant_public_availability_update after update of product_id,is_active,stock_quantity,reserved_quantity on public.store_variants
for each row execute function public.sync_store_variant_public_availability();

create or replace function public.sync_store_product_public_availability()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.store_variant_public_availability a set is_available=(new.status='published' and v.is_active and v.stock_quantity>v.reserved_quantity)
  from public.store_variants v where a.variant_id=v.id and v.product_id=new.id;
  return new;
end; $$;
revoke all on function public.sync_store_product_public_availability() from public,anon,authenticated;
drop trigger if exists sync_store_product_public_availability on public.store_products;
create trigger sync_store_product_public_availability after update of status on public.store_products
for each row execute function public.sync_store_product_public_availability();

insert into public.store_variant_public_availability(variant_id,product_id,is_available)
select v.id,v.product_id,v.is_active and p.status='published' and v.stock_quantity>v.reserved_quantity
from public.store_variants v join public.store_products p on p.id=v.product_id
on conflict(variant_id) do update set product_id=excluded.product_id,is_available=excluded.is_available;

-- Enforce caller RLS for the public boolean-only view.
create or replace view public.store_variant_availability
with (security_invoker = true) as
  select a.variant_id,a.product_id,a.is_available
  from public.store_variant_public_availability a join public.store_products p on p.id=a.product_id
  where p.status='published';

-- Trigger-only functions are not application RPC endpoints.
revoke all on function public.handle_new_user() from public,anon,authenticated;
revoke all on function public.handle_auth_phone_updated() from public,anon,authenticated;
revoke all on function public.notify_booking_event() from public,anon,authenticated;
revoke all on function public.notify_booking_payment_rejection() from public,anon,authenticated;
revoke all on function public.notify_store_cancellation_decision() from public,anon,authenticated;
revoke all on function public.notify_store_order_event() from public,anon,authenticated;
revoke all on function public.notify_trip_cancellation_decision() from public,anon,authenticated;

-- Keep this boolean-only helper executable for RLS policies, including public
-- catalogue policies. It returns false without an aal2 authenticated admin.
grant execute on function public.is_active_admin() to anon,authenticated;

commit;

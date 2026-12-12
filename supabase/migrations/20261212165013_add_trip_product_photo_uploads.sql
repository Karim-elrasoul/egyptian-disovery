begin;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'adventure-media',
  'adventure-media',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp','image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "public reads adventure media"
on storage.objects for select to anon, authenticated
using (bucket_id = 'adventure-media');

create policy "admins upload adventure media"
on storage.objects for insert to authenticated
with check (bucket_id = 'adventure-media' and (select public.is_active_admin()));

create policy "admins update adventure media"
on storage.objects for update to authenticated
using (bucket_id = 'adventure-media' and (select public.is_active_admin()))
with check (bucket_id = 'adventure-media' and (select public.is_active_admin()));

create policy "admins delete adventure media"
on storage.objects for delete to authenticated
using (bucket_id = 'adventure-media' and (select public.is_active_admin()));

create table public.store_product_media (
  id uuid primary key default extensions.gen_random_uuid(),
  product_id uuid not null references public.store_products(id) on delete cascade,
  storage_path text not null unique,
  alt_en text,
  alt_ar text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index store_product_media_order_idx on public.store_product_media(product_id,sort_order,created_at);
alter table public.store_product_media enable row level security;

create policy "public reads published product media"
on public.store_product_media for select to anon, authenticated
using (exists(select 1 from public.store_products p where p.id=product_id and p.status='published') or (select public.is_active_admin()));

create policy "admins manage product media"
on public.store_product_media for all to authenticated
using ((select public.is_active_admin()))
with check ((select public.is_active_admin()));

grant select on public.store_product_media to anon,authenticated;
grant insert,update,delete on public.store_product_media to authenticated;

commit;

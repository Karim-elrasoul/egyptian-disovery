begin;

create or replace function public.admin_archive_store_product(
  p_product_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_product jsonb;
begin
  if auth.uid() is null or not public.is_active_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_product_id is null or coalesce(char_length(btrim(p_reason)), 0) < 3 then
    raise exception 'product_and_reason_required' using errcode = '22023';
  end if;

  select to_jsonb(p) into previous_product
  from public.store_products p
  where p.id = p_product_id
  for update;
  if previous_product is null then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;

  update public.store_products
  set status = 'archived', updated_by = auth.uid(), updated_at = now()
  where id = p_product_id;

  delete from public.homepage_store_products where product_id = p_product_id;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
  values (
    auth.uid(), 'store_product.archive', 'store_product', p_product_id,
    btrim(p_reason), previous_product,
    jsonb_build_object('id', p_product_id, 'status', 'archived')
  );
end;
$$;

revoke all on function public.admin_archive_store_product(uuid, text) from public, anon;
grant execute on function public.admin_archive_store_product(uuid, text) to authenticated;

commit;

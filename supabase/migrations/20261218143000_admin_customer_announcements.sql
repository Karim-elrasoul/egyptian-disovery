begin;

create or replace function public.admin_send_customer_announcement(
  p_customer_id uuid,
  p_title_en text,
  p_title_ar text,
  p_body_en text,
  p_body_ar text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  sent_count integer;
begin
  if auth.uid() is null or not public.is_active_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if length(btrim(coalesce(p_title_en, ''))) = 0
     or length(btrim(coalesce(p_title_ar, ''))) = 0
     or length(btrim(coalesce(p_body_en, ''))) = 0
     or length(btrim(coalesce(p_body_ar, ''))) = 0
     or length(p_title_en) > 120 or length(p_title_ar) > 120
     or length(p_body_en) > 2000 or length(p_body_ar) > 2000 then
    raise exception 'invalid_announcement' using errcode = '22023';
  end if;

  if p_customer_id is null then
    insert into public.customer_notifications
      (customer_id, category, title, body, href, entity_type, entity_id, actor_id)
    select p.id, 'system',
      jsonb_build_object('en', btrim(p_title_en), 'ar', btrim(p_title_ar)),
      jsonb_build_object('en', btrim(p_body_en), 'ar', btrim(p_body_ar)),
      '/account/notifications', 'admin_announcement', extensions.gen_random_uuid(), auth.uid()
    from public.profiles p;
  else
    insert into public.customer_notifications
      (customer_id, category, title, body, href, entity_type, entity_id, actor_id)
    values (p_customer_id, 'system',
      jsonb_build_object('en', btrim(p_title_en), 'ar', btrim(p_title_ar)),
      jsonb_build_object('en', btrim(p_body_en), 'ar', btrim(p_body_ar)),
      '/account/notifications', 'admin_announcement', extensions.gen_random_uuid(), auth.uid());
  end if;

  get diagnostics sent_count = row_count;
  return sent_count;
end;
$$;

revoke all on function public.admin_send_customer_announcement(uuid, text, text, text, text) from public, anon;
grant execute on function public.admin_send_customer_announcement(uuid, text, text, text, text) to authenticated;

commit;

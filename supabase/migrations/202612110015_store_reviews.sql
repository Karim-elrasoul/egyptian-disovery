begin;
create table public.store_product_reviews(
 id uuid primary key default extensions.gen_random_uuid(),
 order_item_id uuid not null unique references public.store_order_items(id) on delete restrict,
 order_id uuid not null references public.store_orders(id) on delete restrict,
 product_id uuid not null references public.store_products(id) on delete restrict,
 customer_id uuid not null references public.profiles(id) on delete restrict,
 rating integer not null check(rating between 1 and 5),
 title text check(title is null or char_length(trim(title)) between 2 and 140),
 body text not null check(char_length(trim(body)) between 5 and 3000),
 status text not null default 'pending' check(status in ('pending','approved','rejected','hidden')),
 moderation_note text,moderated_by uuid references auth.users(id),moderated_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index store_product_reviews_public_idx on public.store_product_reviews(product_id,created_at desc) where status='approved';
create index store_product_reviews_queue_idx on public.store_product_reviews(status,created_at);
create table public.store_product_review_events(
 id bigint generated always as identity primary key,review_id uuid not null references public.store_product_reviews(id) on delete restrict,
 actor_id uuid references auth.users(id),action text not null,reason text not null,details jsonb not null default '{}'::jsonb,created_at timestamptz not null default now()
);
alter table public.store_product_reviews enable row level security;
alter table public.store_product_review_events enable row level security;
create policy "public reads approved reviews, customers read own, admins read all" on public.store_product_reviews for select to anon,authenticated using(status='approved' or customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers and admins read review history" on public.store_product_review_events for select to authenticated using((select public.is_active_admin()) or exists(select 1 from public.store_product_reviews r where r.id=review_id and r.customer_id=(select auth.uid())));
grant select on public.store_product_reviews to anon,authenticated;
grant select on public.store_product_review_events to authenticated;
grant select on public.store_product_review_events_id_seq to authenticated;

create or replace function public.customer_submit_store_review(p_order_item_id uuid,p_rating integer,p_title text,p_body text)
returns public.store_product_reviews language plpgsql security definer set search_path='' as $$
declare i public.store_order_items;o public.store_orders;r public.store_product_reviews;old_data jsonb;existing boolean;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_rating not between 1 and 5 or char_length(trim(coalesce(p_body,''))) not between 5 and 3000 or (p_title is not null and char_length(trim(p_title)) not between 2 and 140) then raise exception 'valid_review_required'; end if;
 select * into i from public.store_order_items where id=p_order_item_id for update;
 if not found then raise exception 'order_item_not_found'; end if;
 select * into o from public.store_orders where id=i.order_id;
 if o.customer_id<>auth.uid() or o.status<>'delivered' then raise exception 'verified_delivered_purchase_required' using errcode='42501'; end if;
 select to_jsonb(x) into old_data from public.store_product_reviews x where order_item_id=i.id and customer_id=auth.uid() for update;
 existing:=found;
 if existing then
  update public.store_product_reviews set rating=p_rating,title=nullif(trim(p_title),''),body=trim(p_body),status='pending',moderation_note=null,moderated_by=null,moderated_at=null,updated_at=now() where order_item_id=i.id returning * into r;
 else
  insert into public.store_product_reviews(order_item_id,order_id,product_id,customer_id,rating,title,body) values(i.id,o.id,i.product_id,auth.uid(),p_rating,nullif(trim(p_title),''),trim(p_body)) returning * into r;
 end if;
 insert into public.store_product_review_events(review_id,actor_id,action,reason,details) values(r.id,auth.uid(),case when existing then 'review.edited' else 'review.submitted' end,'Customer submission',jsonb_build_object('previous',old_data,'rating',r.rating));
 return r;
end; $$;
revoke all on function public.customer_submit_store_review(uuid,integer,text,text) from public,anon;
grant execute on function public.customer_submit_store_review(uuid,integer,text,text) to authenticated;

create or replace function public.customer_delete_store_review(p_review_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare r public.store_product_reviews;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 select * into r from public.store_product_reviews where id=p_review_id and customer_id=auth.uid() for update;
 if not found then raise exception 'review_not_found' using errcode='42501'; end if;
 update public.store_product_reviews set status='hidden',moderation_note='Removed by customer',moderated_by=auth.uid(),moderated_at=now(),updated_at=now() where id=r.id;
 insert into public.store_product_review_events(review_id,actor_id,action,reason,details) values(r.id,auth.uid(),'review.deleted','Customer requested deletion',jsonb_build_object('previous_status',r.status));
end; $$;
revoke all on function public.customer_delete_store_review(uuid) from public,anon;
grant execute on function public.customer_delete_store_review(uuid) to authenticated;

create or replace function public.admin_moderate_store_review(p_review_id uuid,p_status text,p_reason text)
returns public.store_product_reviews language plpgsql security definer set search_path='' as $$
declare r public.store_product_reviews;old_data jsonb;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_status not in ('approved','rejected','hidden') or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'moderation_status_and_reason_required'; end if;
 select * into r from public.store_product_reviews where id=p_review_id for update;
 if not found then raise exception 'review_not_found'; end if;
 old_data:=to_jsonb(r);
 update public.store_product_reviews set status=p_status,moderation_note=trim(p_reason),moderated_by=auth.uid(),moderated_at=now(),updated_at=now() where id=r.id returning * into r;
 insert into public.store_product_review_events(review_id,actor_id,action,reason,details) values(r.id,auth.uid(),'review.moderated',trim(p_reason),jsonb_build_object('from_status',old_data->>'status','to_status',p_status));
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'store_review.moderate','store_product_review',r.id,trim(p_reason),old_data,to_jsonb(r));
 return r;
end; $$;
revoke all on function public.admin_moderate_store_review(uuid,text,text) from public,anon;
grant execute on function public.admin_moderate_store_review(uuid,text,text) to authenticated;
commit;

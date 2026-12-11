begin;

alter table public.customer_notifications drop constraint if exists customer_notifications_category_check;
alter table public.customer_notifications add constraint customer_notifications_category_check check(category in ('booking','payment','cancellation','store_order','support','system'));

create sequence if not exists public.support_reference_seq;
create table public.support_threads(
 id uuid primary key default extensions.gen_random_uuid(),
 reference text not null unique default ('ED-'||to_char(now(),'YYMMDD')||'-'||lpad(nextval('public.support_reference_seq')::text,5,'0')),
 customer_id uuid not null references public.profiles(id) on delete restrict,
 category text not null check(category in ('trip_booking','payment','store_order','delivery','refund','technical','general','complaint','suggestion')),
 subject text not null check(char_length(trim(subject)) between 3 and 160),
 status text not null default 'new' check(status in ('new','in_progress','waiting_customer','resolved','closed')),
 priority text not null default 'normal' check(priority in ('normal','urgent')),
 booking_id uuid references public.bookings(id) on delete set null,
 store_order_id uuid references public.store_orders(id) on delete set null,
 assigned_to uuid references auth.users(id) on delete set null,
 last_message_at timestamptz not null default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index support_thread_customer_idx on public.support_threads(customer_id,last_message_at desc);
create index support_thread_queue_idx on public.support_threads(status,priority,last_message_at desc);
create table public.support_messages(
 id uuid primary key default extensions.gen_random_uuid(), thread_id uuid not null references public.support_threads(id) on delete cascade,
 author_id uuid references auth.users(id) on delete set null, author_kind text not null check(author_kind in ('customer','admin','system')),
 body text not null check(char_length(trim(body)) between 1 and 8000), is_internal boolean not null default false,
 created_at timestamptz not null default now(), check(not (is_internal and author_kind='customer'))
);
create index support_message_thread_idx on public.support_messages(thread_id,created_at);
create table public.support_thread_events(
 id uuid primary key default extensions.gen_random_uuid(), thread_id uuid not null references public.support_threads(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null, action text not null, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_thread_events enable row level security;
create policy support_customer_threads on public.support_threads for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy support_customer_messages on public.support_messages for select to authenticated using((not is_internal and exists(select 1 from public.support_threads t where t.id=thread_id and t.customer_id=(select auth.uid()))) or (select public.is_active_admin()));
create policy support_customer_events on public.support_thread_events for select to authenticated using(exists(select 1 from public.support_threads t where t.id=thread_id and t.customer_id=(select auth.uid())) or (select public.is_active_admin()));
grant select on public.support_threads,public.support_messages,public.support_thread_events to authenticated;

create or replace function public.customer_create_support_thread(p_category text,p_subject text,p_body text,p_booking_id uuid default null,p_store_order_id uuid default null)
returns public.support_threads language plpgsql security definer set search_path='' as $$
declare t public.support_threads; m public.support_messages;
begin
 if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
 if p_category not in ('trip_booking','payment','store_order','delivery','refund','technical','general','complaint','suggestion') then raise exception 'invalid_category'; end if;
 if char_length(trim(coalesce(p_subject,''))) not between 3 and 160 or char_length(trim(coalesce(p_body,''))) not between 1 and 8000 then raise exception 'invalid_message'; end if;
 if p_booking_id is not null and not exists(select 1 from public.bookings b where b.id=p_booking_id and b.customer_id=auth.uid()) then raise exception 'booking_not_owned' using errcode='42501'; end if;
 if p_store_order_id is not null and not exists(select 1 from public.store_orders o where o.id=p_store_order_id and o.customer_id=auth.uid()) then raise exception 'order_not_owned' using errcode='42501'; end if;
 insert into public.support_threads(customer_id,category,subject,booking_id,store_order_id,priority) values(auth.uid(),p_category,trim(p_subject),p_booking_id,p_store_order_id,case when p_category='complaint' then 'urgent' else 'normal' end) returning * into t;
 insert into public.support_messages(thread_id,author_id,author_kind,body) values(t.id,auth.uid(),'customer',trim(p_body)) returning * into m;
 insert into public.support_thread_events(thread_id,actor_id,action,details) values(t.id,auth.uid(),'thread.created',jsonb_build_object('category',p_category));
 return t;
end; $$;
revoke all on function public.customer_create_support_thread(text,text,text,uuid,uuid) from public,anon;
grant execute on function public.customer_create_support_thread(text,text,text,uuid,uuid) to authenticated;

create or replace function public.support_send_message(p_thread_id uuid,p_body text,p_internal boolean default false)
returns public.support_messages language plpgsql security definer set search_path='' as $$
declare t public.support_threads; m public.support_messages; admin boolean;
begin
 if auth.uid() is null or char_length(trim(coalesce(p_body,''))) not between 1 and 8000 then raise exception 'invalid_message'; end if;
 admin:=public.is_active_admin();
 select * into t from public.support_threads where id=p_thread_id for update;
 if not found or (not admin and t.customer_id<>auth.uid()) then raise exception 'thread_not_found' using errcode='42501'; end if;
 if not admin and t.status in ('closed','resolved') then raise exception 'thread_closed'; end if;
 if p_internal and not admin then raise exception 'not_authorized' using errcode='42501'; end if;
 insert into public.support_messages(thread_id,author_id,author_kind,body,is_internal) values(t.id,auth.uid(),case when admin then 'admin' else 'customer' end,trim(p_body),p_internal) returning * into m;
 update public.support_threads set last_message_at=now(),updated_at=now(),status=case when admin and not p_internal then 'waiting_customer' when not admin then 'in_progress' else status end where id=t.id;
 insert into public.support_thread_events(thread_id,actor_id,action,details) values(t.id,auth.uid(),case when p_internal then 'note.added' else 'message.sent' end,'{}'::jsonb);
 if not p_internal then
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
  select case when admin then t.customer_id else null end,'support',jsonb_build_object('en','Support update','ar','تحديث الدعم'),jsonb_build_object('en','There is a new reply on support request '||t.reference||'.','ar','يوجد رد جديد على طلب الدعم '||t.reference||'.'),'/account/support/'||t.id,'support_thread',t.id,auth.uid() where admin;
 end if;
 return m;
end; $$;
revoke all on function public.support_send_message(uuid,text,boolean) from public,anon;
grant execute on function public.support_send_message(uuid,text,boolean) to authenticated;

create or replace function public.admin_update_support_thread(p_thread_id uuid,p_status text,p_priority text,p_internal_note text default null)
returns void language plpgsql security definer set search_path='' as $$
declare t public.support_threads;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_status not in ('new','in_progress','waiting_customer','resolved','closed') or p_priority not in ('normal','urgent') then raise exception 'invalid_thread_state'; end if;
 update public.support_threads set status=p_status,priority=p_priority,updated_at=now() where id=p_thread_id returning * into t;
 if not found then raise exception 'thread_not_found'; end if;
 insert into public.support_thread_events(thread_id,actor_id,action,details) values(t.id,auth.uid(),'thread.updated',jsonb_build_object('status',p_status,'priority',p_priority));
 if nullif(trim(coalesce(p_internal_note,'')),'') is not null then perform public.support_send_message(t.id,p_internal_note,true); end if;
end; $$;
revoke all on function public.admin_update_support_thread(uuid,text,text,text) from public,anon;
grant execute on function public.admin_update_support_thread(uuid,text,text,text) to authenticated;
commit;

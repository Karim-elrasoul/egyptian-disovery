-- Apply once after migrations 001–010. Migration 011 can be repeated safely. Do not rerun migrations 012–015.
-- BEGIN 202612110011_store_view_security.sql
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

-- END 202612110011_store_view_security.sql

-- BEGIN 202612110012_trip_operations.sql
begin;

create table public.trip_suppliers(
 id uuid primary key default extensions.gen_random_uuid(),
 name text not null check(char_length(trim(name)) between 2 and 180),
 category text not null check(category in ('transport','guide','camp','food','equipment','venue','other')),
 contact_name text,phone text,email text,notes text,
 is_active boolean not null default true,
 created_by uuid not null references auth.users(id),updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index trip_suppliers_active_idx on public.trip_suppliers(is_active,category,name);

create table public.trip_supplier_costs(
 id uuid primary key default extensions.gen_random_uuid(),
 trip_id uuid not null references public.trips(id) on delete restrict,
 supplier_id uuid not null references public.trip_suppliers(id) on delete restrict,
 cost_type text not null check(cost_type in ('deposit','balance','transport','guide','food','equipment','permit','other')),
 amount_piasters bigint not null check(amount_piasters>0),
 due_at timestamptz,paid_at timestamptz,external_reference text,notes text,
 created_by uuid not null references auth.users(id),updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index trip_supplier_costs_trip_idx on public.trip_supplier_costs(trip_id,due_at);

create table public.trip_preparation_tasks(
 id uuid primary key default extensions.gen_random_uuid(),
 trip_id uuid not null references public.trips(id) on delete restrict,
 title_en text not null check(char_length(trim(title_en)) between 2 and 180),
 title_ar text not null check(char_length(trim(title_ar)) between 2 and 180),
 due_at timestamptz,status text not null default 'planned' check(status in ('planned','in_progress','done','skipped')),
 notes text,created_by uuid not null references auth.users(id),updated_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index trip_preparation_tasks_trip_idx on public.trip_preparation_tasks(trip_id,status,due_at);
create table public.trip_preparation_events(
 id bigint generated always as identity primary key,task_id uuid not null references public.trip_preparation_tasks(id) on delete restrict,
 trip_id uuid not null references public.trips(id) on delete restrict,actor_id uuid not null references auth.users(id),
 action text not null,reason text not null,details jsonb not null default '{}'::jsonb,created_at timestamptz not null default now()
);

alter table public.trip_suppliers enable row level security;
alter table public.trip_supplier_costs enable row level security;
alter table public.trip_preparation_tasks enable row level security;
alter table public.trip_preparation_events enable row level security;
create policy "admins manage trip suppliers" on public.trip_suppliers for select to authenticated using((select public.is_active_admin()));
create policy "admins read trip supplier costs" on public.trip_supplier_costs for select to authenticated using((select public.is_active_admin()));
create policy "admins read trip preparation tasks" on public.trip_preparation_tasks for select to authenticated using((select public.is_active_admin()));
create policy "admins read trip preparation history" on public.trip_preparation_events for select to authenticated using((select public.is_active_admin()));
grant select on public.trip_suppliers,public.trip_supplier_costs,public.trip_preparation_tasks,public.trip_preparation_events to authenticated;
grant select on public.trip_preparation_events_id_seq to authenticated;

create or replace function public.admin_save_trip_supplier(p_id uuid,p_name text,p_category text,p_contact_name text,p_phone text,p_email text,p_notes text,p_active boolean,p_reason text)
returns public.trip_suppliers language plpgsql security definer set search_path='' as $$
declare old_row jsonb; result public.trip_suppliers;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if coalesce(char_length(trim(p_reason)),0)<3 or coalesce(char_length(trim(p_name)),0) not between 2 and 180 or p_category not in ('transport','guide','camp','food','equipment','venue','other') then raise exception 'supplier_fields_and_reason_required'; end if;
 if p_phone is not null and char_length(p_phone)>40 then raise exception 'invalid_phone'; end if;
 if p_email is not null and char_length(p_email)>254 then raise exception 'invalid_email'; end if;
 if p_id is null then
  insert into public.trip_suppliers(name,category,contact_name,phone,email,notes,is_active,created_by,updated_by) values(trim(p_name),p_category,nullif(trim(p_contact_name),''),nullif(trim(p_phone),''),nullif(trim(p_email),''),nullif(trim(p_notes),''),coalesce(p_active,true),auth.uid(),auth.uid()) returning * into result;
 else
  select to_jsonb(s) into old_row from public.trip_suppliers s where id=p_id for update;
  if old_row is null then raise exception 'supplier_not_found'; end if;
  update public.trip_suppliers set name=trim(p_name),category=p_category,contact_name=nullif(trim(p_contact_name),''),phone=nullif(trim(p_phone),''),email=nullif(trim(p_email),''),notes=nullif(trim(p_notes),''),is_active=coalesce(p_active,true),updated_by=auth.uid(),updated_at=now() where id=p_id returning * into result;
 end if;
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),case when p_id is null then 'supplier.create' else 'supplier.update' end,'trip_supplier',result.id,trim(p_reason),old_row,to_jsonb(result));
 return result;
end; $$;
revoke all on function public.admin_save_trip_supplier(uuid,text,text,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.admin_save_trip_supplier(uuid,text,text,text,text,text,text,boolean,text) to authenticated;

create or replace function public.admin_save_trip_supplier_cost(p_id uuid,p_trip_id uuid,p_supplier_id uuid,p_cost_type text,p_amount_piasters bigint,p_due_at timestamptz,p_paid_at timestamptz,p_external_reference text,p_notes text,p_reason text)
returns public.trip_supplier_costs language plpgsql security definer set search_path='' as $$
declare old_row jsonb; result public.trip_supplier_costs;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if char_length(trim(coalesce(p_reason,'')))<3 or p_amount_piasters is null or p_amount_piasters<=0 or p_cost_type not in ('deposit','balance','transport','guide','food','equipment','permit','other') then raise exception 'invalid_cost_or_reason'; end if;
 if not exists(select 1 from public.trips where id=p_trip_id) or not exists(select 1 from public.trip_suppliers where id=p_supplier_id) then raise exception 'trip_or_supplier_not_found'; end if;
 if p_id is null then
  insert into public.trip_supplier_costs(trip_id,supplier_id,cost_type,amount_piasters,due_at,paid_at,external_reference,notes,created_by,updated_by) values(p_trip_id,p_supplier_id,p_cost_type,p_amount_piasters,p_due_at,p_paid_at,nullif(trim(p_external_reference),''),nullif(trim(p_notes),''),auth.uid(),auth.uid()) returning * into result;
 else
  select to_jsonb(c) into old_row from public.trip_supplier_costs c where id=p_id for update;
  if old_row is null then raise exception 'cost_not_found'; end if;
  update public.trip_supplier_costs set trip_id=p_trip_id,supplier_id=p_supplier_id,cost_type=p_cost_type,amount_piasters=p_amount_piasters,due_at=p_due_at,paid_at=p_paid_at,external_reference=nullif(trim(p_external_reference),''),notes=nullif(trim(p_notes),''),updated_by=auth.uid(),updated_at=now() where id=p_id returning * into result;
 end if;
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),case when p_id is null then 'trip_supplier_cost.create' else 'trip_supplier_cost.update' end,'trip_supplier_cost',result.id,trim(p_reason),old_row,to_jsonb(result));
 return result;
end; $$;
revoke all on function public.admin_save_trip_supplier_cost(uuid,uuid,uuid,text,bigint,timestamptz,timestamptz,text,text,text) from public,anon;
grant execute on function public.admin_save_trip_supplier_cost(uuid,uuid,uuid,text,bigint,timestamptz,timestamptz,text,text,text) to authenticated;

create or replace function public.admin_save_trip_preparation_task(p_id uuid,p_trip_id uuid,p_title_en text,p_title_ar text,p_due_at timestamptz,p_status text,p_notes text,p_reason text)
returns public.trip_preparation_tasks language plpgsql security definer set search_path='' as $$
declare old_row jsonb; result public.trip_preparation_tasks;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if char_length(trim(coalesce(p_reason,'')))<3 or char_length(trim(coalesce(p_title_en,''))) not between 2 and 180 or char_length(trim(coalesce(p_title_ar,''))) not between 2 and 180 or p_status not in ('planned','in_progress','done','skipped') then raise exception 'bilingual_task_and_reason_required'; end if;
 if not exists(select 1 from public.trips where id=p_trip_id) then raise exception 'trip_not_found'; end if;
 if p_id is null then
  insert into public.trip_preparation_tasks(trip_id,title_en,title_ar,due_at,status,notes,created_by,updated_by) values(p_trip_id,trim(p_title_en),trim(p_title_ar),p_due_at,p_status,nullif(trim(p_notes),''),auth.uid(),auth.uid()) returning * into result;
 else
  select to_jsonb(t) into old_row from public.trip_preparation_tasks t where id=p_id for update;
  if old_row is null then raise exception 'task_not_found'; end if;
  update public.trip_preparation_tasks set trip_id=p_trip_id,title_en=trim(p_title_en),title_ar=trim(p_title_ar),due_at=p_due_at,status=p_status,notes=nullif(trim(p_notes),''),updated_by=auth.uid(),updated_at=now() where id=p_id returning * into result;
 end if;
 insert into public.trip_preparation_events(task_id,trip_id,actor_id,action,reason,details) values(result.id,result.trip_id,auth.uid(),case when p_id is null then 'task.created' else 'task.updated' end,trim(p_reason),jsonb_build_object('status',result.status,'title_en',result.title_en,'title_ar',result.title_ar));
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),case when p_id is null then 'trip_preparation.create' else 'trip_preparation.update' end,'trip_preparation_task',result.id,trim(p_reason),old_row,to_jsonb(result));
 return result;
end; $$;
revoke all on function public.admin_save_trip_preparation_task(uuid,uuid,text,text,timestamptz,text,text,text) from public,anon;
grant execute on function public.admin_save_trip_preparation_task(uuid,uuid,text,text,timestamptz,text,text,text) to authenticated;

commit;

-- END 202612110012_trip_operations.sql

-- BEGIN 202612110013_store_return_cases.sql
begin;
create table public.store_return_cases(
 id uuid primary key default extensions.gen_random_uuid(),
 order_id uuid not null references public.store_orders(id) on delete restrict,
 order_item_id uuid not null references public.store_order_items(id) on delete restrict,
 customer_id uuid not null references public.profiles(id) on delete restrict,
 case_type text not null check(case_type in ('return','exchange','damaged','incorrect_item')),
 status text not null default 'open' check(status in ('open','received','assessed','completed','rejected')),
 quantity_received integer not null default 0 check(quantity_received>=0),
 condition text check(condition is null or condition in ('unassessed','sealed','good','used','damaged','unsellable')),
 resale_eligible boolean not null default false,
 resolution text check(resolution is null or resolution in ('refund','exchange','replacement','store_credit','no_action')),
 refund_amount_piasters bigint not null default 0 check(refund_amount_piasters>=0),
 external_reference text,customer_report text not null check(char_length(trim(customer_report)) between 3 and 2000),
 internal_notes text,restock_quantity integer not null default 0 check(restock_quantity>=0),
 opened_by uuid not null references auth.users(id),assessed_by uuid references auth.users(id),completed_by uuid references auth.users(id),
 opened_at timestamptz not null default now(),received_at timestamptz,assessed_at timestamptz,completed_at timestamptz,updated_at timestamptz not null default now()
);
create index store_return_case_status_idx on public.store_return_cases(status,opened_at);
create index store_return_case_order_idx on public.store_return_cases(order_id,opened_at desc);
create table public.store_return_case_events(
 id bigint generated always as identity primary key,case_id uuid not null references public.store_return_cases(id) on delete restrict,
 actor_id uuid references auth.users(id),action text not null,reason text not null,details jsonb not null default '{}'::jsonb,created_at timestamptz not null default now()
);
alter table public.store_return_cases enable row level security;
alter table public.store_return_case_events enable row level security;
create policy "customers and admins read return cases" on public.store_return_cases for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
create policy "customers and admins read return case history" on public.store_return_case_events for select to authenticated using((select public.is_active_admin()) or exists(select 1 from public.store_return_cases c where c.id=case_id and c.customer_id=(select auth.uid())));
grant select on public.store_return_cases,public.store_return_case_events to authenticated;
grant select on public.store_return_case_events_id_seq to authenticated;

create or replace function public.admin_open_store_return_case(p_order_item_id uuid,p_case_type text,p_customer_report text,p_reason text)
returns public.store_return_cases language plpgsql security definer set search_path='' as $$
declare i public.store_order_items; o public.store_orders; result public.store_return_cases;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_case_type not in ('return','exchange','damaged','incorrect_item') or char_length(trim(coalesce(p_customer_report,'')))<3 or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'case_details_and_reason_required'; end if;
 select * into i from public.store_order_items where id=p_order_item_id for update;
 if not found then raise exception 'order_item_not_found'; end if;
 select * into o from public.store_orders where id=i.order_id for update;
 if o.status not in ('delivered','ready_for_pickup') then raise exception 'order_must_be_received_before_return_case'; end if;
 insert into public.store_return_cases(order_id,order_item_id,customer_id,case_type,customer_report,opened_by)
 values(o.id,i.id,o.customer_id,p_case_type,trim(p_customer_report),auth.uid()) returning * into result;
 insert into public.store_return_case_events(case_id,actor_id,action,reason,details) values(result.id,auth.uid(),'case.opened',trim(p_reason),jsonb_build_object('case_type',p_case_type,'order_reference',o.reference));
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'store_return_case.open','store_return_case',result.id,trim(p_reason),to_jsonb(result));
 return result;
end; $$;
revoke all on function public.admin_open_store_return_case(uuid,text,text,text) from public,anon;
grant execute on function public.admin_open_store_return_case(uuid,text,text,text) to authenticated;

create or replace function public.admin_assess_store_return_case(p_case_id uuid,p_received integer,p_condition text,p_resale_eligible boolean,p_resolution text,p_refund_piasters bigint,p_reference text,p_notes text,p_reason text)
returns public.store_return_cases language plpgsql security definer set search_path='' as $$
declare c public.store_return_cases; i public.store_order_items; result public.store_return_cases; verified_total bigint;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if char_length(trim(coalesce(p_reason,'')))<3 or p_received<0 or p_condition not in ('unassessed','sealed','good','used','damaged','unsellable') or p_resolution not in ('refund','exchange','replacement','store_credit','no_action') or p_refund_piasters<0 then raise exception 'invalid_assessment'; end if;
 select * into c from public.store_return_cases where id=p_case_id for update;
 if not found or c.status not in ('open','received') then raise exception 'case_not_assessable'; end if;
 select * into i from public.store_order_items where id=c.order_item_id for update;
 if p_received>i.quantity then raise exception 'received_quantity_exceeds_purchased'; end if;
 if p_refund_piasters>i.line_total_piasters then raise exception 'refund_exceeds_item_total'; end if;
 if p_resolution='refund' then select coalesce(sum(amount_piasters),0) into verified_total from public.store_payments where order_id=c.order_id and status='verified'; if p_refund_piasters>verified_total then raise exception 'refund_exceeds_verified_payment'; end if; end if;
 update public.store_return_cases set status='assessed',quantity_received=p_received,condition=p_condition,resale_eligible=p_resale_eligible,resolution=p_resolution,refund_amount_piasters=p_refund_piasters,external_reference=nullif(trim(p_reference),''),internal_notes=nullif(trim(p_notes),''),restock_quantity=0,received_at=case when p_received>0 then coalesce(received_at,now()) else received_at end,assessed_by=auth.uid(),assessed_at=now(),updated_at=now() where id=c.id returning * into result;
 insert into public.store_return_case_events(case_id,actor_id,action,reason,details) values(c.id,auth.uid(),'case.assessed',trim(p_reason),jsonb_build_object('quantity_received',p_received,'condition',p_condition,'resale_eligible',p_resale_eligible,'resolution',p_resolution,'refund_amount_piasters',p_refund_piasters));
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'store_return_case.assess','store_return_case',c.id,trim(p_reason),to_jsonb(c),to_jsonb(result));
 return result;
end; $$;
revoke all on function public.admin_assess_store_return_case(uuid,integer,text,boolean,text,bigint,text,text,text) from public,anon;
grant execute on function public.admin_assess_store_return_case(uuid,integer,text,boolean,text,bigint,text,text,text) to authenticated;

create or replace function public.admin_complete_store_return_case(p_case_id uuid,p_restock_quantity integer,p_reason text)
returns public.store_return_cases language plpgsql security definer set search_path='' as $$
declare c public.store_return_cases; i public.store_order_items; v public.store_variants; result public.store_return_cases;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'reason_required'; end if;
 select * into c from public.store_return_cases where id=p_case_id for update;
 if not found or c.status<>'assessed' then raise exception 'case_not_assessed'; end if;
 if p_restock_quantity<0 or p_restock_quantity>c.quantity_received then raise exception 'invalid_restock_quantity'; end if;
 if p_restock_quantity>0 and (not c.resale_eligible or c.condition not in ('sealed','good')) then raise exception 'item_not_eligible_for_restock'; end if;
 select * into i from public.store_order_items where id=c.order_item_id for update;
 select * into v from public.store_variants where id=i.variant_id for update;
 if not found then raise exception 'store_variant_missing'; end if;
 if p_restock_quantity>0 then update public.store_variants set stock_quantity=stock_quantity+p_restock_quantity,updated_at=now() where id=v.id; insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,c.order_id,'restocked',p_restock_quantity,trim(p_reason),auth.uid()); end if;
 if c.quantity_received>p_restock_quantity then insert into public.inventory_movements(variant_id,order_id,movement_type,quantity,reason,actor_id) values(v.id,c.order_id,'damaged',-(c.quantity_received-p_restock_quantity),'Received return not approved for restock: '||trim(p_reason),auth.uid()); end if;
 update public.store_return_cases set status='completed',restock_quantity=p_restock_quantity,completed_by=auth.uid(),completed_at=now(),updated_at=now() where id=c.id returning * into result;
 insert into public.store_return_case_events(case_id,actor_id,action,reason,details) values(c.id,auth.uid(),'case.completed',trim(p_reason),jsonb_build_object('restock_quantity',p_restock_quantity,'unsellable_quantity',c.quantity_received-p_restock_quantity,'resolution',c.resolution,'refund_amount_piasters',c.refund_amount_piasters));
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(auth.uid(),'store_return_case.complete','store_return_case',c.id,trim(p_reason),to_jsonb(c),to_jsonb(result));
 return result;
end; $$;
revoke all on function public.admin_complete_store_return_case(uuid,integer,text) from public,anon;
grant execute on function public.admin_complete_store_return_case(uuid,integer,text) to authenticated;
commit;

-- END 202612110013_store_return_cases.sql

-- BEGIN 202612110014_trip_reminders.sql
begin;
create table public.trip_reminder_deliveries(
 booking_id uuid not null references public.bookings(id) on delete restrict,
 reminder_days integer not null check(reminder_days in (7,3,1)),
 customer_id uuid not null references public.profiles(id) on delete restrict,
 trip_id uuid not null references public.trips(id) on delete restrict,
 departure_at timestamptz not null,delivered_at timestamptz not null default now(),
 delivery_channel text not null default 'in_app' check(delivery_channel='in_app'),
 primary key(booking_id,reminder_days)
);
alter table public.trip_reminder_deliveries enable row level security;
create policy "customers and admins read reminder history" on public.trip_reminder_deliveries for select to authenticated using(customer_id=(select auth.uid()) or (select public.is_active_admin()));
grant select on public.trip_reminder_deliveries to authenticated;

create or replace function public.process_due_trip_reminders()
returns integer language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
 with due as (
   select b.id booking_id,b.customer_id,t.id trip_id,t.departure_at,b.reference,t.name_en,t.name_ar,v.days
   from public.bookings b join public.trips t on t.id=b.trip_id
   cross join (values (7),(3),(1)) as v(days)
   where b.status='confirmed' and t.departure_at>now()
     and now() between t.departure_at-(v.days::text||' days')::interval-interval '12 hours'
       and t.departure_at-(v.days::text||' days')::interval+interval '12 hours'
     and not exists(select 1 from public.trip_reminder_deliveries d where d.booking_id=b.id and d.reminder_days=v.days)
 ), recorded as (
   insert into public.trip_reminder_deliveries(booking_id,reminder_days,customer_id,trip_id,departure_at)
   select booking_id,days,customer_id,trip_id,departure_at from due
   on conflict(booking_id,reminder_days) do nothing
   returning booking_id,reminder_days,customer_id,trip_id
 )
 insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id)
 select r.customer_id,'booking',
   jsonb_build_object('en',r.reminder_days||'-day trip reminder','ar','تذكير بالرحلة قبل '||r.reminder_days||' أيام'),
   jsonb_build_object('en','Your trip '||coalesce(t.name_en,t.name_ar,'')||' departs on '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' (Egypt time). Review the meeting point and trip details in your account.','ar','موعد رحلتك '||coalesce(t.name_ar,t.name_en,'')||' هو '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' بتوقيت مصر. راجع نقطة التجمع والتفاصيل في حسابك.'),
   '/account#booking-'||r.booking_id::text,'trip_reminder',r.booking_id
 from recorded r join public.trips t on t.id=r.trip_id;
 get diagnostics affected=row_count;
 return affected;
end; $$;
revoke all on function public.process_due_trip_reminders() from public,anon,authenticated;

create or replace function public.admin_send_trip_reminder(p_booking_id uuid,p_days integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings;t public.trips;delivery public.trip_reminder_deliveries;
begin
 if not public.is_active_admin() then raise exception 'not_authorized' using errcode='42501'; end if;
 if p_days not in (7,3,1) or char_length(trim(coalesce(p_reason,'')))<3 then raise exception 'valid_reminder_window_and_reason_required'; end if;
 select * into b from public.bookings where id=p_booking_id for update;
 if not found or b.status<>'confirmed' then raise exception 'confirmed_booking_required'; end if;
 select * into t from public.trips where id=b.trip_id for update;
 if not found or t.departure_at<=now() or not (now() between t.departure_at-(p_days::text||' days')::interval-interval '12 hours' and t.departure_at-(p_days::text||' days')::interval+interval '12 hours') then raise exception 'outside_trip_reminder_window'; end if;
 insert into public.trip_reminder_deliveries(booking_id,reminder_days,customer_id,trip_id,departure_at) values(b.id,p_days,b.customer_id,t.id,t.departure_at) on conflict(booking_id,reminder_days) do nothing returning * into delivery;
 if not found then raise exception 'trip_reminder_already_delivered'; end if;
 insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
 values(b.customer_id,'booking',jsonb_build_object('en',p_days||'-day trip reminder','ar','تذكير بالرحلة قبل '||p_days||' أيام'),jsonb_build_object('en','Your trip '||coalesce(t.name_en,t.name_ar,'')||' departs on '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' (Egypt time). Review the meeting point and trip details in your account.','ar','موعد رحلتك '||coalesce(t.name_ar,t.name_en,'')||' هو '||to_char(t.departure_at at time zone 'Africa/Cairo','DD Mon YYYY HH24:MI')||' بتوقيت مصر. راجع نقطة التجمع والتفاصيل في حسابك.'),'/account#booking-'||b.id::text,'trip_reminder',b.id,auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,after_data) values(auth.uid(),'trip.reminder.manual','booking',b.id,trim(p_reason),jsonb_build_object('days_before_departure',p_days));
end; $$;
revoke all on function public.admin_send_trip_reminder(uuid,integer,text) from public,anon;
grant execute on function public.admin_send_trip_reminder(uuid,integer,text) to authenticated;

do $$
begin
 if to_regnamespace('cron') is not null then
   execute 'select cron.unschedule(jobid) from cron.job where command = ''select public.process_due_trip_reminders();''';
   execute 'select cron.schedule(''egypt-discovery-trip-reminders'',''0 * * * *'',''select public.process_due_trip_reminders();'')';
 end if;
end $$;
commit;

-- END 202612110014_trip_reminders.sql

-- BEGIN 202612110015_store_reviews.sql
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

-- END 202612110015_store_reviews.sql

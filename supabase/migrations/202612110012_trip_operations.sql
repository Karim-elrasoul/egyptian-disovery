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

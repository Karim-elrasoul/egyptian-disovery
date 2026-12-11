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

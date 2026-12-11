begin;

create table public.customer_notifications (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check(category in ('booking','payment','cancellation','store_order','support','system')),
  title jsonb not null,
  body jsonb not null,
  href text not null,
  entity_type text not null,
  entity_id uuid not null,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index customer_notifications_unread_idx on public.customer_notifications(customer_id,created_at desc) where read_at is null;

create or replace function public.notify_booking_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare customer uuid; booking_reference text; title jsonb; body jsonb; category text:='booking';
begin
  select b.customer_id,b.reference into customer,booking_reference from public.bookings b where b.id=new.booking_id;
  if customer is null then return new; end if;
  case new.to_status::text
    when 'requested' then title:='{"en":"Trip request received","ar":"تم استلام طلب الرحلة"}'::jsonb;body:=jsonb_build_object('en','Your request '||booking_reference||' is awaiting agency review. It does not reserve seats.','ar','طلبك '||booking_reference||' بانتظار مراجعة الوكالة ولا يحجز مقاعد.');
    when 'approved_awaiting_payment' then title:='{"en":"Trip request accepted","ar":"تم قبول طلب الرحلة"}'::jsonb;body:=jsonb_build_object('en','Booking '||booking_reference||' was accepted. Review the amount and payment deadline in your account.','ar','تم قبول الحجز '||booking_reference||'. راجع المبلغ وموعد الدفع في حسابك.');category:='payment';
    when 'rejected' then title:='{"en":"Trip request update","ar":"تحديث طلب الرحلة"}'::jsonb;body:=jsonb_build_object('en','The agency reviewed booking '||booking_reference||'. See the reason in your account.','ar','راجعت الوكالة الحجز '||booking_reference||'. راجع السبب في حسابك.');
    when 'confirmed' then title:='{"en":"Trip booking confirmed","ar":"تم تأكيد حجز الرحلة"}'::jsonb;body:=jsonb_build_object('en','Payment was verified for booking '||booking_reference||'.','ar','تم التحقق من الدفع للحجز '||booking_reference||'.');category:='payment';
    when 'cancelled' then title:='{"en":"Trip booking cancelled","ar":"تم إلغاء حجز الرحلة"}'::jsonb;body:=jsonb_build_object('en','Booking '||booking_reference||' was cancelled. Review its cancellation and refund history.','ar','تم إلغاء الحجز '||booking_reference||'. راجع سجل الإلغاء والاسترداد.');category:='cancellation';
    else return new;
  end case;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
    values(customer,category,title,body,'/account#booking-'||new.booking_id::text,'booking',new.booking_id,new.actor_id);
  return new;
end;
$$;

create or replace function public.notify_booking_payment_rejection()
returns trigger language plpgsql security definer set search_path='' as $$
declare booking_reference text;
begin
  if old.status is not distinct from new.status or new.status<>'rejected' then return new; end if;
  if new.booking_id is not null and (exists(select 1 from public.bookings b where b.id=new.booking_id and b.status='cancelled') or exists(select 1 from public.booking_cancellations c where c.booking_id=new.booking_id and c.status='requested')) then return new; end if;
  select reference into booking_reference from public.bookings where id=new.booking_id;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id)
    values(new.customer_id,'payment','{"en":"Payment needs attention","ar":"بيانات الدفع تحتاج إلى مراجعة"}'::jsonb,
      jsonb_build_object('en','The payment for booking '||coalesce(booking_reference,'')||' was not verified. Review the agency note and submit corrected details.','ar','لم يتم التحقق من الدفع للحجز '||coalesce(booking_reference,'')||'. راجع ملاحظة الوكالة وأرسل البيانات المصححة.'),
      '/account#booking-'||coalesce(new.booking_id::text,''),'booking',coalesce(new.booking_id,new.id),new.verified_by);
  return new;
end;
$$;

create or replace function public.notify_trip_cancellation_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare c public.booking_cancellations; booking_reference text; title jsonb; body jsonb;
begin
  if new.event_key not in ('declined','completed') then return new; end if;
  select * into c from public.booking_cancellations where id=new.cancellation_id;
  select reference into booking_reference from public.bookings where id=c.booking_id;
  if new.event_key='declined' then title:='{"en":"Cancellation request declined","ar":"تم رفض طلب الإلغاء"}'::jsonb;body:=jsonb_build_object('en','The agency declined the cancellation request for booking '||booking_reference||'. Review its note in your account.','ar','رفضت الوكالة طلب إلغاء الحجز '||booking_reference||'. راجع الملاحظة في حسابك.');
  else title:='{"en":"Cancellation completed","ar":"اكتمل الإلغاء"}'::jsonb;body:=jsonb_build_object('en','The cancellation for booking '||booking_reference||' was completed. See the affected participants and refund record in your account.','ar','اكتمل إلغاء الحجز '||booking_reference||'. راجع المشاركين وسجل المبلغ المسترد في حسابك.');end if;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(c.customer_id,'cancellation',title,body,'/account#booking-'||c.booking_id::text,'booking_cancellation',c.id,new.actor_id);
  return new;
end;
$$;

create or replace function public.notify_store_order_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare customer uuid; order_reference text; title jsonb; body jsonb; category text:='store_order';
begin
  if new.from_status is not distinct from new.to_status and new.to_status<>'requested' then return new; end if;
  select o.customer_id,o.reference into customer,order_reference from public.store_orders o where o.id=new.order_id;
  if customer is null then return new; end if;
  case new.to_status
    when 'requested' then title:='{"en":"Store order received","ar":"تم استلام طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is awaiting availability review.','ar','الطلب '||order_reference||' بانتظار مراجعة التوافر.');
    when 'approved_awaiting_payment' then title:='{"en":"Store order accepted","ar":"تم قبول طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is ready for manual payment. See the amount and deadline in your account.','ar','الطلب '||order_reference||' جاهز للدفع اليدوي. راجع المبلغ والموعد في حسابك.');category:='payment';
    when 'paid' then title:='{"en":"Store payment verified","ar":"تم التحقق من دفع المتجر"}'::jsonb;body:=jsonb_build_object('en','Payment for order '||order_reference||' was verified.','ar','تم التحقق من الدفع للطلب '||order_reference||'.');category:='payment';
    when 'processing' then title:='{"en":"Store order processing","ar":"طلب المتجر قيد التجهيز"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is being prepared.','ar','يجري تجهيز الطلب '||order_reference||'.');
    when 'ready_for_pickup' then title:='{"en":"Order ready for pickup","ar":"الطلب جاهز للاستلام"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is ready for pickup.','ar','الطلب '||order_reference||' جاهز للاستلام.');
    when 'shipped' then title:='{"en":"Store order shipped","ar":"تم شحن طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' was shipped. Check the tracking details in your account.','ar','تم شحن الطلب '||order_reference||'. راجع بيانات التتبع في حسابك.');
    when 'delivered' then title:='{"en":"Store order delivered","ar":"تم تسليم طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' is marked delivered.','ar','تم تسجيل الطلب '||order_reference||' على أنه تم تسليمه.');
    when 'cancelled' then title:='{"en":"Store order cancelled","ar":"تم إلغاء طلب المتجر"}'::jsonb;body:=jsonb_build_object('en','Order '||order_reference||' was cancelled. Review its refund history in your account.','ar','تم إلغاء الطلب '||order_reference||'. راجع سجل المبلغ المسترد في حسابك.');category:='cancellation';
    else return new;
  end case;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(customer,category,title,body,'/account#store-order-'||new.order_id::text,'store_order',new.order_id,new.actor_id);
  return new;
end;
$$;

create or replace function public.notify_store_cancellation_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare c public.store_order_cancellations; o public.store_orders; title jsonb; body jsonb;
begin
  if new.event_key not in ('declined','completed') then return new; end if;
  select * into c from public.store_order_cancellations where id=new.cancellation_id;
  select * into o from public.store_orders where id=c.order_id;
  if new.event_key='declined' then title:='{"en":"Order cancellation declined","ar":"تم رفض إلغاء الطلب"}'::jsonb;body:=jsonb_build_object('en','The cancellation request for order '||o.reference||' was declined. See the agency note in your account.','ar','تم رفض طلب إلغاء الطلب '||o.reference||'. راجع ملاحظة الوكالة في حسابك.');
  else title:='{"en":"Order cancellation completed","ar":"اكتمل إلغاء الطلب"}'::jsonb;body:=jsonb_build_object('en','The cancellation for order '||o.reference||' is complete. See the refund record in your account.','ar','اكتمل إلغاء الطلب '||o.reference||'. راجع سجل المبلغ المسترد في حسابك.');end if;
  insert into public.customer_notifications(customer_id,category,title,body,href,entity_type,entity_id,actor_id) values(c.customer_id,'cancellation',title,body,'/account#store-order-'||o.id::text,'store_order_cancellation',c.id,new.actor_id);
  return new;
end;
$$;

create trigger notify_booking_event_insert after insert on public.booking_events for each row execute function public.notify_booking_event();
create trigger notify_booking_payment_update after update of status on public.payment_submissions for each row execute function public.notify_booking_payment_rejection();
create trigger notify_booking_cancellation_insert after insert on public.booking_cancellation_events for each row execute function public.notify_trip_cancellation_decision();
create trigger notify_store_order_event_insert after insert on public.store_order_events for each row execute function public.notify_store_order_event();
create trigger notify_store_cancellation_insert after insert on public.store_order_cancellation_events for each row execute function public.notify_store_cancellation_decision();

create or replace function public.mark_customer_notification_read(p_notification_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.customer_notifications set read_at=coalesce(read_at,now()) where id=p_notification_id and customer_id=auth.uid();
end;
$$;
revoke all on function public.mark_customer_notification_read(uuid) from public,anon;
grant execute on function public.mark_customer_notification_read(uuid) to authenticated;

create or replace function public.mark_all_customer_notifications_read()
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='42501'; end if;
  update public.customer_notifications set read_at=now() where customer_id=auth.uid() and read_at is null;
end;
$$;
revoke all on function public.mark_all_customer_notifications_read() from public,anon;
grant execute on function public.mark_all_customer_notifications_read() to authenticated;

alter table public.customer_notifications enable row level security;
create policy "customers read own notifications" on public.customer_notifications for select to authenticated using(customer_id=(select auth.uid()));
grant select on public.customer_notifications to authenticated;

commit;

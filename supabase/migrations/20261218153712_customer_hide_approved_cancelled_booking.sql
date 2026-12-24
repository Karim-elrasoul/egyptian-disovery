begin;

drop function if exists public.admin_hide_cancelled_trip_booking(uuid, text);

create or replace function public.customer_hide_cancelled_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_row public.bookings;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into booking_row
  from public.bookings
  where id = p_booking_id and customer_id = auth.uid()
  for update;

  if not found or booking_row.status <> 'cancelled' then
    raise exception 'booking_not_approved_for_removal' using errcode = '42501';
  end if;
  if booking_row.customer_hidden_at is not null then
    raise exception 'booking_already_removed' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.booking_cancellations as cancellation
    where cancellation.booking_id = booking_row.id
      and cancellation.customer_id = auth.uid()
      and cancellation.status = 'completed'
  ) then
    raise exception 'booking_cancellation_not_approved' using errcode = '42501';
  end if;

  update public.bookings
  set customer_hidden_at = now(), updated_at = now()
  where id = booking_row.id;

  insert into public.booking_events(booking_id, from_status, to_status, actor_id, actor_kind, reason, details)
  values (
    booking_row.id, booking_row.status, booking_row.status, auth.uid(), 'customer',
    'Customer removed the approved cancelled booking from their account.',
    jsonb_build_object('customer_hidden_at', now())
  );
end;
$$;

revoke all on function public.customer_hide_cancelled_booking(uuid) from public, anon;
grant execute on function public.customer_hide_cancelled_booking(uuid) to authenticated;

commit;

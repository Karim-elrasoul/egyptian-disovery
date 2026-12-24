begin;

alter table public.bookings
  add column customer_hidden_at timestamptz;

create or replace function public.admin_hide_cancelled_trip_booking(
  p_booking_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_row record;
begin
  if auth.uid() is null or not public.is_active_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_booking_id is null or coalesce(char_length(btrim(p_reason)), 0) < 3 then
    raise exception 'booking_and_reason_required' using errcode = '22023';
  end if;

  select b.id, b.customer_id, b.reference, b.status, b.trip_id,
         b.customer_hidden_at, t.status as trip_status
  into booking_row
  from public.bookings as b
  join public.trips as t on t.id = b.trip_id
  where b.id = p_booking_id
  for update of b;

  if not found then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;
  if booking_row.trip_status <> 'cancelled' then
    raise exception 'trip_not_cancelled' using errcode = '22023';
  end if;
  if booking_row.customer_hidden_at is not null then
    raise exception 'booking_already_removed' using errcode = '22023';
  end if;

  update public.bookings
  set customer_hidden_at = now(), updated_at = now()
  where id = p_booking_id;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
  values (
    auth.uid(), 'booking.hide_from_customer', 'booking', p_booking_id,
    btrim(p_reason),
    jsonb_build_object('reference', booking_row.reference, 'status', booking_row.status, 'customer_id', booking_row.customer_id, 'trip_id', booking_row.trip_id),
    jsonb_build_object('customer_hidden_at', now())
  );
end;
$$;

revoke all on function public.admin_hide_cancelled_trip_booking(uuid, text) from public, anon;
grant execute on function public.admin_hide_cancelled_trip_booking(uuid, text) to authenticated;

commit;

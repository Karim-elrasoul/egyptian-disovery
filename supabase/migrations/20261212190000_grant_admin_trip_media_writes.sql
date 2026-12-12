-- Table privileges are required in addition to the existing admin-only RLS policy.
-- The policy still restricts these writes to active administrators.
grant insert, update, delete on public.trip_media to authenticated;

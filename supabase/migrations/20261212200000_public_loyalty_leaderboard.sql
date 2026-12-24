begin;

alter table public.profiles
  add column leaderboard_opt_in boolean not null default false,
  add column leaderboard_display_name text
    check (leaderboard_display_name is null or char_length(trim(leaderboard_display_name)) between 2 and 32);

grant update (leaderboard_opt_in, leaderboard_display_name)
  on public.profiles to authenticated;

create or replace function public.get_public_loyalty_leaderboard()
returns table(rank_number bigint, display_name text, points bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with balances as (
    select
      p.leaderboard_display_name as public_name,
      sum(l.points)::bigint as total_points
    from public.profiles p
    join public.loyalty_ledger l on l.customer_id = p.id
    where p.leaderboard_opt_in
      and p.leaderboard_display_name is not null
      and char_length(trim(p.leaderboard_display_name)) between 2 and 32
    group by p.id, p.leaderboard_display_name
    having sum(l.points) > 0
  ), ranked as (
    select
      row_number() over (order by total_points desc, public_name asc) as rank_number,
      public_name,
      total_points
    from balances
  )
  select rank_number, public_name, total_points
  from ranked
  order by rank_number
  limit 10;
$$;

revoke all on function public.get_public_loyalty_leaderboard() from public;
grant execute on function public.get_public_loyalty_leaderboard() to anon, authenticated;

commit;

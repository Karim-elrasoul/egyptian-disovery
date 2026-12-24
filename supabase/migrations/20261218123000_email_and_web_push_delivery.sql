begin;

-- pg_net queues the outbound request so notification inserts stay fast.
create extension if not exists pg_net with schema extensions;

create table public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%'),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  subscription jsonb not null check (jsonb_typeof(subscription) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index push_subscriptions_customer_idx on public.push_subscriptions(customer_id);
alter table public.push_subscriptions enable row level security;
create policy "customers manage their own push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (customer_id = (select auth.uid()))
  with check (customer_id = (select auth.uid()));
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create or replace function public.dispatch_customer_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hook_secret text;
  recipient_email text;
  email_enabled boolean;
  locale text;
  subscriptions jsonb;
begin
  select decrypted_secret into hook_secret
  from vault.decrypted_secrets
  where name = 'notification_delivery_webhook_secret'
  limit 1;
  if hook_secret is null then
    raise warning 'Notification delivery webhook secret is not configured';
    return new;
  end if;

  select coalesce(p.email, u.email), coalesce((p.contact_preferences->>'email_updates')::boolean, false), coalesce(p.preferred_language, 'en')
    into recipient_email, email_enabled, locale
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = new.customer_id;

  select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'subscription', subscription)), '[]'::jsonb)
    into subscriptions
  from public.push_subscriptions
  where customer_id = new.customer_id;

  perform net.http_post(
    url := 'https://egyptian-discovery.vercel.app/api/notification-delivery',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notification-webhook-secret', hook_secret),
    body := jsonb_build_object(
      'notification', to_jsonb(new),
      'recipientEmail', recipient_email,
      'emailEnabled', email_enabled,
      'language', locale,
      'subscriptions', subscriptions
    ),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Could not queue customer notification delivery: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.dispatch_customer_notification() from public, anon, authenticated;

drop trigger if exists dispatch_customer_notification on public.customer_notifications;
create trigger dispatch_customer_notification
  after insert on public.customer_notifications
  for each row execute function public.dispatch_customer_notification();

commit;

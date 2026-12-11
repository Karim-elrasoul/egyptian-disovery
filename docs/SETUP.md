# Development setup and first administrator

## 1. Local run

1. Install Node.js 20 or later.
2. Run `npm install` then `npm run dev` in the repository root.
3. The public homepage runs without Supabase. To use account/admin pages, create a development Supabase project owned by the agency, copy its project URL and anon/publishable key into `.env.local` using the names in `.env.example`, then restart Next.js.
4. Migrations 001–010 were applied to the connected project. For a fresh project, apply all SQL migrations in filename order. On the existing project, apply the combined file `supabase/APPLY_MIGRATIONS_011_TO_015.sql` once and in order. Review the target project before applying it.

## 2. Authentication setup

### Customer email and password

- Customer sign-up and sign-in use email and password; customer SMS/phone-code login is removed.
- Live project check: email/password sign-up is enabled, SMS Auth is off, sign-ups are allowed and email confirmation is on. In Supabase Auth > Email provider, turn off “Confirm email” for immediate personal-use account creation (new addresses will not be verified). If you leave it on, confirmation links and forgotten-password links return to `/auth/callback`; add your local URL and the final Vercel HTTPS callback URL to the Auth redirect allow-list.
- The Supabase Free built-in email sender is best-effort and limited to 2 emails per hour. This may be enough for personal use, but it can delay/block confirmation or password recovery during repeated testing. A custom SMTP provider would be needed for reliable/higher-volume sending.
- The app requires passwords of at least 8 characters. Use a unique password; never reuse the administrator password.

### First administrator

1. From the agency-owned Supabase Auth console, create the initial individual admin with an agency-controlled email and a strong unique password. Disable public email/password sign-up if it is not required for staff onboarding.
2. Copy that Auth user's UUID from the Auth user list.
3. In the SQL editor for the correct project, run this statement with the exact UUID and an agency-approved display name:

```sql
insert into public.admin_identities (user_id, display_name, role_key)
values ('AUTH-USER-UUID-HERE', 'Agency administrator', 'administrator');
```

4. Sign in at `/admin`. The user must enroll and verify a TOTP authenticator before the dashboard or admin RLS policies allow access.
5. Store account recovery details through the agency's approved secure process. This codebase does not yet implement recovery codes, recovery notifications or audited admin recovery; do not use it for production admin access until those are complete.

## 3. Data and storage

The migration intentionally inserts no sample destinations, trips, prices, supplier details, legal text or product data. The owner plans to add trips later, so leave the honest empty/coming-soon state in place until then. Do not publish an empty draft as an actual trip. Before private file upload flows are implemented, create appropriately private storage buckets and object policies; never make participant data, identity documents or payment screenshots public.

## 4. Deployment and secrets

For this personal-use site, use your own Supabase project and Vercel Hobby account. The Vercel project is linked, and the public Supabase URL and publishable key are configured in Development, Preview and Production. No deployment has been made yet and no Git repository is connected; a CLI deploy from this workspace is available. Once the public Vercel URL exists, set `NEXT_PUBLIC_SITE_URL` and add the exact HTTPS callback URL to Supabase Auth's redirect allow-list. Keep secret keys in the deployment platform's secret store; do not put them in source or logs.

The user owns the personal Git repository, domain (if configured), Supabase, Vercel and connector accounts. Keep production secrets exclusively in account-owned secret stores.


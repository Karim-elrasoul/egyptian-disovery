# Egyptian Discovery

A bilingual personal-use Egypt adventure and discovery website for Egyptian Discovery (public phone: 01063022060). It uses Next.js and Supabase Auth/Postgres, and is prepared for Vercel Hobby hosting. The Supabase project URL and public publishable key are configured locally. Migrations 001–015 have been detected through read-only API checks.

## Run the website

Requirements: Node.js 20+ and npm.

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`. Configure `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to enable authentication and live data. Do not put a service-role key in a `NEXT_PUBLIC_` variable or browser code.

## Connect Supabase

The free Supabase project is configured locally. Live API checks return HTTP 200 for the public store-availability endpoint and show the supplier, return, reminder and moderated review tables are present. Do not rerun `supabase/APPLY_MIGRATIONS_011_TO_015.sql` unless a specific missing-object error appears. Authenticated access policies and operational flows still need a hosted sign-in review. Do not use real customer data until the privacy workflows have been reviewed. Free projects can pause after inactivity and do not include automatic backups.

Before public indexing, set `NEXT_PUBLIC_SITE_URL` to the final HTTPS site hostname in Vercel. Until that is set, the sitemap is empty and robots disallows crawling.

Create your individual administrator in Supabase Auth, then insert its Auth user UUID into `public.admin_identities` using the instructions in [SETUP.md](docs/SETUP.md). Admin access requires a TOTP authenticator. The first admin recovery workflow is not implemented yet.

Customer accounts use email and password; SMS/phone-code sign-in was removed. Supabase currently requires email confirmation for new accounts. To avoid confirmation blocking a personal-use sign-up, the owner can turn off “Confirm email” under Supabase Auth's Email provider settings; doing so allows unverified email addresses, while password recovery still needs email sending. Otherwise, new accounts and password resets use Supabase email links through `/auth/callback`. The free built-in email sender is best-effort and limited to 2 messages/hour. Set the Supabase Site URL and allow-list local and final Vercel callback URLs. Booking requests remain disabled until the agency publishes the required bilingual policies. Payment instructions must be configured by the account owner. Payment references are submissions only, not verification.

## Deploy to Vercel

A fresh Vercel Hobby project is linked to the user's account. Both public Supabase variables are set for Development, Preview and Production. The project is not connected to Git; it can be deployed from this workspace with the Vercel CLI. There is no deployment URL yet, so `NEXT_PUBLIC_SITE_URL` and the Supabase Auth callback allow-list still need the generated site URL. No Production deployment has been made while the owner’s earlier choice to finish features first remains in effect.

## Project documents

- [Architecture, phases and provider/cost register](docs/ARCHITECTURE.md)
- [Feature status and remaining work](docs/STATUS.md)
- [Local, Supabase and administrator setup](docs/SETUP.md)
- Database migrations: `supabase/migrations/`

## Quality checks

```powershell
npm run lint
npm run build
```

Both commands have been run in this workspace. A Supabase project-owner database action is still needed to execute migrations and verify RLS and booking/payment workflows against Postgres.

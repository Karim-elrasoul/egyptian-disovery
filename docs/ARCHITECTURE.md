# Egypt Discovery — architecture and delivery plan

## Current baseline

The repository started with one supplied logo and no application source. It now has a Next.js App Router / TypeScript foundation, a responsive Arabic/English landing page, reusable earth-tone CSS tokens, and the initial Supabase schema. There are no real trip, destination, store, legal, or contact records yet. No bookings, payments, OTP deliveries, or external messages are simulated.

## Architecture

- **Web:** Next.js App Router and TypeScript; Vercel preview and release workflow, with agency-owned project and credentials. Route groups will separate public pages, customer account, and the protected admin dashboard.
- **Backend/data:** Supabase Auth and Postgres. Postgres constraints/RPCs own capacity, booking, payment-state and other concurrency-sensitive changes. Client access is protected by RLS; sensitive operations are authorized inside database functions. Service-role secrets never reach the browser.
- **Storage:** Supabase Storage private buckets for payment evidence, participant documents and operational files; public trip media is a separate editorial decision. Signed, scoped access for private files.
- **Language:** independent English/Arabic content values; locale-aware pages and message templates, RTL on Arabic routes and LTR on English routes. Keep user-selected locale and fallback behavior explicit.
- **Money:** integer piastres (`bigint`), with EGP as the only currency. Snapshot names, amounts, discounts, terms and item descriptions at submission time.
- **Identity:** customer email/password via Supabase Auth with email confirmation and recovery links; admin password login plus mandatory TOTP MFA. Admin identity/role rows are separate from customer profile data. Future roles use a permission map, while the first release has one named admin.
- **Integrations:** adapters behind server-side interfaces. An unconfigured adapter returns an explicit unavailable status. No analytics or marketing message before consent.

## Delivery phases and acceptance gates

| Phase | Scope | Gate |
|---|---|---|
| 1. Foundation (in progress) | Brand shell, Arabic/English direction, Supabase schema/RLS, admin and customer auth boundaries, environment/deployment docs | App builds; no secret is bundled client-side; auth and admin MFA can be configured and demonstrated |
| 2. Trips and manual payments | Bilingual destinations/trips, trip filters and pages, participant forms, idempotent requests, serialized seat confirmation, manual payment reference/review, participant-level cancellation/refund history, waitlists and attendance records | Apply migration 009; verify capacity concurrency and request/payment/rejection/cancellation/attendance histories against Supabase |
| 3. Store and fulfillment | Products/variants, cart, atomic stock movements, order snapshots, manual payment, delivery/pickup, internal returns | Inventory concurrency/no oversell; no automatic restock or fake payment confirmation |
| 4. Promotions and loyalty | Promotion eligibility, referrals, ledger-based points and rewards | Duplicate/self-referral/reward protections and ledger audit verified |
| 5. Operations and finance | Support inbox and waitlist have initial workflows; suppliers, costs, checklists, attendance, reminders, reconciled finance reports/exports remain | Role/privacy checks, complete operational histories and report reconciliation |
| 6. Launch hardening | Provider adapters, backups/restore, observability, accessibility, performance, security, bilingual content/legal review, handover | Agency-provided content and credentials; acceptance checklist passes; agency approves release |

No phase is a production release by itself. Each remains explicitly incomplete until its gate is met. The timeline depends on supplied policies, content, integrations, and agency review; no delivery date is invented.

## Provider and cost register (checked 11 Dec 2026)

| Service | Purpose/owner | Initial state and setup | Limits, privacy and future cost |
|---|---|---|---|
| Supabase | User-owned project; Auth, Postgres, private files | Project URL and publishable key configured locally; Auth endpoint responds. Customer auth uses email/password; free built-in email sending is best-effort and capped at 2 emails/hour. | Confirm email settings and callback URLs in the project dashboard; review free-tier capacity, inactivity and backup limits. [Current pricing](https://supabase.com/pricing), [password auth docs](https://supabase.com/docs/guides/auth/passwords) |
| Vercel | User-owned personal hosting | Hobby project linked; Supabase public settings saved for Preview; no deployment. Initial deployment requires Production, so held until feature work and owner review. | Recheck current limits before launch. [Vercel pricing](https://vercel.com/pricing), [Hobby terms](https://vercel.com/legal/terms) |
| WhatsApp | Customer transactional messages | Automated send disabled. Manual contact needs agency-supplied number/link. | No suitable free production sender has been verified; paid WhatsApp Business/API is off. Data sharing/consent and template constraints must be reviewed if enabled later. |
| Maps | Destination and meeting-point exploration | Not connected; map destinations are not invented | Select provider only after current free limits, key restrictions, consent and expected use are reviewed. |
| Email | Transactional fallback/updates | Disabled pending agency domain and free-provider review | No message is sent. Free quotas and deliverability are provider-specific; possible future cost. |
| Authenticator MFA | Admin second factor | TOTP enrollment uses the Authenticator API; enabled at first admin sign-in | TOTP is supported by Supabase Auth's basic MFA. Phone MFA is a separate, paid/advanced option and is not selected. [TOTP guide](https://supabase.com/docs/guides/auth/auth-mfa/totp), [plan comparison](https://supabase.com/pricing) |
| Analytics | Consent-based measurement | Disabled; no tracker/cookie runs | GA4 can be assessed later behind consent. Never send participant, payment, health, or identity data. |
| Storage/CDN | Public trip media and private evidence | Supabase Storage planned; no project configured | Storage/egress quota and backup/retention need a verified project plan; never expose private evidence publicly. |
| Payments | Customer receipts and manual verification | No online gateway; EGP-only manual InstaPay/bank/mobile-wallet methods are agency-configured | References/screenshots are submissions, not verification. An authorized employee checks the real receiving account and records the decision. |

Limits and prices change. Recheck provider terms and Egypt availability before any connection or launch. No paid provider, plan, API or subscription was activated.

## Unresolved launch inputs (kept configurable)

The owner needs to provide the preferred public contact channels and actual numbers/URLs; real destination/trip/store content and media; payment instructions; legal text reviewed by an adviser; configured age/eligibility, capacity, deadline, cancellation/refund, delivery, stock, return, points and retention values; the final Vercel hostname; and approval for the account's launch settings. Do not import or publish demo data as real content.

## Security and operational decisions

- Customer access is scoped to the authenticated profile and its own records. Suppliers never have accounts. Admin access checks a private role table in RLS and in privileged functions. Financial, medical, participant and supplier fields do not belong in public catalogue queries.
- Booking requests are expressly non-reserving. Only a database transaction may confirm seats. Deadline expiry alone never cancels a booking. Payment evidence is private and cannot itself mark a payment verified. Cancellation does not release seats until the authorized workflow completes. Wishlist rows are customer-owned and can save only published trips.
- Store stock reservations, refunds, returns and loyalty will be append-only ledgers/movements, not silent overwrites. Stock restocking needs an assessed, explicit employee action.
- Backup frequency/retention, uptime/error alert provider, legal retention, incident contact and stabilization duration require agency account/policy choices. No unsupported statutory accounting rules are included.

## Cost and ownership

Development can be run locally without a paid account. Vercel Hobby is the intended host for this personal-use site. OTP delivery, email, mapping, WhatsApp, monitoring and storage over included quotas may incur costs; none is enabled. The user should own the repository, domain, Supabase, Vercel and connector accounts.



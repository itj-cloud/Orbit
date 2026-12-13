# Orbit

Run a service business in one place: customers, properties, schedules, jobs, photos, estimates,
invoices, payments, a customer portal and reviews. Built for the office, the field and the customer.

## Status

Milestones done: **M0 Project setup**, **M1 Sign-up, sign-in and business separation** (see `docs/testing-log.md`).
Next: **M2 Onboarding and team**.

## Run it on your computer

Needs Node 22 and Docker.

```bash
npm install
npm run db:start                       # starts the local database; prints local keys
cp apps/web/.env.example apps/web/.env.local
# paste the printed anon key into NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev                            # http://localhost:3000
```

Local emails (sign-up links, password resets) appear at http://127.0.0.1:54324.

## Stack

Next.js (TypeScript, Tailwind) · Supabase (Postgres, Auth, Storage, row-level security) ·
Stripe (Connect Standard for customer payments, Billing for Orbit subscriptions) · Vercel hosting.

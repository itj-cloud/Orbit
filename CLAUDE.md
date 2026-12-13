# Orbit: conventions for every coding session

Orbit is a service-operations platform for local service businesses. Phase 1 is the provider
operating system; Phase 2 (public marketplace) is built later on the same database.
The source of truth for scope is the Claude Doc "Orbit: product and build plan" (milestones M0 to M19,
requirement IDs like FR-JOB-04). Put the requirement IDs a change covers in its pull request.

## Layout

- `apps/web` Next.js app (App Router, TypeScript, Tailwind). Office, field and customer screens.
- `packages/core` shared rules with no I/O: permissions and roles, money, slugs. Unit tested.
- `packages/db` database helpers, generated types, and integration tests against local Supabase.
- `supabase/migrations` SQL migrations; `supabase/tests/database` pgTAP tests.
- `docs/testing-log.md` every check run, expected vs actual; `docs/open-items.md` what's outstanding.

## Tenant rules (never break these)

- Every tenant table has `business_id uuid not null`, row-level security on, and policies that call
  `app.is_member(business_id)` / `app.has_perm(business_id, '<permission>')`.
- Child tables reference parents with composite keys `(business_id, parent_id)`.
- New tables grant nothing by default (default privileges are revoked). Grant exactly what is needed.
- `supabase/tests/database/01_rls_everywhere.sql` fails CI if any public table lacks row-level security.
  Add cross-business checks for every new table to `02_tenant_isolation.sql` or a new pgTAP file.
- The current business comes from `getTenant()` in `apps/web/src/lib/tenant.ts`, which re-reads membership
  from the database. Never trust a business id from a cookie, form or URL without that check.
- The service-role key is server-only (webhooks, scheduled workers). Never import it in client code.
- Role permission lists live in `packages/core/src/permissions.ts` and `app.default_roles()` in SQL.
  `packages/db/test/roles-sync.int.test.ts` fails if they drift.

## Data rules

- Money is integer cents; tax is basis points; quantities have at most 2 decimals. See `packages/core/src/money.ts`.
- Times are `timestamptz` in UTC; local dates use `date`; each business has a time zone.
- Status columns are `text` with CHECK constraints.
- The audit log is append-only. Write to it with `app.write_audit(...)`.

## Product rules

- No paid AI features or usage-based AI APIs (owner's decision, Dec 11 2026).
- Plain, friendly wording in the UI. Large touch targets (min 48px), works at 360px wide.
- Secrets only in environment variables. `.env.example` lists every setting; `src/lib/env.ts` validates them.

## Checks to run before saying something works

```
npm run format:check && npm run lint && npm run typecheck && npm test
npm run db:start            # local Supabase in Docker
npx supabase test db        # row-level security and isolation
npm run test:integration -w @orbit/db
npm run build && npm run start -w @orbit/web
npm run test:integration -w @orbit/web
npm run test:e2e -w @orbit/web   # browser tests (needs Playwright browsers)
```

Record what you ran in `docs/testing-log.md`. Never claim a check passed that you didn't run.

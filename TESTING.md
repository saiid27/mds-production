# Testing

| Suite | Command | Scope |
| --- | --- | --- |
| Static analysis | `npm run lint`, `npm run typecheck` | ESLint (typescript-eslint, react-hooks, ban on `parseFloat`), strict TypeScript |
| Unit & component | `npm test` | Vitest + Testing Library + fake IndexedDB |
| Database | `npm run db:test` | Real PostgreSQL: migrations + SQL assertions + concurrency |
| End-to-end | `npm run test:e2e` | Playwright on the production build (desktop + mobile) |
| Everything except e2e | `npm run check` | |

Current results (2026-12-14): 200 unit/component tests, 472 database assertions in
9 suites plus accounting and commerce concurrency tests, 29 Playwright tests (1 intentionally
skipped on mobile) — all passing.

## Database tests (`supabase/tests`)

`scripts/db-test.sh` creates a **throwaway** PostgreSQL cluster in a temporary
directory (never touches a real database), installs a minimal Supabase shim
(`anon`/`authenticated`/`service_role` roles, `auth.users`, `auth.uid()` from
JWT claims, default privileges), applies every migration, and runs each
`*.test.sql` against a fresh copy. Set `PG_BIN` if the PostgreSQL binaries are
not on `PATH`.

| Suite | Covers |
| --- | --- |
| `10_tenancy_rls` | Organization creation, membership, invitations (hashing, e-mail binding, single use, expiry), cross-tenant isolation on every table, escalation guards, suspension, private function exposure, audit-log immutability |
| `20_accounting_engine` | Drafts, numbering at posting, idempotency, balancing, account rules (header, inactive, control, currency), approval workflow and self-approval, immutability of posted entries, reversals, periods, multi-currency and rounding, MRU/MRO ratio |
| `30_financial_reports` | Trial balance, general ledger, income statement, balance sheet (with current earnings), branch filters, dashboard, year-end close and reopen, permission checks |
| `40_client_writes` | Every direct table write the frontend performs — allowed for the right role, refused for others, privileged columns protected, tenant key immutable, exchange-rate RPC validation |
| `concurrency.sh` | 8 parallel workers × 10 postings: numbers unique and gapless |

## Unit, component and i18n tests

* `src/lib/*.test.ts` — money parsing (locale separators, Arabic-Indic digits,
  strict grouping), Decimal arithmetic, rounding, MRU/MRO, journal totals,
  formatting, CSV injection protection, period ranges, account hierarchy, error
  mapping, offline drafts.
* `src/features/auth/safe-next.test.ts` — open-redirect protection.
* `tests/unit/i18n.test.ts` — identical key sets and placeholders in ar/fr/en,
  complete plural forms, every `ns:key` used in source exists, every dynamic key
  family (navigation, statuses, subtypes, modules, …) is translated, and every
  error code, permission and default role defined in the SQL migrations has a
  translation.
* `tests/unit/components.test.tsx` — RTL switching, permission guard, money
  input normalisation, translated components.

## End-to-end (`tests/e2e`)

Runs against `vite preview` of the production build without a backend: public
pages render in French by default, Arabic switches the document to RTL, the
language switcher works, no horizontal overflow on desktop and mobile, pricing
and legal pages are labelled provisional/draft, unknown routes show a 404, and
the workspace refuses to start without Supabase (no fake login).
Install the browser once with `npx playwright install chromium`.

## Manual checks still required (need a Supabase instance)

- Phone signup with real SMS confirmation, password recovery, MFA enrolment and challenge
- Logo upload and signed URLs (storage policies)
- Full authenticated UI flows: onboarding → journal entry → approval → posting → reports, in all three languages
- Printing reports to PDF in Arabic and French
- PWA install and update prompt on Android/iOS

## Business update verification

`npm run test:bridge` starts the real HTTPS bridge against a temporary loopback
printer socket. It checks Origin, authentication, printer allowlisting and raw
byte delivery; it never represents a physical printer.

`50_subscriptions_billing` covers subscriptions, administrator MFA/permissions,
manual payment processing, expiry, support and print history. `60_session_revocation`
covers authorization, MFA, reason, repeated calls, refresh/session deletion,
unrelated user isolation, immediate JWT denial under RLS and fresh-session access.
New component tests verify that each administrative page denies an unauthorized
role without fetching its protected data. Phone form schemas accept registration
without email and reject malformed phones, weak passwords and SMS codes.

Playwright explicitly clears public Supabase variables for its build, so an
ignored developer `.env.local` cannot accidentally point tests at a real backend.
The production build is restored separately after browser tests. All hosted SMS,
Storage, authenticated browser flows and actual Windows/macOS hardware checks are
still outstanding; see BUSINESS_UPDATE_ACCEPTANCE.md.


Commercial core: 80_commerce_stock_pos.test.sql tests cash sales, POS, stock,
ledger integration, tenant/branch isolation, expiry and cashier cost privacy.
commerce-concurrency.sh races two sales against one unit; exactly one may commit.
commerce-checkout.test.tsx verifies timeout retries retain their key and printing
does not post a second sale. No customer financial records are used by local tests.

## Integrated commercial cycle

See [COMMERCE.md](COMMERCE.md). Suite 90 tests credit purchases/sales, mixed
payments, collections, overpayments, credit notes, cash refunds, fractional
rounding, immutable snapshots, original account mappings, expired read-only
export and permission boundaries. Commerce concurrency races collections and
returns as well as the last stock unit. Component tests cover reload recovery,
cancellation tombstones and credit checkout, plus invoice printing, collection
retry keys and selected return quantities.

A Chromium check generated valid Arabic PDFs with 100 item rows in A4, A5,
80mm and 58mm and inspected an A4 PDF raster preview. This verifies document
generation, not physical paper output. The real printer model is still needed.

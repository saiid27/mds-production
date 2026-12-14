# Implementation status

_Last updated: 2026-12-14 — version 0.1.0 (pre-release)._

Legend: ✅ complete and tested · 🟡 partial · ⏳ pending

> Not production-ready. Professional accounting validation, a security review,
> legal review of the public legal pages and confirmed pricing are required
> before handling real financial data.

## Verification (latest run)

| Check | Result |
| --- | --- |
| `npm run lint` | ✅ 0 problems |
| `npm run typecheck` | ✅ |
| `npm test` (Vitest) | ✅ 200 tests |
| `npm run db:test` (PostgreSQL 18, migrations + SQL suites) | ✅ 472 assertions, 9 suites + accounting/commerce concurrency tests |
| `npm run test:e2e` (Playwright, desktop + mobile) | ✅ 29 passed, 1 skipped by design |
| `npm run build` | ✅ |

## Phase 1 — Foundation

| Item | Status | Notes |
| --- | --- | --- |
| Project setup (React, strict TS, Vite, Tailwind, ESLint, Vitest, Playwright, CI) | ✅ | `.github/workflows/ci.yml` (web, database, e2e jobs) |
| Design system, light/dark theme, responsive layout | ✅ | Radix-based components, brand tokens, print styles |
| i18n ar/fr/en with RTL | ✅ | 7 namespaces; parity, placeholder and coverage tests |
| Supabase Auth: sign-up with confirmation, sign-in, reset, callback | ✅ | Needs manual verification on a Supabase instance |
| TOTP MFA enrolment, password change, global sign-out | ✅ | MFA optional for platform administrators and organization users |
| Organizations, settings, onboarding wizard with industry presets | ✅ | 19 industries, 5 chart templates |
| Branches (HQ + additional), branch switcher, branch-scoped roles | ✅ | |
| RBAC: 47 permissions, 14 seeded roles + owner + platform admin, custom roles, escalation guards | ✅ | See [PERMISSIONS.md](PERMISSIONS.md) |
| Invitations (hashed token, verified phone/email bound, expiry) | 🟡 | Phone-bound links shared manually; delivery is not automated |
| Row Level Security and tenant isolation | ✅ | Plus composite FKs, immutable tenant key, column grants |
| Audit trail (append-only) + viewer | ✅ | No CSV export of the audit log yet |
| Organization files (logo) in private storage | 🟡 | Policies not testable in the local harness |
| Public website and draft legal pages | ✅ | Legal pages are drafts; prices provisional |
| PWA (installable shell, update prompt, local drafts) | ✅ | Offline posting intentionally unsupported |
| Departments | 🟡 | Table, RLS and journal dimension exist; no management UI |
| Platform administration UI | 🟡 | Pages implemented, local permission tests; hosted MFA/flows need staging checks |
| Subscriptions / billing | 🟡 | Trial/manual evidence approval implemented and locally tested; hosted verification pending |

## Phase 2 — Accounting engine

| Item | Status | Notes |
| --- | --- | --- |
| Chart of accounts (hierarchy, types/subtypes, control/system accounts, translations) | ✅ | |
| Journal entries: drafts, submit, approve/reject, post, reverse, duplicate, delete draft | ✅ | |
| Maker-checker and self-approval control | ✅ | |
| Gapless numbering, idempotency, concurrency safety | ✅ | |
| Fiscal years, monthly periods, period close, year-end close and reopen | ✅ | |
| Multi-currency (rates, MRU/MRO fixed ratio, rounding residual) | ✅ | |
| Cost centres | ✅ | |
| Trial balance, general ledger, income statement (+ comparison), balance sheet (+ comparison) | ✅ | Print to PDF and CSV |
| Dashboard with KPIs and charts from posted data | ✅ | Empty state when no data — nothing simulated |
| Integrity check | ✅ | |
| Cash-flow statement | ⏳ | |
| Realised / unrealised FX gains and losses, revaluation | ⏳ | |
| Recurring entries / templates | ⏳ | |
| Attachments on journal entries | ⏳ | Storage area prepared (`documents.manage`) |
| XLSX and native PDF export | ⏳ | Browser print-to-PDF and CSV available |
| Opening-balance assistant | 🟡 | Possible via an "Opening balances" entry type; no guided import |
| Bulk import of accounts/entries | ⏳ | |

## Phases 3–9

Phases 3–4 are partial: operational stock, cash/credit sales, purchases, customer/supplier balances, collections, sales returns and the invoice register are implemented. See [COMMERCE.md](COMMERCE.md) for verified scope and remaining workflows. Other phases remain as listed in [ROADMAP.md](ROADMAP.md); unavailable modules retain planned navigation.

## Known limitations

* No independent accounting review; chart templates are generic and claim no
  compliance with a national standard. No tax rates are preconfigured.
* Control accounts (receivables, payables, inventory) are reserved for
  sub-ledger postings and are rejected in manual, opening, adjustment and
  accrual entries. Inventory opening quantities and costs are supported. Imported opening
  receivables/payables are not supported yet.
  This needs a product decision (see Next steps).
* Supabase TypeScript types are not generated yet (`npm run db:types`); the
  service layer uses hand-written domain types.
* Storage policies are verified only on a real Supabase instance.
* Invitation e-mails are not sent automatically.
* Edge Functions (MDS AI) are not implemented; `supabase/config.toml` declares none.
* Rate limiting relies on Supabase defaults.
* The large `charts` chunk (Recharts) is loaded only on the dashboard route.

## Next steps

1. Run the manual checks in [TESTING.md](TESTING.md#manual-checks-still-required-need-a-supabase-instance) against a staging Supabase project.
2. Decide how opening balances for control accounts are recorded before phase 3
   (e.g. an `opening` exception for control accounts restricted to the
   opening-balance date, or sub-ledger opening documents).
3. Phase 3: customers/suppliers sub-ledgers, invoices and payments posting to
   control accounts through the engine.

## Business update — local only

See CHECKPOINT_BUSINESS_UPDATE.md for exact scope and verification. Printer
profiles, HTML/ESC-POS receipts and an authenticated local bridge are implemented.
SMS provider selection is pending (user has not selected a provider); actual SMS
and hardware communication are unverified. No hosted migrations, GitHub push or
production deployment was performed. Phase 3 and Phase 4 have not passed acceptance
and are not reported as implemented.


## Commercial operational core

Sales, inventory, warehouses and online POS now have real pages and RPCs instead
of planned placeholders. Paid activation enables sales/inventory/POS. The core
supports actual items, valued opening stock, paid replenishment, cash checkout,
receipts and atomic ledger posting. See COMMERCE.md for setup and limitations;
phases 3/4 remain partial. No test stock or sales are seeded into customer data.

# MDS ERP Production

**Smart Accounting. Complete Control.**

A multi-tenant accounting and ERP web application for Mauritanian businesses,
designed for international use. Arabic (RTL), French and English; MRU base
currency with USD, EUR, XOF, MAD, GBP and the legacy MRO (10 MRO = 1 MRU).

> **Status — pre-release.** Phases 1 (foundation) and 2 (accounting engine) are
> implemented and tested. Core cash sales, stock and online POS are now implemented. Broader commercial modules remain
> planned — see [ROADMAP.md](ROADMAP.md) and [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
> The software has **not** undergone professional accounting or security
> validation and must not be relied on for statutory reporting until it has.

## Stack

| Layer | Technology |
| --- | --- |
| UI | React 19, strict TypeScript, Vite, Tailwind CSS 4, Radix UI (shadcn-style components), Lucide |
| State | TanStack Query (server state), Zustand (UI preferences only) |
| Forms | React Hook Form + Zod |
| Money | `decimal.js` on the client, `NUMERIC` in PostgreSQL — no floating point |
| i18n | i18next (ar / fr / en), logical CSS properties for RTL |
| Backend | Supabase: PostgreSQL, Auth, Storage, Row Level Security, RPC |
| Hosting | Vercel (static SPA + security headers) |
| PWA | vite-plugin-pwa: shell precache only, financial data never cached |

There is no separate application server: all business rules that matter
(balancing, numbering, permissions, period locks) are enforced **inside
PostgreSQL** by `SECURITY DEFINER` functions, triggers and RLS policies.

## Quick start

Requirements: Node 24+, npm 11+, PostgreSQL 15+ binaries (for `db:test`), and a
Supabase project (cloud or `supabase start`) to run the application.

```bash
npm ci
cp .env.example .env.local        # fill VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
supabase db push                  # or: supabase start && supabase db reset (local)
npm run dev                       # http://localhost:5173
```

Without Supabase variables the public website works, and the application area
shows a "backend not configured" screen. There is no offline or simulated login.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Typecheck and production build (`dist/`) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm test` | Vitest unit, component and i18n coverage tests |
| `npm run test:e2e` | Playwright: public pages, RTL, responsive layout |
| `npm run db:test` | Applies all migrations to a throwaway PostgreSQL cluster and runs the SQL test-suite |
| `npm run db:types` | Regenerates Supabase TypeScript types (requires Supabase CLI) |
| `npm run check` | typecheck + lint + unit tests + database tests |

## Repository layout

```
src/
  app/            router, providers, navigation model, PWA prompt
  components/     ui primitives, layout, forms, tables, charts
  features/       auth, onboarding, organizations, dashboard, accounting, reports, settings, marketing
  services/       the only modules that talk to Supabase (RPC / tables)
  lib/            money (Decimal), formatting, CSV, offline drafts, errors
  locales/        ar / fr / en JSON namespaces
supabase/
  migrations/     schema, RLS, accounting engine, reports, storage, hardening
  tests/          SQL test-suite (tenancy, engine, reports, client writes) + concurrency test
tests/            unit (i18n coverage, components) and e2e (Playwright)
```

## Documentation

[ARCHITECTURE](ARCHITECTURE.md) · [DATABASE_SCHEMA](DATABASE_SCHEMA.md) ·
[ACCOUNTING_ENGINE](ACCOUNTING_ENGINE.md) · [SECURITY](SECURITY.md) ·
[PERMISSIONS](PERMISSIONS.md) · [API_DOCUMENTATION](API_DOCUMENTATION.md) ·
[DEPLOYMENT](DEPLOYMENT.md) · [TESTING](TESTING.md) · [ROADMAP](ROADMAP.md) ·
[CHANGELOG](CHANGELOG.md) · [IMPLEMENTATION_STATUS](IMPLEMENTATION_STATUS.md)

## Disclaimer

Chart-of-accounts templates are generic starting points. MDS ERP Production does
not claim compliance with any national accounting standard or tax regulation;
configuration should be reviewed by a qualified accountant. Legal pages on the
public site are drafts pending legal review. Displayed prices are provisional
and should be reviewed before launch. Subscription payments now use manual evidence review; no card processing is implemented.

## Business update (local validation)

Phone/password merchants, one-calendar-month trials, manual subscription payment
reviews, platform administration with optional MFA, support and printer profiles are now
implemented locally. Apply migrations through `20261215000600` to staging before
using this update. SMS remains disabled until a provider is selected and configured.
Physical printers and hosted Auth/Storage have not been verified.

See [checkpoint](CHECKPOINT_BUSINESS_UPDATE.md), [phone setup](PHONE_AUTHENTICATION.md),
[administration](PLATFORM_ADMINISTRATION.md), [billing](SUBSCRIPTIONS_BILLING.md),
[printers](PRINTER_INTEGRATION.md), and [integration acceptance](BUSINESS_UPDATE_ACCEPTANCE.md).

See [COMMERCE.md](COMMERCE.md) for cash sales, stock, POS, setup and current limits.

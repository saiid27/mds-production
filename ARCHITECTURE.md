# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>features/*] --> SVC[services/*]
    UI --> IDB[(IndexedDB<br/>local drafts)]
    SW[Service worker<br/>shell precache]
  end
  SVC -- HTTPS, JWT --> PR[PostgREST / RPC]
  SVC -- HTTPS, JWT --> AUTH[Supabase Auth]
  SVC -- signed URLs --> ST[Supabase Storage]
  PR --> PG[(PostgreSQL<br/>RLS + SECURITY DEFINER RPC)]
  ST --> PG
```

* **No custom backend.** The browser talks to Supabase with the user's JWT.
  Every authorisation decision is re-made in PostgreSQL (RLS policies and
  permission checks inside RPC functions). The UI hides what a role cannot do
  purely for ergonomics.
* **Server-authoritative accounting.** The client never sends totals, base
  amounts, entry numbers or statuses that the server trusts. It sends line
  amounts as decimal strings; PostgreSQL validates, converts, rounds, balances,
  numbers and posts.

## Frontend

| Concern | Approach |
| --- | --- |
| Structure | Feature folders (`src/features/<feature>`); shared UI in `src/components` |
| Data access | Only `src/services/*` import the Supabase client. Pages use TanStack Query hooks |
| Server state | TanStack Query; the cache is cleared on sign-out |
| Client state | Zustand for UI preferences (theme, sidebar) and the selected organization/branch per user |
| Workspace | `AppLayout` resolves the current organization, permissions (`my_permissions` RPC) and enabled modules into `WorkspaceContext { organization, branchId, can, isModuleEnabled }` |
| Routing | React Router with route-level code splitting (`src/app/router.tsx`) |
| Forms | React Hook Form + Zod; validation messages are i18n keys |
| Money | `src/lib/money.ts` (Decimal.js). Amounts are kept as strings in inputs, parsed with locale-aware rules (Arabic-Indic digits, `,`/`.` separators), serialised as exact decimal strings |
| i18n | Namespaces `common, marketing, auth, app, accounting, reports, errors, admin, billing, printing`. Keys are always fully-qualified (`t('ns:key')`) so tests can scan the source. Arrays (marketing content) are read with `returnObjects` |
| RTL | `<html dir>` follows the language; layout uses logical utilities (`ms-*`, `ps-*`, `start-*`), icons that imply direction are mirrored with `rtl:rotate-180`; Radix receives the direction through `Direction.Provider` |
| Errors | Server raises stable codes (`P0001` + code). `lib/errors.ts` maps codes and SQLSTATEs to `errors:*` messages; unknown errors show a generic message (no raw database text) |
| Offline | Service worker precaches the static shell only (`runtimeCaching: []`). The journal editor autosaves a local draft in IndexedDB keyed by `user:org:kind:id`; drafts are cleared on sign-out. Saving/posting always requires the network |
| Printing | Reports render a print-only header (organization, logo, period, currency, branch, timestamp) and use `window.print()` for PDF |

## Backend (PostgreSQL / Supabase)

* `public` schema: tables exposed through PostgREST, all with RLS enabled.
* `private` schema: helper functions (`is_member`, `has_permission`,
  `post_entry`, …) — not exposed by the API and not executable by `anon`.
* Every RPC is `SECURITY DEFINER` with `set search_path = ''` and
  fully-qualified names; it starts by authenticating (`auth.uid()`) and checking
  permissions on the organization it touches.
* Direct client writes are allowed only on reference data (accounts, cost
  centres, branches, organization profile, own profile) with column-level
  grants; journals, periods, rates, roles, memberships and invitations are
  written exclusively via RPC.
* Append-only audit log fed by triggers and RPCs.

See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md), [ACCOUNTING_ENGINE.md](ACCOUNTING_ENGINE.md)
and [SECURITY.md](SECURITY.md).

## Multi-tenancy

Every business row carries `organization_id`. Isolation is enforced by:

1. RLS policies using `private.is_member(org)` / `private.has_permission(org, code)`;
2. composite foreign keys `(organization_id, id)` so a row can only reference
   rows of the same organization;
3. an `organization_id` immutability trigger on every tenant table;
4. RPCs that derive the organization from the target row, never from the
   client alone.

Branch-level restriction: a role assignment may be limited to one branch
(`member_roles.branch_id`); journal lines on a branch require
`private.has_branch_access`.

## Subscription, platform and printing update

`features/billing` exposes restricted-mode renewal and support; subscription
permissions are recomputed in PostgreSQL on every operation. `/admin` has a
separate context with active-role and permission checks; platform permissions are separate from tenant
roles. Administrative mutations use RPCs and platform audit logs.

Printing commits no business transaction. `printDocument` renders an existing
receipt, sends it via browser/WebUSB/Web Serial/authenticated loopback bridge,
and records the attempt. `scripts/printing-bridge` is a workstation process,
not an application backend or public network service. See PRINTER_INTEGRATION.md.
Session revocation gates ERP RLS by revoked JWT session IDs.

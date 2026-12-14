# Database schema

PostgreSQL (Supabase). Migrations live in `supabase/migrations` and are applied
in filename order:

| Migration | Content |
| --- | --- |
| `…000100_foundation` | `private` schema, error helper, currencies, permission catalogue, append-only audit log |
| `…000200_identity_organizations` | profiles, organizations, settings, members, branches, departments, roles, invitations, modules, sequences, idempotency keys, RLS helpers and policies |
| `…000300_accounting_schema` | fiscal years/periods, accounts, cost centres, exchange rates, journal entries and lines, immutability guards |
| `…000400_accounting_engine` | posting engine and journal/period RPCs |
| `…000500_organization_services` | chart-of-accounts templates, default roles, organization creation, invitations, role/member management |
| `…000600_accounting_reports` | trial balance, general ledger, income statement, balance sheet, dashboard, integrity check |
| `…000700_storage` | private `organization-files` bucket and path-based policies |
| `…000800_write_hardening` | tenant-key immutability, column-level write grants, exchange-rate RPC, HQ/logo constraints |

## Entity relationships

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : has
  ORGANIZATIONS ||--|| ORGANIZATION_SETTINGS : configures
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : has
  AUTH_USERS ||--o{ ORGANIZATION_MEMBERS : joins
  ORGANIZATION_MEMBERS ||--o{ MEMBER_ROLES : holds
  ROLES ||--o{ MEMBER_ROLES : granted
  ROLES ||--o{ ROLE_PERMISSIONS : includes
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : referenced
  BRANCHES ||--o{ MEMBER_ROLES : "scopes (optional)"
  ORGANIZATIONS ||--o{ BRANCHES : has
  ORGANIZATIONS ||--o{ INVITATIONS : issues
  ORGANIZATIONS ||--o{ ORGANIZATION_MODULES : enables
  ORGANIZATIONS ||--o{ FISCAL_YEARS : has
  FISCAL_YEARS ||--o{ FISCAL_PERIODS : "split into"
  ORGANIZATIONS ||--o{ ACCOUNTS : "chart of accounts"
  ACCOUNTS ||--o{ ACCOUNTS : parent
  ORGANIZATIONS ||--o{ JOURNAL_ENTRIES : records
  FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : contains
  JOURNAL_ENTRIES ||--|{ JOURNAL_ENTRY_LINES : "has ≥ 2"
  ACCOUNTS ||--o{ JOURNAL_ENTRY_LINES : posted_to
  COST_CENTERS ||--o{ JOURNAL_ENTRY_LINES : analyses
  BRANCHES ||--o{ JOURNAL_ENTRY_LINES : "branch dimension"
  JOURNAL_ENTRIES |o--o| JOURNAL_ENTRIES : reverses
  CURRENCIES ||--o{ EXCHANGE_RATES : priced
  ORGANIZATIONS ||--o{ AUDIT_LOGS : audited
```

## Tables

### Global reference data (read-only for clients)

| Table | Notes |
| --- | --- |
| `currencies` | MRU, MRO (legacy), USD, EUR, XOF (0 decimals), MAD, GBP; `decimal_places` drives precision checks |
| `permissions` | 47 permission codes grouped by module — see [PERMISSIONS.md](PERMISSIONS.md) |
| `coa_template_accounts` | 66 trilingual template rows tagged by template (`general`, `commerce`, `services`, `manufacturing`, `nonprofit`) |

### Identity and organizations

| Table | Key columns / rules |
| --- | --- |
| `profiles` | 1:1 with `auth.users`, created by trigger. Users update only their own row (`full_name, phone, preferred_language, avatar_path, last_organization_id`) |
| `platform_admins` | Platform operators (no client writes) |
| `organizations` | `base_currency`, `industry`, `accounting_basis`, `country_code`, profile fields. Clients may update profile columns only; `logo_path` must be inside `<org_id>/branding/` |
| `organization_settings` | `require_journal_approval`, `allow_self_approval`, `journal_number_prefix`, `invoice_number_prefix`, `retained_earnings_account_id`, … |
| `organization_members` | `(organization_id, user_id)` unique, `is_owner`, `status` (`active`/`suspended`) |
| `branches` | One headquarters per organization (partial unique index); HQ cannot be deactivated |
| `departments` | Optional dimension |
| `roles`, `role_permissions`, `member_roles` | RBAC; `member_roles.branch_id` NULL = all branches |
| `invitations` | `token_hash` (SHA-256) only — the plaintext token is returned once; 7-day expiry; e-mail bound. `token_hash` is not selectable by clients |
| `organization_modules` | Enabled module codes |
| `document_sequences` | Gapless counters per `(organization, doc_type, year)`; no client access |
| `idempotency_keys` | `(organization, key)` with request hash and stored response; no client access |

### Accounting

| Table | Key columns / rules |
| --- | --- |
| `fiscal_years` | `start_date`, `end_date`, `status` (`open`/`closed`), `closing_entry_id`; non-overlapping (trigger) |
| `fiscal_periods` | Monthly periods, `status` (`open`/`closed`) |
| `accounts` | `code` unique per org, `account_type` (asset, liability, equity, revenue, expense), `account_subtype` (checked per type), `parent_id` (must be a header of the same type, no cycles), `is_postable`, `is_control`, `is_system`, `currency_code` (optional restriction), `name_translations` |
| `cost_centers` | Analytical dimension |
| `exchange_rates` | `(organization, currency, rate_date)` unique, `rate numeric(20,10) > 0`; written only via `save_exchange_rate` |
| `journal_entries` | `entry_number` (assigned at posting), `entry_date`, `fiscal_period_id`, `entry_type`, `currency_code`, `exchange_rate`, transaction and base totals, `status` (`draft`, `pending_approval`, `approved`, `posted`), workflow actors and timestamps, `reversal_of_id`/`reversed_by_id` |
| `journal_entry_lines` | `debit` XOR `credit` (non-negative), `base_debit`/`base_credit`, dimensions (`branch_id`, `cost_center_id`, `department_id`, `project_id`, `partner_type`/`partner_id`) |
| `audit_logs` | Append-only (`UPDATE`/`DELETE`/`TRUNCATE` forbidden by trigger); sensitive keys redacted |

All monetary columns are `numeric` (no floating point): amounts and totals are
`numeric(20,4)` and are additionally validated against the currency's decimal
places; exchange rates are `numeric(20,10)`.

## Integrity mechanisms

| Mechanism | Where |
| --- | --- |
| Composite FKs `(organization_id, id)` | Lines → entries/accounts/branches/cost centres; accounts → parent; etc. |
| `organization_id` immutable | `*_tenant_immutable` triggers on every tenant table |
| Posted entries immutable | `journal_entries_guard`: only `reversed_by_id` may be set on a posted entry; only drafts can be deleted |
| Lines locked after draft | `journal_lines_guard` |
| One reversal per entry | Unique partial index on `reversal_of_id` |
| No truncation | `TRUNCATE` triggers on journals and audit log |
| Account structure | `accounts_validate` trigger (header parent, same type, no cycles, type locked once used, system accounts protected) |
| Fiscal-year overlap | Trigger on `fiscal_years` |
| Gapless numbering | `document_sequences` row lock (`UPDATE … RETURNING`) inside the posting transaction |

## Storage

Bucket `organization-files` (private, 20 MB, MIME allow-list). Object paths
follow `<organization_id>/<area>/<file>`. Policies: members read files of their
organizations; `branding/` writes require `org.settings.manage`; other areas
require `documents.manage`; only branding files can be deleted. (Storage
policies are guarded to apply only where the `storage` schema exists and are
not covered by the local SQL test harness — see [TESTING.md](TESTING.md).)

## Business update migrations

| Migration | Content |
| --- | --- |
| `20261215000100` | Verified phone identity and phone-bound employee invitations |
| `20261215000200` | Platform roles, permissions, MFA enforcement, settings, append-only platform audits |
| `20261215000300` | Plans, methods, subscriptions, trial claims, periods, payment evidence/receipts, suspension, support, notifications and reports |
| `20261215000400` | Tenant printer profiles and print-attempt history |
| `20261215000500` | Private revoked session IDs, permission gates, administrator session revocation RPC |
| `20261215000600` | Local bridge print strategy |

Invitations now allow email or phone identity; merchant UI uses phone. Verified
phone comes from Auth, not writable metadata. Public tables retain RLS and
financial records remain immutable after posting. Billing rows are not merchant
journal entries. Private Storage buckets/policies need hosted integration tests.


Migration 20261215001000 adds commerce_items, commerce_warehouses, commerce_settings,
commerce_stock, commerce_documents, commerce_lines and commerce_movements. Writes
are RPC-only, documents/movements append-only, cost reads permission-controlled.
Paid subscription updates initialize metadata and enable core commercial modules.
Manual reversal of their source journal is blocked until a stock-aware reversal
workflow exists. See COMMERCE.md.

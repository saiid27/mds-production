# API documentation

The application has no custom HTTP API. The browser uses the Supabase client
with the user's JWT:

* **RPC** — `POST /rest/v1/rpc/<function>` (`supabase.rpc(name, args)`), listed below.
* **Tables** — PostgREST reads (and a few writes) subject to RLS and column grants.
* **Auth** — Supabase Auth (sign-up, sign-in, password reset, MFA).
* **Storage** — bucket `organization-files`.

All functions run as `SECURITY DEFINER` with `search_path = ''`, require an
authenticated user and check permissions. Errors are raised as SQLSTATE
`P0001` with the **error code as the message** (and optional `details`);
`42501` indicates missing privileges. Codes are translated in
`src/locales/*/errors.json` (every code is covered by an automated test).

Amounts are passed as **decimal strings** (e.g. `"1234.50"`), dates as `YYYY-MM-DD`.

## Organizations and members

| Function | Arguments | Returns | Permission |
| --- | --- | --- | --- |
| `create_organization` | `p jsonb`: `name`*, `industry`, `country_code`, `base_currency`, `fiscal_year_start_month`, `accounting_basis`, `coa_template`, `default_language`, `legal_name`, `tax_id`, `registration_number`, `address`, `city`, `phone`, `email`, `branch_name`, `invoice_number_prefix`, `journal_number_prefix`, `require_journal_approval`, `modules[]` | `uuid` (organization) | any authenticated user (max 20 owned organizations) |
| `my_permissions` | `p_org` | `text[]` | member |
| `list_members` | `p_org` | rows: member, user, email, name, status, owner flag, roles (jsonb) | member |
| `invite_member` | `p_org`, `p_email`, `p_role_id`, `p_branch_id?` | `jsonb {id, token}` — **token shown once** | `org.members.manage` + escalation guard |
| `get_invitation` | `p_token` | organization name, role, e-mail, expiry | authenticated |
| `accept_invitation` | `p_token` | `uuid` (organization) | authenticated, e-mail must match |
| `revoke_invitation` | `p_invitation_id` | — | `org.members.manage` |
| `set_member_roles` | `p_member_id`, `p_roles jsonb [{role_id, branch_id?}]` | — | `org.members.manage`; not self; owner protected |
| `set_member_status` | `p_member_id`, `p_status` (`active`/`suspended`) | — | `org.members.manage`; not self; owner protected |
| `save_role` | `p_org`, `p_role_id?`, `p_key`, `p_name`, `p_description`, `p_permissions text[]` | `uuid` | `org.roles.manage` + escalation guard |
| `delete_role` | `p_role_id` | — | `org.roles.manage`; not system roles or roles in use |
| `set_module_enabled` | `p_org`, `p_module`, `p_enabled` | — | `org.modules.manage`; accounting cannot be disabled |
| `update_accounting_settings` | `p_org`, `p jsonb` (`require_journal_approval`, `allow_self_approval`, `journal_number_prefix`, `invoice_number_prefix`, `retained_earnings_account_id`, `opening_balance_date`) | — | `accounting.periods.manage` |

## Journal entries

| Function | Arguments | Returns | Permission |
| --- | --- | --- | --- |
| `save_journal_entry` | `p_entry jsonb`, `p_idempotency_key?` | `jsonb {id, status, …}` | `accounting.journal.create` |
| `submit_journal_entry` | `p_entry_id` | `jsonb` | `accounting.journal.create` |
| `approve_journal_entry` | `p_entry_id` | `jsonb` | `accounting.journal.approve` |
| `reject_journal_entry` | `p_entry_id`, `p_reason` | `jsonb` (entry back to draft) | `accounting.journal.approve` |
| `post_journal_entry` | `p_entry_id` | `jsonb {id, entry_number, status, already_posted}` | `accounting.journal.post` |
| `delete_journal_draft` | `p_entry_id` | — | `accounting.journal.create` (drafts only) |
| `reverse_journal_entry` | `p_entry_id`, `p_reversal_date`, `p_reason`, `p_idempotency_key?` | `jsonb {id, entry_number}` | `accounting.journal.reverse` |
| `duplicate_journal_entry` | `p_entry_id`, `p_entry_date?` | `uuid` (new draft) | `accounting.journal.create` |

`p_entry` for `save_journal_entry`:

```json
{
  "id": "uuid (omit to create)",
  "organization_id": "uuid",
  "entry_date": "2026-03-31",
  "entry_type": "manual | opening | adjustment | accrual",
  "description": "Office rent March",
  "reference": "INV-123",
  "currency_code": "MRU",
  "exchange_rate": "39.80 (optional, foreign currencies only)",
  "branch_id": "uuid (optional)",
  "lines": [
    { "account_id": "uuid", "debit": "15000.00", "description": "", "cost_center_id": null, "branch_id": null },
    { "account_id": "uuid", "credit": "15000.00" }
  ]
}
```

## Periods and rates

| Function | Arguments | Permission |
| --- | --- | --- |
| `create_fiscal_year` | `p_org`, `p_start`, `p_end?`, `p_name?` → `uuid` | `accounting.periods.manage` |
| `set_fiscal_period_status` | `p_period_id`, `p_status` (`open`/`closed`) | `accounting.periods.manage` |
| `close_fiscal_year` | `p_year_id`, `p_retained_earnings_account?` → `jsonb` incl. `net_result` | `accounting.periods.manage` |
| `reopen_fiscal_year` | `p_year_id`, `p_reason` → `jsonb` | `accounting.periods.manage` |
| `save_exchange_rate` | `p_org`, `p_currency`, `p_rate_date`, `p_rate` → `uuid` | `accounting.rates.manage` |

## Reports (permission `reports.view`)

| Function | Arguments | Returns |
| --- | --- | --- |
| `report_trial_balance` | `p_org`, `p_from`, `p_to`, `p_branch?`, `p_exclude_closing?` | rows: account, opening/period/closing debit & credit |
| `report_general_ledger` | `p_org`, `p_account`, `p_from`, `p_to`, `p_branch?`, `p_limit` (200), `p_offset` | `jsonb {account, opening_balance, closing_balance, total_debit, total_credit, total_count, lines[] with running_balance}` |
| `report_income_statement` | `p_org`, `p_from`, `p_to`, `p_branch?`, `p_cost_center?` | rows: account, subtype, amount (closing entries excluded) |
| `report_balance_sheet` | `p_org`, `p_as_of`, `p_branch?` | rows: account, subtype, balance (+ `current_earnings`) |
| `dashboard_summary` | `p_org`, `p_from`, `p_to`, `p_branch?` | `jsonb {has_data, profit_and_loss, position, monthly, expense_distribution, pending_approvals, recent_entries}` |
| `accounting_integrity_check` | `p_org` | rows: `check_name`, `entry_id`, `detail` (empty = no issue found) |

## Direct table access

| Table | Read | Client write |
| --- | --- | --- |
| `organizations` | members | update profile columns (`org.settings.manage`) |
| `organization_settings` | members | `update_accounting_settings` RPC (`accounting.periods.manage`) or column grants (`org.settings.manage`) |
| `profiles` | self and co-members | own row: name, phone, language, avatar, last organization |
| `branches` | members | insert/update (`org.branches.manage`) |
| `accounts`, `cost_centers` | members | insert/update (`accounting.accounts.manage`) |
| `exchange_rates`, `fiscal_years`, `fiscal_periods` | members | RPC only |
| `journal_entries`, `journal_entry_lines` | `accounting.view` | RPC only |
| `roles`, `role_permissions`, `organization_modules` | members | RPC only |
| `invitations` | `org.members.manage` (no `token_hash`) | RPC only |
| `audit_logs` | `audit.view` | none |
| `currencies`, `permissions` | authenticated | none |
| `document_sequences`, `idempotency_keys` | none | none |

No other endpoints exist. Edge Functions (e.g. MDS AI) are planned and not implemented.

## Platform, subscription and printing API

See `src/services/admin.ts`, `billing.ts`, `printing.ts` for typed client
contracts and migrations `20261215000100` through `00600` for authoritative
validation. All administrative RPCs require the current platform permission
and active-session checks. `admin_revoke_merchant_sessions(p_org,p_reason)` returns newly revoked
session count. Printer bridge calls are local HTTPS, authenticated separately,
and are not Supabase RPCs. See PLATFORM_ADMINISTRATION.md and PRINTER_INTEGRATION.md.

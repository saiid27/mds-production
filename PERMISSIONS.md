# Permissions

Role-based access control (RBAC) is enforced in PostgreSQL. The interface hides
actions a member cannot perform, but every RPC and RLS policy re-checks the
permission server-side (`private.has_permission(org, code)`).

## Model

* A **member** belongs to an organization (`organization_members`) and holds one or more **roles** (`member_roles`).
* A role assignment can be limited to one **branch** (`member_roles.branch_id`); `NULL` means all branches.
* A **role** is a set of **permission codes** (`role_permissions`). Organizations get 14 system roles at creation and can create custom roles.
* The organization **owner** (`organization_members.is_owner`) implicitly holds every permission and cannot be modified, suspended or demoted by other members.
* **Suspended** members lose all access immediately (RLS checks `status = 'active'`).
* **Escalation guard**: a member can only grant permissions — directly through a role or by assigning a role — that they hold themselves (`cannot_grant_unheld_permission`). Members cannot change their own roles or status.
* Platform administrators (`platform_admins`) are a separate, server-managed list.

## Permission catalogue (47 codes)

| Code | Module | Meaning |
| --- | --- | --- |
| `org.settings.manage` | organization | Manage organization settings |
| `org.members.manage` | organization | Manage members and invitations |
| `org.roles.manage` | organization | Manage roles |
| `org.branches.manage` | organization | Manage branches |
| `org.modules.manage` | organization | Enable or disable modules |
| `subscriptions.manage` | organization | Manage subscription |
| `audit.view` | organization | View audit trail |
| `accounting.view` | accounting | View accounting |
| `accounting.accounts.manage` | accounting | Manage chart of accounts |
| `accounting.journal.create` | accounting | Create journal entries |
| `accounting.journal.approve` | accounting | Approve journal entries |
| `accounting.journal.post` | accounting | Post journal entries |
| `accounting.journal.reverse` | accounting | Reverse posted entries |
| `accounting.periods.manage` | accounting | Manage fiscal periods |
| `accounting.rates.manage` | accounting | Manage exchange rates |
| `reports.view` | reports | View financial reports |
| `reports.export` | reports | Export reports |
| `customers.view` | sales | View customers |
| `customers.manage` | sales | Manage customers |
| `sales.view` | sales | View sales |
| `sales.manage` | sales | Manage sales documents |
| `sales.approve` | sales | Approve sales |
| `suppliers.view` | purchases | View suppliers |
| `suppliers.manage` | purchases | Manage suppliers |
| `purchases.view` | purchases | View purchases |
| `purchases.manage` | purchases | Manage purchases |
| `purchases.approve` | purchases | Approve purchases |
| `inventory.view` | inventory | View inventory |
| `inventory.manage` | inventory | Manage inventory |
| `pos.use` | pos | Use point of sale |
| `pos.manage` | pos | Manage point of sale |
| `expenses.create` | expenses | Record expenses |
| `expenses.approve` | expenses | Approve expenses |
| `treasury.view` | treasury | View treasury |
| `treasury.manage` | treasury | Manage treasury |
| `hr.view` | hr | View employees |
| `hr.manage` | hr | Manage employees |
| `hr.salaries.view` | hr | View salaries |
| `payroll.process` | payroll | Process payroll |
| `payroll.approve` | payroll | Approve payroll |
| `assets.manage` | assets | Manage fixed assets |
| `budgets.manage` | budgets | Manage budgets |
| `budgets.approve` | budgets | Approve budgets |
| `projects.manage` | projects | Manage projects |
| `documents.view` | documents | View documents |
| `documents.manage` | documents | Manage documents |
| `ai.use` | ai | Use MDS AI |

## Default roles

The specification's 16 default roles map as follows: **Platform Super
Administrator** → `platform_admins` (platform level, outside any organization);
**Organization Owner** → `organization_members.is_owner` (implicitly all
permissions, protected); the other 14 are seeded as system roles in every new
organization:

| Abbr. | Key | Role | Permissions |
| --- | --- | --- | --- |
| ADM | `org_admin` | Organization administrator | 47 |
| GM | `general_manager` | General manager | 19 |
| FM | `financial_manager` | Financial manager | 25 |
| ACC | `accountant` | Accountant | 15 |
| AUD | `auditor` | Auditor | 12 |
| CSH | `cashier` | Cashier | 3 |
| SM | `sales_manager` | Sales manager | 8 |
| SA | `sales_agent` | Sales agent | 4 |
| PM | `purchasing_manager` | Purchasing manager | 6 |
| IM | `inventory_manager` | Inventory manager | 4 |
| HR | `hr_manager` | HR manager | 5 |
| PRJ | `project_manager` | Project manager | 3 |
| EMP | `employee` | Employee | 2 |
| RO | `read_only` | Read-only | 11 |

## Matrix

✔ = granted by the default role (roles can be edited per organization).

| Permission | ADM | GM | FM | ACC | AUD | CSH | SM | SA | PM | IM | HR | PRJ | EMP | RO |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `org.settings.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `org.members.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `org.roles.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `org.branches.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `org.modules.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `subscriptions.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `audit.view` | ✔ | ✔ | ✔ |  | ✔ |  |  |  |  |  |  |  |  | ✔ |
| `accounting.view` | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  |  |  |  |  |  | ✔ |
| `accounting.accounts.manage` | ✔ |  | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |
| `accounting.journal.create` | ✔ |  | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |
| `accounting.journal.approve` | ✔ | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `accounting.journal.post` | ✔ |  | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |
| `accounting.journal.reverse` | ✔ |  | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `accounting.periods.manage` | ✔ |  | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `accounting.rates.manage` | ✔ |  | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `reports.view` | ✔ | ✔ | ✔ | ✔ | ✔ |  | ✔ |  |  |  |  |  |  | ✔ |
| `reports.export` | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  |  |  |  |  |  |  |
| `customers.view` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  |  |  | ✔ |
| `customers.manage` | ✔ |  |  |  |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `sales.view` | ✔ | ✔ | ✔ | ✔ | ✔ |  | ✔ | ✔ |  | ✔ |  |  |  | ✔ |
| `sales.manage` | ✔ |  |  |  |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `sales.approve` | ✔ | ✔ |  |  |  |  | ✔ |  |  |  |  |  |  |  |
| `suppliers.view` | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  | ✔ |  |  |  |  | ✔ |
| `suppliers.manage` | ✔ |  |  |  |  |  |  |  | ✔ |  |  |  |  |  |
| `purchases.view` | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  | ✔ | ✔ |  |  |  | ✔ |
| `purchases.manage` | ✔ |  |  |  |  |  |  |  | ✔ |  |  |  |  |  |
| `purchases.approve` | ✔ | ✔ |  |  |  |  |  |  | ✔ |  |  |  |  |  |
| `inventory.view` | ✔ | ✔ |  |  | ✔ |  | ✔ |  | ✔ | ✔ |  |  |  | ✔ |
| `inventory.manage` | ✔ |  |  |  |  |  |  |  |  | ✔ |  |  |  |  |
| `pos.use` | ✔ |  |  |  |  | ✔ |  |  |  |  |  |  |  |  |
| `pos.manage` | ✔ |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `expenses.create` | ✔ |  |  | ✔ |  |  |  |  |  |  |  |  | ✔ |  |
| `expenses.approve` | ✔ | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `treasury.view` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  |  |  |  |  | ✔ |
| `treasury.manage` | ✔ |  | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `hr.view` | ✔ | ✔ |  |  | ✔ |  |  |  |  |  | ✔ |  |  | ✔ |
| `hr.manage` | ✔ |  |  |  |  |  |  |  |  |  | ✔ |  |  |  |
| `hr.salaries.view` | ✔ | ✔ |  |  |  |  |  |  |  |  | ✔ |  |  |  |
| `payroll.process` | ✔ |  |  |  |  |  |  |  |  |  | ✔ |  |  |  |
| `payroll.approve` | ✔ | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `assets.manage` | ✔ |  | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `budgets.manage` | ✔ |  | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `budgets.approve` | ✔ | ✔ | ✔ |  |  |  |  |  |  |  |  |  |  |  |
| `projects.manage` | ✔ |  |  |  |  |  |  |  |  |  |  | ✔ |  |  |
| `documents.view` | ✔ | ✔ | ✔ | ✔ | ✔ |  |  |  |  |  | ✔ | ✔ | ✔ | ✔ |
| `documents.manage` | ✔ |  | ✔ | ✔ |  |  |  |  |  |  |  | ✔ |  |  |
| `ai.use` | ✔ |  | ✔ | ✔ |  |  | ✔ |  |  |  |  |  |  |  |

## Where permissions are enforced

| Area | Enforcement |
| --- | --- |
| Read organization data | RLS `private.is_member(organization_id)` (active membership) |
| Journals | Read: RLS + `accounting.view`. Write: RPC only — `accounting.journal.create`, `.approve`, `.post`, `.reverse` |
| Accounts, cost centres | RLS insert/update with `accounting.accounts.manage`, column-level grants |
| Exchange rates | `save_exchange_rate` RPC with `accounting.rates.manage` |
| Fiscal periods / year-end | RPC with `accounting.periods.manage` |
| Reports, dashboard | RPC with `reports.view`; CSV export button requires `reports.export` |
| Members, invitations | RPC with `org.members.manage` + escalation guard |
| Roles | `save_role` / `delete_role` with `org.roles.manage` + escalation guard |
| Branches | RLS with `org.branches.manage` |
| Modules | `set_module_enabled` with `org.modules.manage` |
| Organization profile | Column grants + `org.settings.manage` |
| Accounting settings (approval, prefixes, retained earnings) | `update_accounting_settings` with `accounting.periods.manage` |
| Audit trail | RLS with `audit.view` |
| Files | Storage policies: `org.settings.manage` (branding), `documents.manage` (other areas) |

Permissions for modules that are not implemented yet (sales, inventory, payroll, …) exist in the
catalogue so that roles can be prepared; they grant nothing until those modules ship.

## Platform permissions

Platform roles are independent of organization roles. MFA is optional; role, permission and active-session checks remain mandatory.
Fifteen codes cover dashboard viewing, merchant viewing/management, subscriptions,
payment viewing/review, plans, payment methods, support, reports, audit, security,
settings, administrator accounts and administrative roles. The full catalogue is
`services/admin.ts` and `20261215000200_platform_administration.sql`.

`platform.merchants.manage` also allows audited session revocation. Each RPC
checks the current database role; role changes do not wait for JWT expiry.
Tenant effective permissions additionally check active subscription state;
restricted billing/support/read/export exceptions are explicit in migration 00300.

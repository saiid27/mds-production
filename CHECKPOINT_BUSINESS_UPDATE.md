# Business update checkpoint

2026-12-14. Starting commit: 562fca4. Existing uncommitted work preserved.
No GitHub push, deployment or hosted Supabase migration was performed.

## Implemented locally

Recovered phone authentication, billing/trials/manual review, support and printing.
Completed all five missing administration page modules and ar/fr/en namespaces.
Added phone employee invitations (+222 default), verified identity display,
audited MFA-protected merchant session revocation and immediate ERP RLS denial.
Added an authenticated HTTPS loopback printing bridge with Windows/macOS/system
and allowlisted network output, and UI configuration. Printer sends do not confirm
physical paper output. Failures never repost financial operations.
Added SMS confirmation configuration and a disabled provider template, five new
operating guides and refreshed architecture/security/deployment/status/API docs.

## Independently verified locally

- TypeScript: passed.
- ESLint: passed with zero errors/warnings.
- Unit/components/i18n: 173 tests in 16 files passed.
- Database/RLS/accounting/subscription/admin/session: 345 assertions in six SQL
  suites and an 80-posting concurrency test passed.
- Local bridge integration: passed against a TLS loopback test socket, including
  origin, token and printer allowlist rejection checks.
- Playwright: 29 passed; one existing deliberate mobile skip.
- Production build and git diff --check: passed.

## Integration acceptance pending

The user has not selected an SMS provider. Signup/provider remain disabled in
local config. Hosted Phone Auth requires separate provider configuration.
No real SMS, physical printer, Windows/macOS spooler, hosted Auth refresh
revocation or Storage policy/evidence flow was verified. SQL Auth fixtures and
backend-free browser tests do not replace those checks. Follow
BUSINESS_UPDATE_ACCEPTANCE.md on staging with a provider and real devices.

## Continuation

Business-update code is locally validated. Integration acceptance is pending the
external setup above. Phase 3 commercial management, Phase 4 inventory/POS and
remaining roadmap phases are not implemented by this update and must not be
reported complete. Preserve tenant isolation, backend permissions and immutable
balanced postings when adding the sub-ledgers. No push/deploy without a new
explicit instruction.


## Hosted setup completed after user authorization

Applied migrations 20261214000100 through 20261215000600 to the initially empty
public schema, atomically, with migration-history records. Applied
20261215000700 to create missing profiles for existing Auth users without
changing existing profiles. The user's existing account was preserved.

Enabled hosted Phone Auth and phone autoconfirm via Management API. Verified
signup/password login and rejection of a wrong password without SMS. After
schema deployment, verified authenticated profile, organization and plan API
queries, browser login reaching onboarding, and ordinary-user denial at /admin.
Temporary test users were deleted. Organization creation, payment approval,
printer hardware and the other authenticated ERP flows still need acceptance.
The preceding local-only notes record the earlier validation stage.


## Administrator access and payment configuration follow-up

User explicitly requested removing mandatory administrator MFA. Migrations
20261215000800 and 00900 preserve role, permission and revoked-session checks,
make MFA optional, and validate complete active payment methods. Admin UI has
no MFA gate. Real payment details are to be entered by the owner in the admin
payment-methods page, then activated. Shared payment-detail rendering now shows
recipient/phone/account/instructions in both billing and payment pages, with an
admin preview. Local verification: 182 unit/component tests and 363 SQL assertions,
including unauthorized edits, inactive-method hiding, number normalization,
admin access without MFA and suspended-role denial.


The two policy/configuration migrations were applied to hosted Supabase after
explicit user approval. A real aal1 administrator session successfully called
the dashboard RPC. A transaction-rolled-back hosted test confirmed a merchant
can read the activated method and its normalized recipient phone/instructions.
No test payment method was left behind; the temporary test user was removed.
At verification time the five seeded methods were inactive and no paid plan was
active. Owner must supply actual recipient information and activate a paid plan.


## Administrator landing fix

Default login now resolves the active platform role before choosing the landing
page. Administrators go to /admin; /onboarding and the empty merchant workspace
also redirect them to administration without displaying the organization wizard.
Explicit safe invitation destinations remain intact. Role-query failures show
a retry action instead of assuming the account is a merchant. The admin-role
cache is scoped by user ID. Seven regression tests cover administrator/merchant
routing, direct onboarding access, invitations, failure and signed-out access.


## Commercial operational core follow-up

Implemented cash sales, stock/warehouses and online POS, paid activation hooks,
exact-money snapshot/receipt RPCs, immutable commercial documents/movements,
weighted-average costing, valued opening stock, paid replenishment, ledger posting,
receipt printing and role/branch/expiry guards. Local tests: 192 unit/component
assertions, 413 database/concurrency assertions, plus public browser checks.
No full credit/tax/returns/offline functionality is claimed; see COMMERCE.md.


Migration 20261215001000 was applied to hosted Supabase. A rolled-back transaction
under the merchant owner's authenticated database role verified opening stock,
paid replenishment, cash sale, POS sale, balanced entries and idempotent replay.
No test items, stock or commercial documents were committed to customer data.
Existing account mappings and headquarters warehouses were initialized as metadata.

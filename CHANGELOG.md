# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow SemVer.

## [Unreleased]

## [0.1.0] — 2026-12-14

### Added
- Database foundation: currencies (incl. MRU/MRO fixed ratio), permission catalogue (47 codes), append-only audit log with redaction.
- Multi-tenant identity: profiles, organizations, settings, members, branches, departments, roles, invitations (hashed, e-mail bound), modules; RLS on every table; owner/escalation guards.
- Accounting schema and engine: chart of accounts with templates (5 templates, trilingual), fiscal years/periods, journal entries with draft → approval → posting workflow, gapless numbering, idempotency, reversals, period close, year-end close/reopen, multi-currency with rounding residual handling.
- Reports: trial balance, general ledger, income statement, balance sheet, dashboard summary, integrity check.
- Storage bucket for organization files with path-based policies.
- Web application: public website (home, features, solutions, industries, pricing, about, contact, FAQ, help, draft legal pages), authentication, onboarding, workspace with organization/branch switching, dashboard, accounting (journals, accounts, periods, rates, settings), reports with print/CSV, organization administration (members, invitations, roles, branches, modules), user settings (profile, password, TOTP MFA, global sign-out), audit trail, command palette.
- Arabic, French and English translations with automated parity and coverage tests.
- PWA (installable shell, update prompt, local drafts in IndexedDB).
- Test suites: SQL (208 assertions + concurrency), Vitest (107), Playwright (29); CI workflow.

### Security
- Write-path hardening: `organization_id` immutable on all tenant tables, column-level write grants, exchange rates through a validated RPC, HQ branch cannot be deactivated, logo path confined to the organization folder.
- Strict Content-Security-Policy and security headers; open-redirect protection; CSV formula-injection protection; no published source maps.

## Local business update — 2026-12-14

Recovered the interrupted phone/billing/printing work without resetting changes.
Completed administrative pages and ar/fr/en namespaces; added phone invitations,
audited MFA-protected session revocation, and a token-authenticated loopback HTTPS
print bridge for Windows/macOS/network ESC/POS output. Added permission, auth,
translation, session-RLS and bridge tests. SMS delivery and physical hardware remain
unverified. No hosted deployment or migration was performed.

## 2026-12-14 — integrated credit and invoice cycle

- Customers/suppliers, partial and credit sales/purchases, debt collections and
  supplier settlements linked to posted accounting entries.
- Linked sales credit notes restore original stock costs, reduce debt first and
  post cash refunds; concurrent requests cannot overpay or over-return.
- Searchable paginated invoice register, party statements, immutable invoice
  snapshots, original control-account mappings and read-only export on expiry.
- Reload-safe checkout recovery/cancellation, Arabic PDF downloads and printer
  paper selection; standard PDF pages repeat headings and show page numbers.

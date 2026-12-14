# Security

> This document describes the controls implemented in the code. It is not a
> certification. **A professional security review and penetration test are
> required before production use with real financial data.**

## Reporting a vulnerability

Do not open a public issue. Contact the project maintainers privately with a
description, reproduction steps and impact. (A dedicated security contact must
be configured before launch.)

## Threat model

| Asset | Threat | Controls |
| --- | --- | --- |
| Tenant financial data | Cross-tenant read/write (IDOR, forged `organization_id`) | RLS on every table (`is_member`/`has_permission`); composite FKs `(organization_id, id)`; RPCs derive the tenant from the target row; `organization_id` immutable on all tenant tables; tested in `10_tenancy_rls` and `40_client_writes` |
| Ledger integrity | Tampering with posted entries, unbalanced or back-dated postings | No client write privileges on journals; posting only via RPC with balance, period, account and branch checks; posted rows immutable (triggers, also against `TRUNCATE`); reversals instead of edits; append-only audit log |
| Ledger integrity | Client-supplied totals, rates or numbers | Server recomputes totals and base amounts, assigns numbers, forces MRU/MRO ratio; client totals ignored |
| Ledger integrity | Double submission / retries | Idempotency keys with request hash; posting is idempotent; gapless numbering under row lock (concurrency-tested) |
| Accounts & roles | Privilege escalation | Members cannot grant permissions they lack, cannot edit their own roles/status, cannot modify the owner; system roles protected; column-level grants hide privileged columns (`is_system`, `is_control`, `is_headquarters`, `base_currency`, `status`, `created_by`) |
| Accounts & roles | Maker-checker bypass | Server enforces approval before posting when enabled and forbids self-approval unless explicitly allowed |
| User accounts | Credential theft / weak passwords | Supabase Auth only (no custom password storage or verification); minimum 6 characters without composition requirements (user-configured testing policy); verified-phone confirmation for merchants; secure password change; TOTP MFA available; refresh-token rotation; "sign out on all devices" |
| Sessions | Token leakage | Only the publishable (anon) key is shipped; service-role key never used in the frontend; no tokens or passwords logged; query cache and offline drafts cleared on sign-out |
| Invitations | Token guessing / reuse / hijack | 256-bit random token returned once, only its SHA-256 stored, 7-day expiry, single use, bound to the invited verified phone (legacy email supported); `token_hash` not selectable |
| Files | Unauthorised access | Private bucket; signed URLs; path-based policies `<org_id>/<area>/…`; MIME allow-list and size limits; logo path confined to the organization's folder |
| Browser | XSS, clickjacking, mixed content | React escaping (no `dangerouslySetInnerHTML`); strict CSP (`script-src 'self'`, no third-party origins except Supabase), `frame-ancestors 'none'`, `X-Frame-Options: DENY`, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP |
| Browser | Open redirect after login | `safeNext` accepts only same-origin relative paths (rejects `//`, `/\`, control characters) — unit-tested |
| Exports | CSV/formula injection | Cells beginning with `= + - @ TAB CR` are prefixed with `'` (numbers excepted) |
| Offline data | Data left on shared devices | Service worker caches the static shell only — no API responses; local drafts are scoped per user and organization and deleted at sign-out |
| Database functions | `search_path` hijacking, unintended execution | All `SECURITY DEFINER` functions use `set search_path = ''` and qualified names; `private` schema not exposed; `EXECUTE` revoked from `public`/`anon`, granted to `authenticated` only where needed |
| Audit trail | Repudiation, log tampering | Actor, action, target, old/new values (sensitive keys such as `password`, `token`, `secret`, `api_key`, `pin` redacted); `UPDATE`/`DELETE`/`TRUNCATE` forbidden by trigger; readable only with `audit.view` |
| Error handling | Information disclosure | Server raises stable error codes; the UI shows translated messages and never raw database errors |

## Secrets

* Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public by design,
  protected by RLS) are exposed to the browser. Never prefix a private value
  with `VITE_`.
* Service-role keys, AI provider keys, SMTP credentials and similar belong in
  Supabase secrets / Vercel server environment only. `.env*` files are
  git-ignored; `.env.example` contains no values.
* The application never stores banking credentials, card data or PIN codes, and
  does not process payments.

## Not yet implemented

* Rate limiting beyond Supabase Auth's built-in limits (e.g. for RPCs).
* Login/session history view and anomalous-login alerts.
* MFA is optional for both platform administrators and organization users by explicit user request.
* Automated dependency and secret scanning in CI.
* Storage policies are not covered by the local SQL harness (they require the
  Supabase `storage` schema) and must be verified on a Supabase instance.
* Formal penetration test and professional review.

## Business update controls

Manual payment approval requires a platform reviewer with the required permission. Merchants cannot
self-approve, and activation/renewal is atomic. Subscription expiry and merchant
suspension are enforced by backend permission checks. Platform administrator
permissions do not implicitly grant access to merchant accounting.

Session revocation requires an authorized platform operator and a recorded reason.
Current JWT session IDs are denied by ERP membership/permission gates immediately,
and Auth refresh sessions are removed. Hosted Auth schema privileges and Storage
must be tested on staging. New login sessions remain possible unless suspended.

The optional local print bridge binds loopback only and requires trusted TLS,
an exact allowed Origin, a pairing token and an explicit printer allowlist. It
never accepts arbitrary commands or browser-selected network addresses. Pairing
credentials remain in tab memory. See PRINTER_INTEGRATION.md for installation
and physical-device limitations. SMS provider secrets belong only in Supabase.

# Platform administration

`/admin` is separate from the merchant workspace. Every administrative RPC uses
`private.require_platform_permission`: active platform administrator, required
permission and MFA assurance level `aal2`. The UI gate is only a convenience.

Four seeded roles: super_admin, payment_admin, merchant_admin, support_admin.
Custom roles have explicit permission sets. Bootstrap the first administrator
through an authorized database-owner session by assigning an existing Auth user
the super_admin role; the application has no public bootstrap endpoint. Enroll
TOTP and challenge it before calling administrative operations.

Pages include dashboard, merchant filters/detail/history/internal notes,
payment reviews and signed evidence, plan and method configuration, ticket
threads, collections by currency/month/plan/method, MRR, audit/security logs,
administrator account status/roles, custom roles and public support settings.

Sensitive merchant actions require a reason stored in platform audit logs.
Payments cannot be approved by their submitting merchant; approval is atomic and
locks the request, creates the subscription period and receipt once. Financial
records of merchants are not loaded into the administrative shell.

## Session revocation

`admin_revoke_merchant_sessions(org, reason)` requires merchants.manage + MFA.
It invalidates current sessions of merchant members, except platform admins.
Because a user may belong to several organizations, this ends their current
sessions across organizations; the confirmation explains that scope.

The RPC records Auth session IDs in private.revoked_sessions, deletes their
refresh tokens and sessions, and adds an audit event. ERP membership, owner,
role and platform permission helpers reject those IDs immediately even while
the access JWT has not expired. Other Supabase services relying only on JWT
expiry are outside that ERP gate; verify their policies separately. The client
cannot read or modify the registry. New authenticated sessions are allowed.

Local SQL tests use Auth session-table fixtures. Hosted Auth schema privileges,
refresh/logout behavior and Storage need staging verification before rollout.
See [Supabase sessions](https://supabase.com/docs/guides/auth/sessions).

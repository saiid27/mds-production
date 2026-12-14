# Platform administration

`/admin` is separate from the merchant workspace. Default sign-in directs active
platform administrators there; they do not need to create an organization. Every administrative RPC uses
`private.require_platform_permission`: active platform administrator, required
permission and non-revoked session; MFA is optional by explicit user request. The UI gate is only a convenience.

Four seeded roles: super_admin, payment_admin, merchant_admin, support_admin.
Custom roles have explicit permission sets. Bootstrap the first administrator
through an authorized database-owner session by assigning an existing Auth user
the super_admin role; the application has no public bootstrap endpoint. Enroll
TOTP optionally from account settings. Administrator operations do not require it.

Pages include dashboard, merchant filters/detail/history/internal notes,
payment reviews and signed evidence, plan and method configuration, ticket
threads, collections by currency/month/plan/method, MRR, audit/security logs,
administrator account status/roles, custom roles and public support settings.

Sensitive merchant actions require a reason stored in platform audit logs.
Payments cannot be approved by their submitting merchant; approval is atomic and
locks the request, creates the subscription period and receipt once. Financial
records of merchants are not loaded into the administrative shell.

## Session revocation

`admin_revoke_merchant_sessions(org, reason)` requires merchants.manage and an active authorized session.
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

## Payment method setup

Open `/admin/payment-methods`, choose Create, then enter the method name/type,
recipient name, payment phone or bank account, and instructions. The internal
code is generated automatically. Eight-digit Mauritanian numbers are normalized
to +222; international numbers may include their country code. Preview the
customer-facing details, select Active and Save. Active mobile-money methods
require a recipient and phone; bank transfers require a recipient and account;
every active method requires payment instructions. Inactive drafts are hidden
from merchants. Logos and QR images are optional private Storage assets.

Merchants see all active method details on their subscription page and on the
payment page. Method updates refresh on window focus and every 30 seconds.
Plan setup is separate: add an active paid plan in `/admin/plans` before a
merchant can submit a subscription payment. No real recipient/number was seeded;
the owner chose to enter these details personally.

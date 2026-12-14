# Subscriptions and manual payments

A new organization has no unrestricted ERP access until a trial or paid period
is active. A verified owner can claim a free trial once per eligible phone.
Trial duration uses one calendar month, not thirty days. Time is checked in the
backend on requests, so expiry enforcement does not depend on a browser timer
or scheduled job. Expiry preserves financial records and allowed export/read
paths; billing and support remain reachable. Suspension is checked separately.

An authorized merchant selects an active paid plan and payment method, uploads
payment evidence into private storage, then submits a request. Allowed MIME,
size, object path and tenant are checked. Existing requests retain plan-price
snapshots when administrators later edit catalog prices.

An authorized payment administrator starts review and approves or rejects with a
reason. Approval locks the request, prevents repeat activation, extends a valid
period or starts a new one, and issues a subscription receipt. Rejection permits
a corrected request. There is no card processing or automatic transfer check.

The platform reports approved collections separately for each currency. They
are subscription collections, not merchant ledger revenue or statutory accounts.
The original accounting engine and posted-entry immutability remain intact.

Test coverage: `50_subscriptions_billing.test.sql` includes authorization, trial
eligibility/expiry, manual approvals, renewals, merchant suspension, support,
platform roles and printer jobs. Storage/evidence access and actual SMS require
staging verification; no real Supabase migration was applied in this session.

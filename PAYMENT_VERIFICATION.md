# Payment verification

Payments are made **outside** the application (Bankily, Masrivi, Sedad, bank
transfer, cash or other configured methods). The application never confirms a
payment by itself: an administrator verifies every request manually.

## Merchant flow

1. Choose a plan and a payment method (recipient details, instructions and QR
   come from the administrator's configuration).
2. Pay externally.
3. Enter the transaction reference, payment date, sender phone (required for
   mobile money) and optional notes; attach proof (JPG, PNG, WebP or PDF, max
   5 MiB) and submit.
4. The confirmation reads: "Your payment has been submitted successfully and is
   awaiting administrator verification." Status is tracked on the billing page.

The amount and currency are the plan's and are re-validated by the server.
Proof is stored in the private `payment-evidence` bucket under the merchant's
own draft request; it is readable only by that organization's billing managers
and administrators with `platform.payments.view`, and cannot be modified after
submission. A transaction reference cannot be reused by another open or
approved request.

## Statuses

`draft` → `pending` → `under_review` → `approved` | `rejected`; a pending
request may be `cancelled` by the merchant. Decided requests are immutable and
cannot be deleted.

## Administrator review

Open **Payments**, select a request, and check: merchant and organization,
plan price against the declared amount (a mismatch warning is shown), method,
reference, date, sender phone, the proof preview, previous requests and the
current subscription.

- **Approve** — atomic: locks the request, refuses double processing and
  self-approval, records the approver and time, activates or renews the
  subscription, issues a receipt (`RCP-YYYY-000001`), notifies the merchant and
  writes the audit log.
- **Reject** — a reason is required; the subscription is unchanged, the
  merchant is notified and can submit a corrected request linked to the
  original, which is kept.

There is no automatic approval, no card processing and no bank integration.

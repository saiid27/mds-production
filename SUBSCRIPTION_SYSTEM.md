# Subscription system

Full technical description: [SUBSCRIPTIONS_BILLING.md](SUBSCRIPTIONS_BILLING.md).

## States

| State | Meaning | Merchant access |
| --- | --- | --- |
| `trial` | Free trial running | Full |
| `active` | Paid period running | Full |
| `expired` | Last period ended | Read, export, billing, support, settings |
| `none` | Never activated | Same as expired |
| `suspended` | Suspended by an administrator | Read and export only |
| `archived` | Organization archived | None |

The state is computed by `private.subscription_state` on every request and
enforced by `private.has_permission` in RLS and RPCs, so a restricted
organization cannot write even if the browser is modified. The expiration
screen in the app is a convenience only. Data is never deleted; an approval or
extension restores access immediately.

## Free trial

- Exactly one calendar month from activation (`start_free_trial`).
- Owner only, verified phone required, once per organization and once per phone.
- Can be disabled platform-wide (`trial_enabled` setting).
- The dashboard banner shows days remaining; paid periods show reminders 7, 3
  and 1 day(s) before expiry.

## Paid periods and renewal

- Plans: monthly, quarterly, annual or custom (months or days), configured by
  administrators.
- Approval of a payment while a period is still running extends from the
  current end date; otherwise a new period starts at approval.
- Administrative extensions (days + reason) and plan changes are audited.
- Every period is stored immutably in `subscription_periods`; each approved
  payment can activate at most one period.

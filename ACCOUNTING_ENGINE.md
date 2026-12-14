# Accounting engine

The engine lives entirely in PostgreSQL (`20261214000400_accounting_engine.sql`).
Clients cannot write to `journal_entries` or `journal_entry_lines`; every change
goes through the RPCs below, which run as `SECURITY DEFINER` with an empty
`search_path`, authenticate the caller and check permissions on the entry's
organization.

## Principles

1. **Double entry.** An entry has at least two lines; each line is either a
   debit or a credit (non-negative, never both); total debits equal total
   credits in the transaction currency **and** in the base currency; the total
   cannot be zero.
2. **Server-computed values.** Totals, base amounts, rounding, period, number,
   status and workflow actors are computed by the server. Client-supplied
   totals are ignored.
3. **Immutability.** A posted entry and its lines can never be updated or
   deleted (triggers). Corrections are made with a reversing entry. Only drafts
   can be deleted.
4. **Exact arithmetic.** `numeric` in the database, `decimal.js` in the browser.
   Amount precision is validated against the currency (`XOF` = 0 decimals,
   others 2).
5. **Auditability.** Every workflow action writes to the append-only
   `audit_logs` table with actor, timestamp and context.

## Lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft: save_journal_entry
  draft --> draft: save_journal_entry (edit)
  draft --> [*]: delete_journal_draft
  draft --> pending_approval: submit_journal_entry
  pending_approval --> draft: reject_journal_entry (reason)
  pending_approval --> approved: approve_journal_entry
  approved --> posted: post_journal_entry
  draft --> posted: post_journal_entry (only if approval not required)
  posted --> posted: reverse_journal_entry → new posted reversal
```

* **Maker-checker.** When `organization_settings.require_journal_approval` is
  true, posting requires an approved entry (`approval_required`). The approver
  cannot be the creator or submitter unless `allow_self_approval` is true
  (`self_approval_forbidden`).
* **Numbering.** `PREFIX-YYYY-NNNNNN` assigned **at posting** from
  `document_sequences` under a row lock → unique and gapless per organization
  and year, even under concurrency (tested with 80 parallel postings). Drafts
  have no number.
* **Idempotency.** `save_journal_entry` and `reverse_journal_entry` accept an
  idempotency key. The server stores the SHA-256 of the request and the
  response; a retry with the same key and payload returns the original result,
  a different payload raises `idempotency_key_reused`. Concurrent retries are
  serialised with an advisory lock. Posting an already-posted entry returns
  `already_posted: true` without side effects.

## Validation at posting (`private.validate_journal_for_posting`)

| Rule | Error code |
| --- | --- |
| ≥ 2 lines | `journal_min_two_lines` |
| Σ debit = Σ credit (transaction currency) | `journal_unbalanced` |
| Σ base debit = Σ base credit | `journal_unbalanced_base` |
| Non-zero total | `journal_zero_amount` |
| Accounts active and postable (inactive allowed only for closing/reversal entries) | `account_not_postable` |
| Account currency restriction respected | `account_currency_mismatch` |
| Control accounts (receivables, payables, inventory) not used in manual, opening, adjustment or accrual entries — they are fed by sub-ledgers | `control_account_manual_posting` |
| Entry date inside an **open** fiscal period | `no_fiscal_period`, `fiscal_period_closed` |
| Branch access for branch-scoped members | `branch_access_denied` |

Entry types a client may create: `manual`, `opening`, `adjustment`, `accrual`.
`closing`, `reversal` and `system` are created only by the engine.

## Multi-currency

* The organization has one base currency (default **MRU**).
* For each entry: rate = 1 for the base currency; **MRO ↔ MRU uses the fixed
  ratio 10 MRO = 1 MRU** (0.1 or 10, never a recorded rate); other currencies
  use the client-provided rate if any, otherwise the latest
  `exchange_rates` row on or before the entry date (`exchange_rate_missing` if
  none).
* `base_debit = round(debit × rate, base decimals)` per line, half-up.
* Rates are recorded with `save_exchange_rate` (validated: positive, ≤ 10
  decimals, not for the base currency or the MRU/MRO pair).
* Realised/unrealised FX gains and losses are **not** implemented yet (see
  [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)).

### Rounding

Per-line rounding can leave a residual between base debits and base credits
for a foreign-currency entry that balances in its own currency. If the residual
is at most one minor unit per line, it is added to the largest line on the
lighter side so the entry balances in base currency. Larger differences are
never adjusted — posting fails with `journal_unbalanced_base`.

## Reversal

`reverse_journal_entry(entry, date, reason, key)` creates and posts a new entry
with debits and credits swapped, `entry_type = 'reversal'`,
`reversal_of_id` → original, and sets `reversed_by_id` on the original (the only
change ever allowed on a posted entry). One reversal per entry (unique index).
The reversal date cannot precede the original and must be in an open period.
Closing entries cannot be reversed directly: reopen the fiscal year.

## Periods and year-end

* `create_fiscal_year(org, start, end?, name?)` creates the year and its
  monthly periods (non-overlapping years).
* `set_fiscal_period_status(period, 'open'|'closed')`; a period with entries
  awaiting approval/posting cannot be closed (`period_has_pending_entries`).
* `close_fiscal_year(year, retained_earnings_account?)`:
  previous year must be closed, no unposted entries in the year; posts one
  **closing entry** that brings every revenue and expense account to zero
  against the retained-earnings account (configured in settings), then closes
  all periods.
* `reopen_fiscal_year(year, reason)`: allowed only if no later year is closed;
  posts the reversal of the closing entry (dated in the closed period, which is
  explicitly permitted for this system operation) and reopens the periods.

Reports can exclude closing entries (trial balance option) and the income
statement always excludes them; the balance sheet shows the unclosed result of
the current year as a separate **current earnings** line so it balances before
year-end.

## Reports (`20261214000600_accounting_reports.sql`)

All require `reports.view`, read posted entries only, and return base-currency
figures: `report_trial_balance`, `report_general_ledger` (paginated, running
balance), `report_income_statement` (optional cost centre), `report_balance_sheet`,
`dashboard_summary`, `accounting_integrity_check` (reports unbalanced posted
entries, header/line total mismatches, entries posted outside their period, and
an unbalanced trial balance).

## Known limitations

See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md#known-limitations).
The engine has automated tests but has **not** been reviewed by a professional
accountant; do not rely on it for statutory reporting before such a review.

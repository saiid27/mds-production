# Stock, sales, credit and invoice register

Active paid subscriptions enable sales, inventory and POS. Existing organizations
use their real chart accounts and headquarters warehouse; no stock or sales are
fabricated. Migration 20261215001100 adds customers/suppliers, credit transactions,
collections, supplier payments, integrated sales returns and invoice history.

## Operating the business

1. Inventory: add items with SKU/barcode and catalog sale price. Enter actual
   opening quantities and acquisition cost once per item/warehouse. Opening
   requires inventory.manage and accounting.journal.post.
2. Customers/Suppliers: register names, optional phone and address. Statements
   link to their invoices, payments and outstanding debt in accessible branches.
3. Purchases (or stock receipt): receive actual goods and acquisition cost;
   choose fully paid, credit or partial payment. Credit requires a registered
   supplier. Receiving requires purchases.manage, or inventory.manage together
   with accounting.journal.post. The inventory module must be enabled.
4. Sales/POS: choose warehouse, items, quantities, customer and payment terms.
   Credit/partial payment requires a registered customer. The server validates
   permissions and stock, uses catalog prices and posts the complete transaction.
5. Invoice register: search by number/name, dates, party and settlement state;
   browse all history with server pagination. View an invoice to collect a
   customer debt or pay a supplier. Confirm actual money movement before posting.
6. Sales return: select quantities remaining from the original invoice and enter
   a reason. Stock returns at the original cost to the original warehouse. The
   credit note reduces unpaid debt first; any excess is posted as a cash refund.
   The operator must actually return that money to the customer.
7. Print/reprint or download PDF from the stored invoice. Supported paper: A4,
   A5, 80mm, 58mm. Configured printer paper is selected by default. PDF rasterizes
   browser-shaped Arabic, preserves row boundaries and repeats the document and
   column headings on subsequent standard pages. PDFs contain images rather
   than searchable text. Browser printing can also save PDF through the OS.

## Accounting and integrity

- Base currency, weighted-average stock costing, PostgreSQL numeric arithmetic;
  API amounts/quantities are exact strings. Frontend previews use Decimal.
- Purchase: debit inventory; credit cash and/or supplier payable.
- Sale: debit cash and/or customer receivable; credit revenue; debit COGS and
  credit inventory. Last-unit depletion consumes remaining cost exactly.
- Collection: debit cash, credit the invoice's original receivable account.
  Supplier payment: debit the original payable account, credit cash.
- Return: debit original revenue, credit debt and/or cash; debit original
  inventory, credit original COGS. Partial returns consume at most remaining
  original revenue/cost, including fractional-quantity rounding remainders.
- Documents, lines, payments and movements are immutable. Corrections to a sale
  use a separate linked credit note; the original invoice is retained.
- Manual journal reversal of every commerce source is blocked; a journal-only
  reversal would otherwise desynchronize stock or invoice settlement.
- Required operation keys and organization/row locks serialize financial writes.
  Parallel sales cannot oversell, collections cannot exceed debt, and returns
  cannot restore/refund the same sold quantity twice.
- Pending checkout keys/payloads survive reload in sessionStorage, scoped to
  user/organization/module. Recovery reads a committed invoice or retries the
  same key. Cancellation writes a server tombstone so a delayed original request
  cannot post after cancellation. This is online recovery, not offline checkout.
- New invoices retain issuer, party, SKU, name, price and account snapshots.
  Legacy cash invoices retain their stored name/price and use current issuer/SKU
  as fallback where the old schema did not retain a snapshot.
- Tenant/branch permissions are checked server-side. Cashiers cannot retrieve
  acquisition costs. Expired subscriptions retain read-only invoice export;
  financial writes remain blocked. Suspended organizations remain restricted.

## Verification and boundaries

SQL suites 80/90 cover ledger, stock, credit, payments, returns, original account
mapping, exact strings, permission/tenant isolation, expiry and immutability.
Concurrency tests race sales, collections and returns. Component tests cover
checkout retry/reload/cancellation, credit checkout, collections, returns and
printing stored totals without reposting. Chromium generated real Arabic PDFs
with 100 lines on all four paper sizes. The HTTPS printer bridge is tested with
a temporary loopback socket for origin/token/allowlist enforcement and bytes.
No physical printer or complete merchant browser login was tested: a printer
model/connection and the merchant's own login are needed for those checks.

Not implemented: tax calculations or jurisdiction-specific fiscal compliance,
quotes, purchase orders, supplier returns, warehouse transfers, FIFO, offline
sales, refunds through payment gateways, and independent reversal of a mistaken
collection. These remaining workflows are not reported as completed phases 3–4.

Hosted verification (2026-12-14): migration 011 applied successfully. A complete
purchase → supplier settlement → partial-credit sale → collection → partial/full
return cycle passed against hosted Supabase using the member's authenticated
database role inside BEGIN/ROLLBACK. It verified stock/value restoration, debt,
refund, invoice payment/return history and accounting_integrity_check. The
transaction was rolled back; no test items, parties, documents or ledger entries
were retained. This verifies the hosted database, not a merchant browser login.

# Cash sales, stock and POS — operational core

Active paid subscriptions enable `sales`, `inventory` and `pos`. Existing active
paid organizations are enabled by migration 20261215001000; subsequent paid
activation/renewal enables them through a subscription trigger. Active trials
can use the modules selected in organization setup. Expiry/suspension blocks
commercial reads and writes; existing accounting export rules remain unchanged.

## Use

1. Open Inventory. Confirm the warehouse and existing account mapping. Existing
   organizations are initialized with their real chart accounts and headquarters
   warehouse; no items, stock or sales are fabricated.
2. Add items with SKU/barcode, name and sale price in the organization's base currency.
3. Enter actual opening stock once per item/warehouse, with actual acquisition
   cost. This debits inventory and credits opening equity. For subsequent goods
   bought and paid, use Paid stock receipt: debit inventory, credit the configured
   cash/bank account. These valuation operations require inventory.manage and
   accounting.journal.post. They are not substitutes for full supplier accounting.
4. Open Sales or POS. Choose the warehouse, add items and quantities, confirm
   receipt of payment, then post. The server uses the current catalog price,
   verifies stock and permissions, and creates the receipt, stock movement and
   balanced journal entry in one transaction.
5. Print/reprint the stored receipt. Printing never repeats checkout. Physical
   printing is a separate hardware integration; no physical printer was tested.

## Accounting and data integrity

- Base currency only, weighted-average valuation per warehouse/item. All amounts
  are computed with PostgreSQL numeric; API money/quantity fields are strings.
- Sale: debit cash/bank, credit revenue; debit cost of goods sold, credit inventory.
- Last-unit depletion consumes the remaining stock value exactly, avoiding residue.
- Organization lock + row locks serialize competing checkouts; no negative stock.
- Required idempotency keys prevent duplicate posting on an in-page retry. The
  client reuses its key after a timeout. This release has no offline checkout
  queue or persisted cart; inspect recent sales after reloading an uncertain sale.
- Server selects prices and validates account mappings; client totals and prices
  cannot override a sale. Posted documents, lines and movements are immutable.
- Manual journal reversal of commercial entries is blocked to prevent ledger/stock
  divergence. Commercial returns/reversals require a future integrated workflow.
- RLS, composite references, branch checks and RPC permission checks isolate tenants.
  Cashiers cannot read inventory acquisition values or opening/receipt cost lines.

## Scope

Available: items, warehouses, opening quantities, paid stock receipts, online cash
sales/POS, customer name on receipt, recent sale history, receipt printing and
automatic ledger posting. Online paid activation enables the core automatically.

Still pending: customer/supplier sub-ledgers, credit invoices, quotes, taxes,
returns, credit notes, purchase orders, supplier bills, transfers between warehouses,
FIFO, offline sales reconciliation, native fiscal invoice formats and plan-specific
feature/user quotas. These are not reported as completed phases 3 and 4.

## Verification

80_commerce_stock_pos.test.sql covers price tampering, exact amounts, valuation,
ledger balancing, idempotency, overselling, late ledger-failure rollback, expired
subscriptions, disabled modules, cross-tenant references, branch access, cashier
cost privacy, opening restrictions and cash restocking. commerce-concurrency.sh
races two checkouts for the last unit and requires exactly one committed sale.
The component test covers timeout retry keys and receipt printing without reposting.

import type { TFunction } from 'i18next'
import type { ReceiptData } from '@/lib/printing/types'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import type { BillingOverview, SubscriptionReceipt } from '@/services/billing'

/** Printing labels in the current language. */
export function receiptLabels(t: TFunction): ReceiptData['labels'] {
  const k = ['receipt_no', 'invoice_no', 'date', 'cashier', 'customer', 'branch', 'item', 'qty', 'price', 'total', 'discount', 'tax',
    'payment_method', 'received', 'change', 'balance', 'phone', 'tax_id'] as const
  return Object.fromEntries(k.map((key) => [key, t(`printing:labels.${key}`)])) as ReceiptData['labels']
}

/** Platform subscription receipt (issued by the platform to the merchant). */
export function subscriptionReceiptData(r: SubscriptionReceipt, orgName: string, billing: BillingOverview | undefined, t: TFunction, lang: string): ReceiptData {
  const amount = formatMoney(r.amount, r.currency, lang)
  return {
    lang: lang as ReceiptData['lang'],
    title: t('billing:receipts.document_title'),
    business: { name: billing?.support?.receipt_issuer_name || 'MDS ERP Production', address: billing?.support?.receipt_issuer_details ?? null },
    receiptNumber: r.receipt_number,
    issuedAt: formatDateTime(r.issued_at, lang),
    customer: orgName,
    lines: [{
      name: `${r.plan_name} — ${formatDate(r.period_start, lang)} → ${formatDate(r.period_end, lang)}`,
      quantity: '1', unitPrice: amount, total: amount,
    }],
    totals: [{ label: t('printing:labels.total'), value: amount, strong: true }],
    payment: { method: r.payment_method },
    qr: r.receipt_number,
    barcode: r.receipt_number,
    footer: t('billing:receipts.footer'),
    labels: receiptLabels(t),
  }
}

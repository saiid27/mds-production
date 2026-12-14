import type { TFunction } from 'i18next'
import type { Invoice } from '@/services/commerce'
import type { ReceiptData } from '@/lib/printing/types'
import { formatDateTime, formatMoney } from '@/lib/format'
import { receiptLabels } from '@/features/billing/receipt-print'

export function invoiceReceipt(invoice: Invoice, lang: string, t: TFunction): ReceiptData {
  const d = invoice.document
  const money = (n: string | undefined) => formatMoney(n ?? '0', d.currency, lang)
  const kind = d.kind === 'receipt' ? 'purchase_invoice' : d.kind === 'sale_return' ? 'credit_note' : 'invoice'
  return {
    lang: lang.startsWith('ar') ? 'ar' : lang.startsWith('fr') ? 'fr' : 'en', title: t(`commerce:${kind}`),
    business: { name: invoice.issuer.legal_name || invoice.issuer.name, address: [invoice.issuer.address, invoice.issuer.city].filter(Boolean).join(' — '), phone: invoice.issuer.phone, taxId: invoice.issuer.tax_id },
    branch: invoice.branch, invoiceNumber: d.number, issuedAt: formatDateTime(d.created_at, lang),
    customer: [invoice.party.name || d.customer_name, invoice.party.phone ? `\u2066${invoice.party.phone}\u2069` : '', invoice.party.address].filter(Boolean).join(' — '),
    lines: invoice.lines.map(l => ({ name: [l.sku, l.item_name].filter(Boolean).join(' — '), quantity: l.quantity, unitPrice: money(l.unit_price), total: money(l.total) })),
    totals: [{ label: t('commerce:total'), value: money(d.total), strong: true }, ...(d.kind === 'sale_return' ? [{ label: t('commerce:refund'), value: money(d.paid_at_post) }] : [
      { label: t('commerce:returned_total'), value: money(d.returned_total) }, { label: t('commerce:net_total'), value: money(d.net_total ?? d.total) },
      { label: t('commerce:paid'), value: money(d.paid_amount ?? d.total) }, { label: t('commerce:outstanding'), value: money(d.outstanding), strong: true },
    ])],
    footer: [invoice.original_number ? `${t('commerce:original_invoice')}: ${invoice.original_number}` : '', d.reason,
      d.due_date ? `${t('commerce:due_date')}: ${d.due_date}` : '',
      ...invoice.payments.map(p => `${p.number} — ${formatDateTime(p.created_at, lang)} — ${money(p.amount)}${p.reference ? ` — ${p.reference}` : ''}`),
      ...invoice.returns.map(r => `${t('commerce:credit_note')}: ${r.number} — ${money(r.total)}`),
    ].filter(Boolean).join('\n'), labels: receiptLabels(t),
  }
}

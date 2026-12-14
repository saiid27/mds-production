import { EscPos, columns, wrap } from './escpos'
import { PAPER_COLUMNS, containsArabic, receiptText, type PrinterProfile, type ReceiptData } from './types'
import type { Bitmap } from './raster'

/**
 * ESC/POS bytes for a receipt.
 *  - "text" mode: printer fonts (fast, Latin scripts only).
 *  - "image" mode: the receipt rendered as a bitmap — required for Arabic,
 *    because most thermal printers cannot shape Arabic or lay out RTL text.
 * Arabic content always forces image mode; without a bitmap it is an error
 * rather than a garbled receipt.
 */
export function receiptToEscPos(
  r: ReceiptData,
  profile: Pick<PrinterProfile, 'paper' | 'render_mode' | 'code_page' | 'auto_cut' | 'open_cash_drawer'>,
  bitmap?: Bitmap | null,
  opts: { openDrawer?: boolean } = {},
): Uint8Array {
  if (profile.paper !== '58mm' && profile.paper !== '80mm') throw new Error('escpos_requires_thermal_paper')
  const needsImage = profile.render_mode === 'image' || containsArabic(receiptText(r))
  const p = new EscPos(needsImage ? null : profile.code_page)

  if (needsImage) {
    if (!bitmap) throw new Error('escpos_image_required')
    p.align('center').image(bitmap)
  } else {
    const w = PAPER_COLUMNS[profile.paper]
    const rule = '-'.repeat(w)
    p.align('center').bold(true).size(1, 2).line(r.business.name).size(1, 1).bold(false)
    for (const v of [r.business.address, r.business.phone && `${r.labels.phone}: ${r.business.phone}`, r.business.taxId && `${r.labels.tax_id}: ${r.business.taxId}`])
      if (v) for (const l of wrap(v, w)) p.line(l)
    if (r.copyLabel) p.bold(true).line(r.copyLabel).bold(false)
    p.line(r.title).align('left').line(rule)
    const meta: [string, string | null | undefined][] = [
      [r.labels.branch, r.branch], [r.labels.receipt_no, r.receiptNumber], [r.labels.invoice_no, r.invoiceNumber],
      [r.labels.date, r.issuedAt], [r.labels.cashier, r.cashier], [r.labels.customer, r.customer],
    ]
    for (const [k, v] of meta) if (v) p.line(columns(k, v, w))
    p.line(rule)
    for (const l of r.lines) {
      for (const n of wrap(l.name, w)) p.line(n)
      p.line(columns(`  ${l.quantity} x ${l.unitPrice}`, l.total, w))
      if (l.discount) p.line(columns(`  ${r.labels.discount}`, `-${l.discount}`, w))
      if (l.tax) p.line(columns(`  ${r.labels.tax}`, l.tax, w))
    }
    p.line(rule)
    for (const tot of r.totals) {
      if (tot.strong) p.bold(true)
      p.line(columns(tot.label, tot.value, w))
      if (tot.strong) p.bold(false)
    }
    const pay: [string, string | null | undefined][] = [
      [r.labels.payment_method, r.payment?.method], [r.labels.received, r.payment?.received],
      [r.labels.change, r.payment?.change], [r.labels.balance, r.payment?.customerBalance],
    ]
    if (pay.some(([, v]) => v)) p.line(rule)
    for (const [k, v] of pay) if (v) p.line(columns(k, v, w))
    p.align('center')
    if (r.qr) p.feed(1).qr(r.qr, profile.paper === '58mm' ? 4 : 6)
    if (r.barcode) p.feed(1).barcode(r.barcode)
    if (r.footer) {
      p.feed(1)
      for (const l of wrap(r.footer, w)) p.line(l)
    }
  }
  p.feed(4)
  if (profile.auto_cut) p.cut()
  if (opts.openDrawer && profile.open_cash_drawer) p.openDrawer()
  return p.bytes()
}

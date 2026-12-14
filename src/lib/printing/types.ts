/** Paper formats supported by the printing system. */
export type Paper = '58mm' | '80mm' | 'a4' | 'a5'
export type PrinterType = 'thermal' | 'standard'
export type Connection = 'browser' | 'usb' | 'serial' | 'bluetooth' | 'network_bridge'
export type PrintStrategy = 'browser' | 'webusb' | 'webserial' | 'localbridge'
export type RenderMode = 'text' | 'image'

/** Stored per organisation / branch (see printer_profiles). */
export interface PrinterProfile {
  id: string
  organization_id: string
  branch_id: string | null
  name: string
  printer_type: PrinterType
  connection: Connection
  paper: Paper
  copies: number
  density: number | null
  margin_mm: number
  render_mode: RenderMode
  code_page: number | null
  auto_print: boolean
  open_cash_drawer: boolean
  auto_cut: boolean
  footer_message: string | null
  mark_duplicates: boolean
  is_default: boolean
}

export interface ReceiptLine {
  name: string
  quantity: string
  unitPrice: string
  discount?: string
  tax?: string
  total: string
}

/**
 * Everything printed on a receipt or invoice. Amounts are pre-formatted
 * strings computed by the backend; the printing layer never calculates
 * totals, prices or taxes.
 */
export interface ReceiptData {
  lang: 'ar' | 'fr' | 'en'
  title: string
  business: { name: string; address?: string | null; phone?: string | null; taxId?: string | null; logoUrl?: string | null }
  branch?: string | null
  receiptNumber?: string | null
  invoiceNumber?: string | null
  issuedAt: string
  cashier?: string | null
  customer?: string | null
  lines: ReceiptLine[]
  totals: { label: string; value: string; strong?: boolean }[]
  payment?: { method?: string | null; received?: string | null; change?: string | null; customerBalance?: string | null }
  qr?: string | null
  barcode?: string | null
  footer?: string | null
  /** e.g. "DUPLICATE — copy 2"; set by the print service for reprints. */
  copyLabel?: string | null
  labels: Record<'receipt_no' | 'invoice_no' | 'date' | 'cashier' | 'customer' | 'branch' | 'item' | 'qty' | 'price' | 'total' | 'discount' | 'tax' | 'payment_method' | 'received' | 'change' | 'balance' | 'phone' | 'tax_id', string>
}

export const PAPER_WIDTH_MM: Record<Paper, number> = { '58mm': 58, '80mm': 80, a4: 210, a5: 148 }
/** Printable dots per line at 203 dpi (typical thermal heads). */
export const PAPER_DOTS: Record<'58mm' | '80mm', number> = { '58mm': 384, '80mm': 576 }
/** Characters per line with Font A. */
export const PAPER_COLUMNS: Record<'58mm' | '80mm', number> = { '58mm': 32, '80mm': 48 }

export const isThermal = (paper: Paper): paper is '58mm' | '80mm' => paper === '58mm' || paper === '80mm'

const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/
export const containsArabic = (s: string | null | undefined) => Boolean(s && ARABIC.test(s))

/** All text that will be printed, for script detection. */
export function receiptText(r: ReceiptData): string {
  return [
    r.title, r.business.name, r.business.address, r.business.phone, r.branch, r.cashier, r.customer, r.footer, r.copyLabel,
    ...r.lines.map((l) => l.name), ...r.totals.map((t) => t.label), r.payment?.method, ...Object.values(r.labels),
  ].filter(Boolean).join('\n')
}

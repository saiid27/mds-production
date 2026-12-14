import { code128Widths, isCode128B } from './code128'
import { PAPER_DOTS, type ReceiptData } from './types'

/** Subset of CanvasRenderingContext2D used here (mockable in tests). */
export interface Ctx2D {
  canvas: { width: number; height: number }
  font: string
  fillStyle: string | CanvasGradient | CanvasPattern
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  direction: CanvasDirection
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number, maxWidth?: number): void
  measureText(text: string): { width: number }
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void
}

type Op =
  | { kind: 'text'; text: string; align: 'start' | 'center' | 'end'; size: number; bold?: boolean }
  | { kind: 'pair'; left: string; right: string; size: number; bold?: boolean }
  | { kind: 'rule' }
  | { kind: 'gap'; h: number }
  | { kind: 'barcode'; value: string }
  | { kind: 'image'; image: CanvasImageSource; size: number }

const FONT = '"Cairo Variable", "Cairo", "Noto Naskh Arabic", Tahoma, Arial, sans-serif'

function wrapText(ctx: Ctx2D, text: string, maxWidth: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth || !line) line = candidate
      else {
        out.push(line)
        line = word
      }
    }
    out.push(line)
  }
  return out
}

/**
 * Lays out the receipt on a canvas `paper` dots wide. The browser shapes
 * Arabic and handles bidirectional text; `direction = 'rtl'` mirrors the
 * layout for Arabic receipts. Returns the height used (call twice: once to
 * measure, once to draw on a canvas of the right height).
 */
export function drawReceipt(ctx: Ctx2D, r: ReceiptData, paper: '58mm' | '80mm', images: { qr?: CanvasImageSource | null; logo?: CanvasImageSource | null } = {}): number {
  const width = PAPER_DOTS[paper]
  const rtl = r.lang === 'ar'
  const base = paper === '58mm' ? 20 : 24
  const pad = 4
  const ops: Op[] = []
  if (images.logo) ops.push({ kind: 'image', image: images.logo, size: Math.round(width * 0.4) })
  ops.push({ kind: 'text', text: r.business.name, align: 'center', size: base * 1.4, bold: true })
  for (const v of [r.business.address, r.business.phone && `${r.labels.phone}: ${r.business.phone}`, r.business.taxId && `${r.labels.tax_id}: ${r.business.taxId}`])
    if (v) ops.push({ kind: 'text', text: v, align: 'center', size: base })
  if (r.copyLabel) ops.push({ kind: 'text', text: r.copyLabel, align: 'center', size: base, bold: true })
  ops.push({ kind: 'text', text: r.title, align: 'center', size: base, bold: true }, { kind: 'rule' })
  const meta: [string, string | null | undefined][] = [
    [r.labels.branch, r.branch], [r.labels.receipt_no, r.receiptNumber], [r.labels.invoice_no, r.invoiceNumber],
    [r.labels.date, r.issuedAt], [r.labels.cashier, r.cashier], [r.labels.customer, r.customer],
  ]
  for (const [k, v] of meta) if (v) ops.push({ kind: 'pair', left: k, right: v, size: base })
  ops.push({ kind: 'rule' })
  for (const l of r.lines) {
    ops.push({ kind: 'text', text: l.name, align: 'start', size: base })
    ops.push({ kind: 'pair', left: `${l.quantity} × ${l.unitPrice}`, right: l.total, size: base })
    if (l.discount) ops.push({ kind: 'pair', left: r.labels.discount, right: `-${l.discount}`, size: base })
    if (l.tax) ops.push({ kind: 'pair', left: r.labels.tax, right: l.tax, size: base })
  }
  ops.push({ kind: 'rule' })
  for (const tot of r.totals) ops.push({ kind: 'pair', left: tot.label, right: tot.value, size: tot.strong ? base * 1.2 : base, bold: tot.strong })
  const pay: [string, string | null | undefined][] = [
    [r.labels.payment_method, r.payment?.method], [r.labels.received, r.payment?.received],
    [r.labels.change, r.payment?.change], [r.labels.balance, r.payment?.customerBalance],
  ]
  if (pay.some(([, v]) => v)) ops.push({ kind: 'rule' })
  for (const [k, v] of pay) if (v) ops.push({ kind: 'pair', left: k, right: v, size: base })
  if (images.qr) ops.push({ kind: 'gap', h: 8 }, { kind: 'image', image: images.qr, size: Math.round(width * 0.45) })
  if (r.barcode && isCode128B(r.barcode)) ops.push({ kind: 'gap', h: 8 }, { kind: 'barcode', value: r.barcode })
  if (r.footer) ops.push({ kind: 'gap', h: 6 }, { kind: 'text', text: r.footer, align: 'center', size: base })
  ops.push({ kind: 'gap', h: 12 })

  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#000'
  const start = rtl ? width - pad : pad
  const end = rtl ? pad : width - pad
  let y = pad
  for (const op of ops) {
    if (op.kind === 'gap') y += op.h
    else if (op.kind === 'rule') {
      ctx.fillRect(pad, y + 4, width - 2 * pad, 2)
      y += 12
    } else if (op.kind === 'image') {
      ctx.drawImage(op.image, (width - op.size) / 2, y, op.size, op.size)
      y += op.size + 4
    } else if (op.kind === 'barcode') {
      const widths = code128Widths(op.value)
      const modules = widths.reduce((a, b) => a + b, 0)
      const m = Math.max(1, Math.floor((width - 2 * pad) / modules))
      let x = Math.round((width - modules * m) / 2)
      widths.forEach((w, i) => {
        if (i % 2 === 0) ctx.fillRect(x, y, w * m, 60)
        x += w * m
      })
      y += 64
      ctx.font = `${base}px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(op.value, width / 2, y)
      y += base + 4
    } else {
      ctx.font = `${op.bold ? '700 ' : ''}${Math.round(op.size)}px ${FONT}`
      const lh = Math.round(op.size * 1.35)
      if (op.kind === 'text') {
        ctx.textAlign = op.align === 'center' ? 'center' : 'start'
        const x = op.align === 'center' ? width / 2 : start
        for (const line of wrapText(ctx, op.text, width - 2 * pad)) {
          ctx.fillText(line, x, y)
          y += lh
        }
      } else {
        const rightWidth = ctx.measureText(op.right).width
        ctx.textAlign = 'start'
        for (const line of wrapText(ctx, op.left, width - 2 * pad - rightWidth - 8)) {
          ctx.fillText(line, start, y)
          y += lh
        }
        ctx.textAlign = 'end'
        ctx.fillText(op.right, end, y - lh)
      }
    }
  }
  return Math.ceil(y)
}

/** Renders to an offscreen canvas and returns its pixels (browser only). */
export async function renderReceiptPixels(r: ReceiptData, paper: '58mm' | '80mm', images: { qr?: CanvasImageSource | null; logo?: CanvasImageSource | null } = {}) {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.load(`20px "Cairo Variable"`).catch(() => undefined)
  }
  const width = PAPER_DOTS[paper]
  const measure = document.createElement('canvas')
  measure.width = width
  measure.height = 10
  const mctx = measure.getContext('2d')
  if (!mctx) throw new Error('canvas_unavailable')
  const height = drawReceipt(mctx as unknown as Ctx2D, r, paper, images)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas_unavailable')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  drawReceipt(ctx as unknown as Ctx2D, r, paper, images)
  return { width, height, rgba: ctx.getImageData(0, 0, width, height).data }
}

import cairoFont from '@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2?url'
import { code128Svg, isCode128B } from './code128'
import { PAPER_WIDTH_MM, isThermal, type Paper, type ReceiptData } from './types'

export function escapeHtml(s: string | null | undefined): string {
  return (s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Only image URLs we created ourselves (signed storage URLs, data URLs). */
function safeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null
  return /^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(url) ? url : null
}

function pageCss(paper: Paper, marginMm: number): string {
  const thermal = isThermal(paper)
  const width = PAPER_WIDTH_MM[paper]
  const m = Math.max(0, Math.min(20, marginMm))
  return `
@font-face { font-family: Cairo; src: url("${cairoFont}") format("woff2"); font-weight: 200 1000; font-display: block; }
@page { size: ${thermal ? `${width}mm auto` : paper.toUpperCase()}; margin: ${thermal ? 0 : 12}mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { font-family: "Cairo", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif; font-size: ${thermal ? (paper === '58mm' ? 11 : 12) : 14}px; line-height: 1.35; }
.receipt { width: ${thermal ? `${width - 2 * m}mm` : '100%'}; margin: 0 auto; padding: ${thermal ? `${m}mm` : '2mm'}; }
.center { text-align: center; }
.name { overflow-wrap: anywhere; font-size: 1.45em; font-weight: 700; }
.muted { color: #222; }
.copy { margin: 4px 0; padding: 2px; border: 1px solid #000; font-weight: 700; text-align: center; }
.title { font-weight: 700; margin-top: 4px; }
hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
thead { display: table-header-group; } tr { break-inside: avoid; page-break-inside: avoid; } .doc-head { break-inside: avoid; }
table { width: 100%; border-collapse: collapse; }
td, th { padding: 1px 0; vertical-align: top; text-align: start; }
th { font-weight: 700; border-bottom: 1px solid #000; }
.num { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; direction: ltr; unicode-bidi: isolate; }
.strong td { font-weight: 700; font-size: 1.15em; }
.ltr { direction: ltr; unicode-bidi: isolate; }
.codes { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 8px; }
.codes svg { max-width: 100%; height: auto; }
.qr svg { width: ${thermal ? (paper === '58mm' ? 28 : 36) : 30}mm; height: auto; }
.logo { max-height: 18mm; max-width: 60%; }
.footer { margin-top: 8px; white-space: pre-wrap; }
${thermal ? '' : '.doc-head { display: flex; justify-content: space-between; gap: 16px; } .doc-head > div { flex: 1; min-width: 0; } .doc-head .center { text-align: start; } .meta-value { overflow-wrap: anywhere; } .name { font-size: 1.8em; } td, th { padding: 4px 6px; } tbody tr { border-bottom: 1px solid #ddd; }'}
`
}

/**
 * Self-contained HTML document for browser printing (thermal 58/80 mm, A4,
 * A5). No navigation or interface elements: only the document itself.
 * `qrSvg` is SVG produced by the qrcode library from `r.qr`.
 */
export function receiptHtml(r: ReceiptData, paper: Paper, opts: { marginMm?: number; qrSvg?: string | null } = {}): string {
  const rtl = r.lang === 'ar'
  const thermal = isThermal(paper)
  const e = escapeHtml
  const meta: [string, string | null | undefined][] = [
    [r.labels.branch, r.branch], [r.labels.receipt_no, r.receiptNumber], [r.labels.invoice_no, r.invoiceNumber],
    [r.labels.date, r.issuedAt], [r.labels.cashier, r.cashier], [r.labels.customer, r.customer],
  ]
  const pay: [string, string | null | undefined][] = [
    [r.labels.payment_method, r.payment?.method], [r.labels.received, r.payment?.received],
    [r.labels.change, r.payment?.change], [r.labels.balance, r.payment?.customerBalance],
  ]
  const logo = safeImageUrl(r.business.logoUrl)
  const hasDiscount = r.lines.some(l => l.discount)
  const hasTax = r.lines.some(l => l.tax)
  const lines = r.lines.map((l) => thermal
    ? `<tr><td colspan="2">${e(l.name)}</td></tr><tr><td class="muted"><span class="ltr">${e(l.quantity)} × ${e(l.unitPrice)}</span>${l.discount ? ` · ${e(r.labels.discount)} <span class="ltr">-${e(l.discount)}</span>` : ''}${l.tax ? ` · ${e(r.labels.tax)} <span class="ltr">${e(l.tax)}</span>` : ''}</td><td class="num">${e(l.total)}</td></tr>`
    : `<tr><td>${e(l.name)}</td><td class="num">${e(l.quantity)}</td><td class="num">${e(l.unitPrice)}</td>${hasDiscount ? `<td class="num">${e(l.discount ?? '')}</td>` : ''}${hasTax ? `<td class="num">${e(l.tax ?? '')}</td>` : ''}<td class="num">${e(l.total)}</td></tr>`).join('')
  const itemsHead = thermal ? '' : `<thead><tr><th>${e(r.labels.item)}</th><th class="num">${e(r.labels.qty)}</th><th class="num">${e(r.labels.price)}</th>${hasDiscount ? `<th class="num">${e(r.labels.discount)}</th>` : ''}${hasTax ? `<th class="num">${e(r.labels.tax)}</th>` : ''}<th class="num">${e(r.labels.total)}</th></tr></thead>`
  const barcode = r.barcode && isCode128B(r.barcode) ? `<div>${code128Svg(r.barcode)}<div class="ltr center">${e(r.barcode)}</div></div>` : ''
  const qr = opts.qrSvg ? `<div class="qr">${opts.qrSvg}</div>` : ''

  return `<!DOCTYPE html>
<html lang="${r.lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${e(r.title)}</title>
<style>${pageCss(paper, opts.marginMm ?? 2)}</style></head>
<body><div class="receipt">
<div class="doc-head"><div class="center">
${logo ? `<img class="logo" src="${e(logo)}" alt="">` : ''}
<div class="name">${e(r.business.name)}</div>
${r.business.address ? `<div class="muted">${e(r.business.address)}</div>` : ''}
${r.business.phone ? `<div class="muted">${e(r.labels.phone)}: <span class="ltr">${e(r.business.phone)}</span></div>` : ''}
${r.business.taxId ? `<div class="muted">${e(r.labels.tax_id)}: <span class="ltr">${e(r.business.taxId)}</span></div>` : ''}
</div><div class="${thermal ? 'center' : ''}">
${r.copyLabel ? `<div class="copy">${e(r.copyLabel)}</div>` : ''}
<div class="title">${e(r.title)}</div>
<table>${meta.filter(([, v]) => v).map(([k, v]) => `<tr><td>${e(k)}</td><td class="meta-value" dir="auto">${e(v)}</td></tr>`).join('')}</table>
</div></div>
<hr>
<table>${itemsHead}<tbody>${lines}</tbody></table>
<hr>
<table>${r.totals.map((tot) => `<tr${tot.strong ? ' class="strong"' : ''}><td>${e(tot.label)}</td><td class="num">${e(tot.value)}</td></tr>`).join('')}</table>
${pay.some(([, v]) => v) ? `<hr><table>${pay.filter(([, v]) => v).map(([k, v]) => `<tr><td>${e(k)}</td><td class="num">${e(v)}</td></tr>`).join('')}</table>` : ''}
${qr || barcode ? `<div class="codes">${qr}${barcode}</div>` : ''}
${r.footer ? `<div class="footer center">${e(r.footer)}</div>` : ''}
</div></body></html>`
}

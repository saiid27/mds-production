import { CODE128_PATTERNS, code128Svg, code128Values, isCode128B } from './code128'
import { encodeText } from './encoding'
import { EscPos, columns, wrap } from './escpos'
import { densityThreshold, rasterCommands, toMonochrome } from './raster'
import { receiptToEscPos } from './receipt-escpos'
import { receiptHtml } from './receipt-html'
import { drawReceipt, type Ctx2D } from './receipt-canvas'
import { commitThenPrint } from './pipeline'
import { containsArabic, type ReceiptData } from './types'

const LABELS = {
  receipt_no: 'Receipt', invoice_no: 'Invoice', date: 'Date', cashier: 'Cashier', customer: 'Customer', branch: 'Branch',
  item: 'Item', qty: 'Qty', price: 'Price', total: 'Total', discount: 'Discount', tax: 'Tax', payment_method: 'Payment',
  received: 'Received', change: 'Change', balance: 'Balance', phone: 'Tel', tax_id: 'Tax ID',
}

const receipt = (over: Partial<ReceiptData> = {}): ReceiptData => ({
  lang: 'fr', title: 'Reçu', business: { name: 'Boutique Café', address: 'Nouakchott', phone: '+222 36 00 00 01' },
  receiptNumber: 'R-0001', issuedAt: '2026-12-14 10:00', cashier: 'Aïcha',
  lines: [{ name: 'Thé vert', quantity: '2', unitPrice: '150.00', total: '300.00' }],
  totals: [{ label: 'Total', value: '300.00 MRU', strong: true }],
  payment: { method: 'Espèces', received: '500.00', change: '200.00' },
  qr: 'R-0001', barcode: 'R-0001', footer: 'Merci !', labels: LABELS, ...over,
})

const bytesInclude = (hay: Uint8Array, needle: number[]) =>
  hay.some((_, i) => needle.every((b, j) => hay[i + j] === b))

describe('Code 128', () => {
  it('has well-formed patterns (11 modules, stop 13)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107)
    CODE128_PATTERNS.forEach((p, i) => expect([...p].reduce((a, b) => a + Number(b), 0)).toBe(i === 106 ? 13 : 11))
  })
  it('computes the modulo-103 checksum', () => {
    // Start B (104) + 'A' (33) × 1 = 137 → 137 mod 103 = 34
    expect(code128Values('A')).toEqual([104, 33, 34, 106])
  })
  it('accepts printable ASCII only', () => {
    expect(isCode128B('INV-2026-0001')).toBe(true)
    expect(isCode128B('فاتورة')).toBe(false)
    expect(isCode128B('')).toBe(false)
    expect(code128Svg('AB')).toMatch(/^<svg[^>]*>(<rect [^>]+\/>)+<\/svg>$/)
  })
})

describe('ESC/POS', () => {
  it('encodes French text with code page 858 and falls back to ASCII without one', () => {
    expect([...encodeText('é€', 19)]).toEqual([0x82, 0xd5])
    expect(new TextDecoder().decode(encodeText('Café €', null))).toBe('Cafe EUR')
  })
  it('lays out columns and wraps text to the paper width', () => {
    expect(columns('Total', '300.00', 20)).toBe('Total         300.00')
    expect(columns('A very long product name', '1.00', 16)).toHaveLength(16)
    expect(wrap('one two three four', 9)).toEqual(['one two', 'three', 'four'])
  })
  it('starts with ESC @ and cuts / opens the drawer only when enabled', () => {
    const profile = { paper: '80mm' as const, render_mode: 'text' as const, code_page: 19, auto_cut: true, open_cash_drawer: false }
    const b = receiptToEscPos(receipt(), profile, null, { openDrawer: true })
    expect([...b.slice(0, 2)]).toEqual([0x1b, 0x40])
    expect(bytesInclude(b, [0x1d, 0x56, 0x42, 0x00])).toBe(true)
    expect(bytesInclude(b, [0x1b, 0x70, 0x00])).toBe(false)
    const withDrawer = receiptToEscPos(receipt(), { ...profile, open_cash_drawer: true }, null, { openDrawer: true })
    expect(bytesInclude(withDrawer, [0x1b, 0x70, 0x00])).toBe(true)
    const noCut = receiptToEscPos(receipt(), { ...profile, auto_cut: false })
    expect(bytesInclude(noCut, [0x1d, 0x56, 0x42])).toBe(false)
  })
  it('never sends Arabic as text: an image is required', () => {
    const ar = receipt({ lang: 'ar', business: { name: 'متجر النور' } })
    expect(containsArabic('متجر')).toBe(true)
    const profile = { paper: '58mm' as const, render_mode: 'text' as const, code_page: 19, auto_cut: true, open_cash_drawer: false }
    expect(() => receiptToEscPos(ar, profile)).toThrow('escpos_image_required')
    const bmp = toMonochrome(new Uint8ClampedArray(16 * 2 * 4), 16, 2)
    const b = receiptToEscPos(ar, profile, bmp)
    expect(bytesInclude(b, [0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0])).toBe(true)
  })
  it('refuses ESC/POS output for A4/A5 paper', () => {
    expect(() => receiptToEscPos(receipt(), { paper: 'a4', render_mode: 'text', code_page: null, auto_cut: false, open_cash_drawer: false })).toThrow()
  })
  it('emits native QR and CODE128 commands', () => {
    const b = new EscPos().qr('X').barcode('AB').bytes()
    expect(bytesInclude(b, [0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32])).toBe(true)
    expect(bytesInclude(b, [0x1d, 0x6b, 73, 4, 0x7b, 0x42, 65, 66])).toBe(true)
  })
})

describe('raster images', () => {
  it('packs dark pixels as 1 bits, MSB first, honouring alpha', () => {
    const w = 10
    const rgba = new Uint8ClampedArray(w * 1 * 4).fill(255)
    rgba.set([0, 0, 0, 255], 0) // x=0 black
    rgba.set([0, 0, 0, 255], 9 * 4) // x=9 black
    rgba.set([0, 0, 0, 0], 4) // x=1 transparent → white
    const bmp = toMonochrome(rgba, w, 1)
    expect([...bmp.data]).toEqual([0b10000000, 0b01000000])
  })
  it('splits tall images into bands', () => {
    const bmp = { width: 8, height: 300, data: new Uint8Array(300) }
    const bands = rasterCommands(bmp, 128)
    expect(bands.map((b) => b.length - 8)).toEqual([128, 128, 44])
  })
  it('maps density to a darker threshold', () => {
    expect(densityThreshold(1)).toBeLessThan(densityThreshold(8))
    expect(densityThreshold(null)).toBe(densityThreshold(4))
  })
})

describe('HTML receipts', () => {
  it('escapes all user data (no markup injection)', () => {
    const html = receiptHtml(receipt({ business: { name: '<img src=x onerror=alert(1)>' }, footer: '"><script>alert(1)</script>' }), '80mm')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })
  it('uses the paper size and contains no application chrome', () => {
    expect(receiptHtml(receipt(), '58mm')).toContain('size: 58mm auto')
    expect(receiptHtml(receipt(), '80mm')).toContain('size: 80mm auto')
    expect(receiptHtml(receipt(), 'a4')).toContain('size: A4')
    expect(receiptHtml(receipt(), 'a5')).toContain('size: A5')
    expect(receiptHtml(receipt(), '80mm')).not.toMatch(/<(nav|button|header)\b/)
  })
  it('renders Arabic receipts right-to-left with amounts isolated left-to-right', () => {
    const html = receiptHtml(receipt({ lang: 'ar', title: 'إيصال', business: { name: 'متجر النور' } }), '80mm')
    expect(html).toContain('<html lang="ar" dir="rtl">')
    expect(html).toContain('متجر النور')
    expect(html).toMatch(/\.num \{[^}]*direction: ltr/)
  })
  it('only embeds https or data: image URLs for the logo', () => {
    expect(receiptHtml(receipt({ business: { name: 'X', logoUrl: 'javascript:alert(1)' } }), '80mm')).not.toContain('javascript:')
    expect(receiptHtml(receipt({ business: { name: 'X', logoUrl: 'https://cdn.example/logo.png' } }), '80mm')).toContain('https://cdn.example/logo.png')
  })
  it('includes the duplicate label and the barcode', () => {
    const html = receiptHtml(receipt({ copyLabel: 'DUPLICATE — copy 2' }), '80mm', { qrSvg: '<svg id="qr"></svg>' })
    expect(html).toContain('DUPLICATE — copy 2')
    expect(html).toContain('<svg id="qr"></svg>')
    expect(html).toContain('aria-label="barcode"')
  })
})

describe('image rendering (Arabic)', () => {
  const mockCtx = () => {
    const calls: { text: string; x: number; dir: string; align: string }[] = []
    const ctx: Ctx2D = {
      canvas: { width: 576, height: 10 }, font: '', fillStyle: '#000', textAlign: 'start', textBaseline: 'top', direction: 'ltr',
      fillRect: () => undefined,
      fillText(text, x) { calls.push({ text, x, dir: this.direction, align: this.textAlign }) },
      measureText: (s) => ({ width: s.length * 10 }),
      drawImage: () => undefined,
    }
    return { ctx, calls }
  }
  it('draws Arabic right-to-left with start-aligned text on the right edge', () => {
    const { ctx, calls } = mockCtx()
    const h = drawReceipt(ctx, receipt({ lang: 'ar', business: { name: 'متجر النور' }, lines: [{ name: 'شاي أخضر', quantity: '2', unitPrice: '150', total: '300' }] }), '80mm')
    expect(h).toBeGreaterThan(100)
    expect(calls.every((c) => c.dir === 'rtl')).toBe(true)
    const item = calls.find((c) => c.text === 'شاي أخضر')!
    expect(item.align).toBe('start')
    expect(item.x).toBe(576 - 4)
  })
  it('draws Latin receipts left-to-right', () => {
    const { ctx, calls } = mockCtx()
    drawReceipt(ctx, receipt(), '58mm')
    expect(calls.find((c) => c.text === 'Thé vert')).toMatchObject({ dir: 'ltr', x: 4 })
  })
})

describe('commit-then-print', () => {
  it('commits once and prints after the commit', async () => {
    const order: string[] = []
    const out = await commitThenPrint(async () => { order.push('commit'); return { id: 'S1' } }, async () => { order.push('print') }, { autoPrint: true })
    expect(order).toEqual(['commit', 'print'])
    expect(out.printed).toBe(true)
  })
  it('never prints when the commit fails', async () => {
    const print = vi.fn()
    await expect(commitThenPrint(async () => { throw new Error('db') }, print, { autoPrint: true })).rejects.toThrow('db')
    expect(print).not.toHaveBeenCalled()
  })
  it('keeps the committed document when printing fails, and retries print only', async () => {
    const commit = vi.fn(async () => ({ id: 'S1' }))
    let fail = true
    const print = vi.fn(async () => { if (fail) throw new Error('printer_offline') })
    const out = await commitThenPrint(commit, print, { autoPrint: true })
    expect(out.printed).toBe(false)
    expect(out.document).toEqual({ id: 'S1' })
    fail = false
    const retried = await out.retryPrint()
    expect(retried.printed).toBe(true)
    expect(commit).toHaveBeenCalledTimes(1) // no duplicate sale / accounting entry
    expect(print).toHaveBeenCalledTimes(2)
    expect(print).toHaveBeenLastCalledWith({ id: 'S1' })
  })
  it('does not print when automatic printing is off', async () => {
    const print = vi.fn()
    const out = await commitThenPrint(async () => 1, print, { autoPrint: false })
    expect(print).not.toHaveBeenCalled()
    expect(out.printed).toBe(false)
  })
})

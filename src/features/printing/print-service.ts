import QRCode from 'qrcode'
import { printHtmlDocument } from '@/lib/printing/browser-print'
import { receiptHtml } from '@/lib/printing/receipt-html'
import { receiptToEscPos } from '@/lib/printing/receipt-escpos'
import { renderReceiptPixels } from '@/lib/printing/receipt-canvas'
import { densityThreshold, toMonochrome } from '@/lib/printing/raster'
import { containsArabic, isThermal, receiptText, type Paper, type PrinterProfile, type PrintStrategy, type ReceiptData } from '@/lib/printing/types'
import type { PrinterTransport } from '@/lib/printing/transports'
import { printCount, recordPrintJob, type PrintDocumentType } from '@/services/printing'

/** Used when no printer profile is configured: browser printing on A4. */
export const BROWSER_DEFAULT: Pick<PrinterProfile, 'paper' | 'copies' | 'margin_mm' | 'connection' | 'printer_type' | 'render_mode' | 'code_page' | 'auto_cut' | 'open_cash_drawer' | 'density' | 'mark_duplicates'> = {
  paper: 'a4', copies: 1, margin_mm: 2, connection: 'browser', printer_type: 'standard', render_mode: 'image', code_page: null,
  auto_cut: false, open_cash_drawer: false, density: null, mark_duplicates: true,
}

export class PrintError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
    this.name = 'PrintError'
  }
}

export interface PrintRequest {
  orgId: string
  branchId: string | null
  documentType: PrintDocumentType
  documentId: string | null
  data: ReceiptData
  profile: (Partial<PrinterProfile> & typeof BROWSER_DEFAULT) | null
  /** Override the paper for this print (e.g. A4 copy of a thermal receipt). */
  paper?: Paper
  transport: PrinterTransport | null
  /** Opens the cash drawer after a completed cash sale (if the profile allows). */
  openDrawer?: boolean
  duplicateLabel: (copy: number) => string
}

const qrSvg = (text: string) => QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 0 })

async function qrImage(text: string): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  await QRCode.toCanvas(canvas, text, { errorCorrectionLevel: 'M', margin: 0, width: 256 })
  return canvas
}

function strategyFor(profile: PrintRequest['profile'], paper: Paper): PrintStrategy {
  if (!profile || profile.connection === 'browser' || !isThermal(paper)) return 'browser'
  if (profile.connection === 'usb') return 'webusb'
  if (profile.connection === 'network_bridge') return 'localbridge'
  if (profile.connection === 'serial' || profile.connection === 'bluetooth') return 'webserial'
  // Unknown transports must fail explicitly.
  throw new PrintError('transport_unsupported')
}

/**
 * Prints a document and records the attempt (success or failure) in the
 * print history. Never reports success for a printer that is not connected.
 */
export async function printDocument(req: PrintRequest): Promise<{ copyNumber: number }> {
  const profile = req.profile ?? BROWSER_DEFAULT
  const paper = req.paper ?? profile.paper
  let strategy: PrintStrategy = 'browser'
  let firstCopy = 0
  try {
    strategy = strategyFor(req.profile, paper)
    const prior = await printCount(req.orgId, req.documentType, req.documentId)
    const copies = Math.max(1, Math.min(5, profile.copies ?? 1))
    for (let i = 0; i < copies; i++) {
      const copyNumber = prior + i + 1
      if (!firstCopy) firstCopy = copyNumber
      const data: ReceiptData = { ...req.data, copyLabel: copyNumber > 1 && profile.mark_duplicates ? req.duplicateLabel(copyNumber) : null }
      if (strategy === 'browser') {
        const html = receiptHtml(data, paper, { marginMm: profile.margin_mm, qrSvg: data.qr ? await qrSvg(data.qr) : null })
        await printHtmlDocument(html)
      } else {
        if (!req.transport || !req.transport.connected || req.transport.kind !== strategy) throw new PrintError('printer_not_connected')
        const thermal = paper as '58mm' | '80mm'
        const needsImage = profile.render_mode === 'image' || containsArabic(receiptText(data))
        let bitmap = null
        if (needsImage) {
          const px = await renderReceiptPixels(data, thermal, { qr: data.qr ? await qrImage(data.qr) : null })
          bitmap = toMonochrome(px.rgba, px.width, px.height, densityThreshold(profile.density))
        }
        const bytes = receiptToEscPos({ ...data, qr: needsImage ? null : data.qr }, { ...profile, paper: thermal }, bitmap, { openDrawer: req.openDrawer && i === 0 })
        await req.transport.write(bytes)
      }
      await recordPrintJob({ orgId: req.orgId, documentType: req.documentType, documentId: req.documentId, profileId: req.profile?.id ?? null, branchId: req.branchId, strategy, status: 'sent' })
    }
    return { copyNumber: firstCopy }
  } catch (e) {
    const code = e instanceof PrintError ? e.code : e instanceof Error && /^[a-z_]+$/.test(e.message) ? e.message : 'print_failed'
    // Best effort: a failure to log must not hide the printing error itself.
    await recordPrintJob({ orgId: req.orgId, documentType: req.documentType, documentId: req.documentId, profileId: req.profile?.id ?? null, branchId: req.branchId, strategy, status: 'failed', errorCode: code }).catch(() => undefined)
    throw new PrintError(code)
  }
}

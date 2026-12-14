import { encodeText } from './encoding'
import { isCode128B } from './code128'
import { rasterCommands, type Bitmap } from './raster'

const ESC = 0x1b
const GS = 0x1d

/**
 * Minimal ESC/POS command builder (Epson-compatible command set). Only
 * standard commands are used; printers differ, so every capability that is
 * not universal (cutter, drawer, QR, code pages) is opt-in per printer
 * profile and must be confirmed with a test print on the real device.
 */
export class EscPos {
  private chunks: Uint8Array[] = []
  private codePage: number | null
  constructor(codePage: number | null = null) {
    this.codePage = codePage
    this.raw([ESC, 0x40]) // initialise
    if (codePage != null) this.raw([ESC, 0x74, codePage])
  }

  raw(bytes: number[] | Uint8Array) {
    this.chunks.push(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes))
    return this
  }
  align(a: 'left' | 'center' | 'right') {
    return this.raw([ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2])
  }
  bold(on: boolean) {
    return this.raw([ESC, 0x45, on ? 1 : 0])
  }
  /** Character size multiplier 1–8 (GS !). */
  size(width = 1, height = 1) {
    const w = Math.min(8, Math.max(1, width)) - 1
    const h = Math.min(8, Math.max(1, height)) - 1
    return this.raw([GS, 0x21, (w << 4) | h])
  }
  text(s: string) {
    return this.raw(encodeText(s, this.codePage))
  }
  line(s = '') {
    return this.text(s).raw([0x0a])
  }
  feed(lines = 1) {
    return this.raw([ESC, 0x64, Math.min(255, Math.max(0, lines))])
  }
  image(bmp: Bitmap) {
    for (const band of rasterCommands(bmp)) this.raw(band)
    return this
  }
  /** Native QR code (GS ( k, model 2). */
  qr(data: string, moduleSize = 6) {
    const bytes = new TextEncoder().encode(data)
    const len = bytes.length + 3
    return this.raw([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]) // model 2
      .raw([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, Math.min(16, Math.max(1, moduleSize))])
      .raw([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]) // error correction M
      .raw([GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30])
      .raw(bytes)
      .raw([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30])
  }
  /** Native CODE128 (subset B) with human-readable text below. */
  barcode(data: string, height = 60) {
    if (!isCode128B(data)) return this
    const payload = [0x7b, 0x42, ...[...data].map((c) => c.charCodeAt(0))]
    return this.raw([GS, 0x68, Math.min(255, height)]).raw([GS, 0x77, 2]).raw([GS, 0x48, 2])
      .raw([GS, 0x6b, 73, payload.length, ...payload])
  }
  /** Pulse on drawer pin 2 (only if the profile enables it). */
  openDrawer() {
    return this.raw([ESC, 0x70, 0x00, 0x19, 0xfa])
  }
  /** Feed and partial cut (only if the profile enables it). */
  cut() {
    return this.raw([GS, 0x56, 0x42, 0x00])
  }
  bytes(): Uint8Array {
    const total = this.chunks.reduce((n, c) => n + c.length, 0)
    const out = new Uint8Array(total)
    let o = 0
    for (const c of this.chunks) {
      out.set(c, o)
      o += c.length
    }
    return out
  }
}

/** Two columns on one line: left text, right-aligned value. */
export function columns(left: string, right: string, width: number): string {
  const r = right.slice(0, width)
  const room = Math.max(0, width - r.length - 1)
  const l = left.length > room ? left.slice(0, Math.max(0, room - 1)) + '…' : left
  return l + ' '.repeat(Math.max(1, width - l.length - r.length)) + r
}

/** Word-wraps text to the column width. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word
      else if ((line + ' ' + word).length <= width) line += ' ' + word
      else {
        out.push(line)
        line = word
      }
      while (line.length > width) {
        out.push(line.slice(0, width))
        line = line.slice(width)
      }
    }
    out.push(line)
  }
  return out
}

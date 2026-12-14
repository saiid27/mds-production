/**
 * Text encoding for ESC/POS text mode. Thermal printers use single-byte code
 * pages; Arabic needs shaping and right-to-left layout that most printers do
 * not implement, so Arabic receipts are printed as images (see raster.ts).
 */

/** Code page 850 (also the basis of 858) for characters above 0x7F. */
const CP850: Record<string, number> = {
  Ç: 0x80, ü: 0x81, é: 0x82, â: 0x83, ä: 0x84, à: 0x85, å: 0x86, ç: 0x87, ê: 0x88, ë: 0x89, è: 0x8a, ï: 0x8b, î: 0x8c,
  ì: 0x8d, Ä: 0x8e, Å: 0x8f, É: 0x90, æ: 0x91, Æ: 0x92, ô: 0x93, ö: 0x94, ò: 0x95, û: 0x96, ù: 0x97, ÿ: 0x98, Ö: 0x99,
  Ü: 0x9a, ø: 0x9b, '£': 0x9c, Ø: 0x9d, '×': 0x9e, á: 0xa0, í: 0xa1, ó: 0xa2, ú: 0xa3, ñ: 0xa4, Ñ: 0xa5, '«': 0xae,
  '»': 0xaf, Á: 0xb5, Â: 0xb6, À: 0xb7, '©': 0xb8, ã: 0xc6, Ã: 0xc7, Ê: 0xd2, Ë: 0xd3, È: 0xd4, Í: 0xd6, Î: 0xd7,
  Ï: 0xd8, Ì: 0xde, Ó: 0xe0, ß: 0xe1, Ô: 0xe2, Ò: 0xe3, õ: 0xe4, Õ: 0xe5, Ú: 0xe9, Û: 0xea, Ù: 0xeb, '°': 0xf8,
}
/** CP858 = CP850 with the euro sign at 0xD5. */
const CP858: Record<string, number> = { ...CP850, '€': 0xd5 }

/** ESC t values for the supported tables (Epson numbering). */
export const CODE_PAGES = { 2: CP850, 19: CP858 } as const
export type SupportedCodePage = keyof typeof CODE_PAGES

/** Removes diacritics for printers without a configured code page. */
function asciiFallback(ch: string): string {
  const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/^[\x20-\x7e]$/.test(base)) return base
  if (ch === '€') return 'EUR'
  if (ch === ' ' || ch === ' ') return ' '
  return '?'
}

export function encodeText(text: string, codePage: number | null): Uint8Array {
  const table = codePage != null && codePage in CODE_PAGES ? CODE_PAGES[codePage as SupportedCodePage] : null
  const out: number[] = []
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code === 0x0a || (code >= 0x20 && code < 0x7f)) out.push(code)
    else if (table && table[ch] !== undefined) out.push(table[ch]!)
    else for (const c of asciiFallback(ch)) out.push(c.charCodeAt(0))
  }
  return Uint8Array.from(out)
}

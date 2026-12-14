/**
 * CSV export. Cells that could be interpreted as spreadsheet formulas
 * (=, +, -, @, tab, CR) are prefixed with an apostrophe to prevent CSV
 * injection — except plain signed numbers, which stay numeric.
 * A UTF-8 BOM is prepended so Excel opens Arabic text correctly.
 */
const NUMERIC = /^-?\d+(\.\d+)?$/

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  let s = String(value)
  if (/^[=+\-@\t\r]/.test(s) && !NUMERIC.test(s)) s = `'${s}`
  if (/[",\n\r;]/.test(s)) s = `"${s.replace(/"/g, '""')}"`
  return s
}

export function toCsv(rows: unknown[][]): string {
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
}

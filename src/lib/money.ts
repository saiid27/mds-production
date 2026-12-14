import Decimal from 'decimal.js'

/**
 * Decimal arithmetic for frontend PREVIEWS only. Authoritative amounts are
 * always recalculated by PostgreSQL (NUMERIC) when a document is saved.
 * Binary floating point is never used for money.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export type MoneyInput = Decimal.Value | null | undefined

/** Decimal places per currency (mirrors public.currencies). */
export const CURRENCY_DECIMALS: Record<string, number> = {
  MRU: 2,
  MRO: 2,
  USD: 2,
  EUR: 2,
  XOF: 0,
  MAD: 2,
  GBP: 2,
}

/** Statutory ratio between the current and legacy ouguiya. */
export const MRO_PER_MRU = 10

export function currencyDecimals(code: string): number {
  return CURRENCY_DECIMALS[code] ?? 2
}

function isGrouped(value: string, sep: ',' | '.'): boolean {
  return new RegExp(`^-?\\d{1,3}(\\${sep}\\d{3})+$`).test(value)
}

/** Parses user input ("1 234,50", "1,234.50", "1234.5") into a Decimal; null if invalid/empty. */
export function parseAmount(input: MoneyInput): Decimal | null {
  if (input === null || input === undefined) return null
  if (input instanceof Decimal) return input
  if (typeof input === 'number') return Number.isFinite(input) ? new Decimal(input) : null
  let s = String(input).trim().replace(/[\s\u00a0\u202f]/g, '')
  // Arabic-Indic and Eastern Arabic-Indic digits → ASCII
  s = s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  s = s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  s = s.replace(/٫/g, '.').replace(/٬/g, ',')
  if (s === '' || s === '-') return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    // Both separators: the right-most one is the decimal separator and the other
    // must form valid thousands groups ("1.234,50", "1,234.50").
    const idx = Math.max(lastComma, lastDot)
    const group = idx === lastComma ? '.' : ','
    const intPart = s.slice(0, idx)
    const frac = s.slice(idx + 1)
    if (!isGrouped(intPart, group) || !/^\d+$/.test(frac)) return null
    s = `${intPart.split(group).join('')}.${frac}`
  } else if (lastComma > -1) {
    // A single comma is a decimal comma (fr-FR: "12,5", "0,0263") unless it is followed by
    // exactly three digits after a non-zero integer part ("1,234" = one thousand two hundred…).
    const m = /^(-?\d+),(\d+)$/.exec(s)
    if (m && !(m[2]!.length === 3 && !/^-?0+$/.test(m[1]!))) s = `${m[1]}.${m[2]}`
    else if (isGrouped(s, ',')) s = s.replace(/,/g, '')
    else return null
  } else if (s.indexOf('.') !== lastDot) {
    // Several dots and no comma: dots must be thousands separators ("1.234.567").
    if (!isGrouped(s, '.')) return null
    s = s.replace(/\./g, '')
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return new Decimal(s)
}

export function toDecimal(input: MoneyInput): Decimal {
  return parseAmount(input) ?? new Decimal(0)
}

export function sum(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0))
}

export function roundTo(value: MoneyInput, decimals: number): Decimal {
  return toDecimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
}

/** True when the value has no more decimals than the currency allows. */
export function hasValidPrecision(value: MoneyInput, currency: string): boolean {
  const d = parseAmount(value)
  return d !== null && d.decimalPlaces() <= currencyDecimals(currency)
}

/** Converts a transaction amount to base currency (same rounding as the server). */
export function toBase(amount: MoneyInput, rate: MoneyInput, baseCurrency: string): Decimal {
  return roundTo(toDecimal(amount).times(toDecimal(rate)), currencyDecimals(baseCurrency))
}

export function mruToMro(amount: MoneyInput): Decimal {
  return toDecimal(amount).times(MRO_PER_MRU)
}

export function mroToMru(amount: MoneyInput): Decimal {
  return roundTo(toDecimal(amount).dividedBy(MRO_PER_MRU), currencyDecimals('MRU'))
}

export interface LineAmounts {
  debit?: MoneyInput
  credit?: MoneyInput
}

export interface JournalTotals {
  debit: Decimal
  credit: Decimal
  difference: Decimal
  balanced: boolean
}

/** Preview of journal totals; posting validation happens on the server. */
export function journalTotals(lines: LineAmounts[]): JournalTotals {
  const debit = sum(lines.map((l) => l.debit))
  const credit = sum(lines.map((l) => l.credit))
  const difference = debit.minus(credit)
  return { debit, credit, difference, balanced: difference.isZero() && debit.greaterThan(0) }
}

/** Serialises a Decimal for RPC payloads (string preserves exact precision). */
export function toWire(value: MoneyInput): string {
  return toDecimal(value).toFixed()
}

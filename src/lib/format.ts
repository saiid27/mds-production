import { format as dfFormat, parseISO } from 'date-fns'
import { ar, enGB, fr } from 'date-fns/locale'
import { currencyDecimals, toDecimal, type MoneyInput } from './money'

export type AppLanguage = 'ar' | 'fr' | 'en'

const INTL_LOCALE: Record<AppLanguage, string> = {
  // Latin digits in Arabic UI: standard practice in Mauritanian business documents.
  ar: 'ar-MR-u-nu-latn',
  fr: 'fr-FR',
  en: 'en-GB',
}
const DATE_LOCALE = { ar, fr, en: enGB }

export function intlLocale(lang: string): string {
  return INTL_LOCALE[(lang as AppLanguage)] ?? INTL_LOCALE.fr
}

/**
 * Formats an amount with grouping and the currency's decimals. Uses the
 * Decimal's exact string (no float conversion) for the digits; Intl only
 * supplies locale separators.
 */
export function formatAmount(value: MoneyInput, currency: string, lang: string): string {
  const decimals = currencyDecimals(currency)
  const d = toDecimal(value).toDecimalPlaces(decimals)
  const negative = d.isNegative() && !d.isZero()
  const [intPart = '0', fracPart = ''] = d.abs().toFixed(decimals).split('.')
  const parts = new Intl.NumberFormat(intlLocale(lang), { minimumFractionDigits: 1 }).formatToParts(1000.5)
  const group = parts.find((p) => p.type === 'group')?.value ?? ','
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.'
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, group)
  const body = fracPart ? `${grouped}${decimal}${fracPart}` : grouped
  return negative ? `-${body}` : body
}

export function formatMoney(value: MoneyInput, currency: string, lang: string): string {
  const amount = formatAmount(value, currency, lang)
  return lang === 'ar' ? `${amount} ${currency}` : `${amount} ${currency}`
}

/** Compact KPI display (e.g. 1.2 M). Display only. */
export function formatCompact(value: MoneyInput, lang: string): string {
  const n = toDecimal(value).toNumber()
  return new Intl.NumberFormat(intlLocale(lang), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

export function formatPercent(value: MoneyInput, lang: string): string {
  return new Intl.NumberFormat(intlLocale(lang), { style: 'percent', maximumFractionDigits: 1 }).format(
    toDecimal(value).toNumber(),
  )
}

export function formatDate(value: string | Date | null | undefined, lang: string, pattern = 'P'): string {
  if (!value) return ''
  const d = typeof value === 'string' ? parseISO(value) : value
  return dfFormat(d, pattern, { locale: DATE_LOCALE[(lang as AppLanguage)] ?? fr })
}

export function formatDateTime(value: string | Date | null | undefined, lang: string): string {
  return formatDate(value, lang, 'Pp')
}

/** yyyy-MM-dd in local time (for date inputs and RPC parameters). */
export function isoDate(d: Date): string {
  return dfFormat(d, 'yyyy-MM-dd')
}

import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min'

/** Mauritania is the default country (+222). */
export const DEFAULT_COUNTRY: CountryCode = 'MR'

/** Countries listed first in the selector (regional + frequent). */
const PREFERRED: CountryCode[] = ['MR', 'SN', 'ML', 'MA', 'DZ', 'TN', 'GM', 'GN', 'CI', 'FR', 'ES', 'AE', 'SA', 'US', 'GB']

export interface CountryOption {
  code: CountryCode
  dialCode: string
  name: string
}

/** Every supported country with its calling code, names localised with Intl. */
export function countryOptions(lang: string): CountryOption[] {
  let names: Intl.DisplayNames | null = null
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' })
  } catch {
    names = null
  }
  const all = getCountries().map((code) => ({ code, dialCode: `+${getCountryCallingCode(code)}`, name: names?.of(code) ?? code }))
  const preferred = PREFERRED.map((c) => all.find((o) => o.code === c)).filter((o): o is CountryOption => Boolean(o))
  const rest = all.filter((o) => !PREFERRED.includes(o.code)).sort((a, b) => a.name.localeCompare(b.name, lang))
  return [...preferred, ...rest]
}

/**
 * Normalises user input to E.164 ("+22236000001"). Input starting with "+" or
 * "00" is treated as international; otherwise the selected country applies.
 * Returns null when the number is not a valid phone number.
 */
export function toE164(input: string, country: CountryCode = DEFAULT_COUNTRY): string | null {
  const raw = (input ?? '').trim()
  if (!raw) return null
  if (/[^\d\s()+.-]/.test(raw)) return null
  const intl = raw.startsWith('00') ? `+${raw.slice(2)}` : raw
  const parsed = intl.startsWith('+') ? parsePhoneNumberFromString(intl) : parsePhoneNumberFromString(intl, country)
  if (!parsed || !parsed.isValid()) return null
  return parsed.number
}

/** Human-readable international format for display ("+222 36 00 00 01"). */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return ''
  const parsed = parsePhoneNumberFromString(e164.startsWith('+') ? e164 : `+${e164}`)
  return parsed ? parsed.formatInternational() : e164
}

/** Masks all but the last digits ("+222 •• •• 00 01") for confirmations. */
export function maskPhone(e164: string): string {
  const formatted = formatPhone(e164)
  let seen = 0
  const digitsTotal = formatted.replace(/\D/g, '').length
  return formatted.replace(/\d/g, (d) => {
    seen += 1
    return seen <= 3 || seen > digitsTotal - 4 ? d : '•'
  })
}

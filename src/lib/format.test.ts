import { formatAmount, formatDate, formatMoney, intlLocale, isoDate } from './format'

describe('formatAmount', () => {
  it('formats with currency decimals and grouping (en)', () => {
    expect(formatAmount('1234567.5', 'MRU', 'en')).toBe('1,234,567.50')
    expect(formatAmount('0', 'MRU', 'en')).toBe('0.00')
    expect(formatAmount('-42.1', 'USD', 'en')).toBe('-42.10')
  })

  it('respects zero-decimal currencies', () => {
    expect(formatAmount('1234.4', 'XOF', 'en')).toBe('1,234')
    expect(formatAmount('1234.5', 'XOF', 'en')).toBe('1,235')
  })

  it('never loses digits on large values (no float conversion)', () => {
    expect(formatAmount('12345678901234567.89', 'MRU', 'en')).toBe('12,345,678,901,234,567.89')
  })

  it('uses French separators', () => {
    const s = formatAmount('1234.5', 'EUR', 'fr')
    expect(s.replace(/[\s\u00a0\u202f]/g, ' ')).toBe('1 234,50')
  })

  it('keeps Latin digits in Arabic', () => {
    expect(formatAmount('1234.5', 'MRU', 'ar')).toMatch(/^1.234.50$/)
    expect(intlLocale('ar')).toContain('nu-latn')
  })

  it('does not print negative zero', () => {
    expect(formatAmount('-0.001', 'MRU', 'en')).toBe('0.00')
  })

  it('appends the currency code', () => {
    expect(formatMoney('10', 'MRU', 'en')).toBe('10.00 MRU')
  })
})

describe('dates', () => {
  it('formats ISO dates per locale', () => {
    expect(formatDate('2026-03-05', 'en')).toBe('05/03/2026')
    expect(formatDate('2026-03-05', 'fr')).toBe('05/03/2026')
    expect(formatDate(null, 'fr')).toBe('')
  })

  it('produces local yyyy-MM-dd', () => {
    expect(isoDate(new Date(2026, 0, 9))).toBe('2026-01-09')
  })

  it('falls back to French for unknown languages', () => {
    expect(intlLocale('xx')).toBe('fr-FR')
  })
})

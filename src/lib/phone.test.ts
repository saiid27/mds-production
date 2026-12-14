import { countryOptions, formatPhone, maskPhone, toE164 } from './phone'

describe('phone numbers', () => {
  it('defaults to Mauritania (+222)', () => {
    expect(toE164('36 00 00 01')).toBe('+22236000001')
    expect(countryOptions('fr')[0]).toMatchObject({ code: 'MR', dialCode: '+222' })
  })

  it('accepts international input in +, 00 and formatted forms', () => {
    expect(toE164('+222 36-00-00-01')).toBe('+22236000001')
    expect(toE164('0022236000001')).toBe('+22236000001')
    expect(toE164('+33 6 12 34 56 78')).toBe('+33612345678')
    expect(toE164('06 12 34 56 78', 'FR')).toBe('+33612345678')
    expect(toE164('(201) 555-0123', 'US')).toBe('+12015550123')
  })

  it('rejects invalid numbers and non-numeric input', () => {
    expect(toE164('')).toBeNull()
    expect(toE164('123')).toBeNull()
    expect(toE164('+222 12')).toBeNull()
    expect(toE164('abc36000001')).toBeNull()
    expect(toE164('36000001; drop table')).toBeNull()
  })

  it('formats and masks for display', () => {
    expect(formatPhone('+22236000001')).toBe('+222 36 00 00 01')
    expect(formatPhone('22236000001')).toBe('+222 36 00 00 01')
    expect(maskPhone('+22236000001')).toBe('+222 •• •• 00 01')
  })

  it('lists every country once with localised names', () => {
    const list = countryOptions('ar')
    expect(new Set(list.map((c) => c.code)).size).toBe(list.length)
    expect(list.length).toBeGreaterThan(200)
  })
})

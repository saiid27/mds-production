import { daysLeft, evidencePath, expiryReminder, hasAccess, planName, validateEvidenceFile } from './billing'

const file = (name: string, type: string, size = 1000) => ({ name, type, size })

describe('payment evidence validation', () => {
  it('accepts JPG, JPEG, PNG, WebP and PDF', () => {
    expect(validateEvidenceFile(file('a.jpg', 'image/jpeg'))).toBeNull()
    expect(validateEvidenceFile(file('a.JPEG', 'image/jpeg'))).toBeNull()
    expect(validateEvidenceFile(file('a.png', 'image/png'))).toBeNull()
    expect(validateEvidenceFile(file('a.webp', 'image/webp'))).toBeNull()
    expect(validateEvidenceFile(file('a.pdf', 'application/pdf'))).toBeNull()
  })

  it('rejects other types, mismatched extensions, empty and oversized files', () => {
    expect(validateEvidenceFile(file('a.gif', 'image/gif'))).toBe('invalid_evidence_file')
    expect(validateEvidenceFile(file('a.svg', 'image/svg+xml'))).toBe('invalid_evidence_file')
    expect(validateEvidenceFile(file('a.exe', 'application/pdf'))).toBe('invalid_evidence_file')
    expect(validateEvidenceFile(file('a.pdf', 'application/pdf', 0))).toBe('invalid_evidence_file')
    expect(validateEvidenceFile(file('a.pdf', 'application/pdf', 5 * 1024 * 1024 + 1))).toBe('invalid_evidence_file')
  })

  it('stores evidence under <organization>/<request>/ with a random name', () => {
    const p = evidencePath('org-1', 'req-1', { type: 'image/png' })
    expect(p).toMatch(/^org-1\/req-1\/[0-9a-f-]{36}\.png$/)
    expect(evidencePath('org-1', 'req-1', { type: 'image/png' })).not.toBe(p)
  })
})

describe('subscription helpers', () => {
  const now = new Date('2026-03-10T12:00:00Z')
  it('counts whole days left', () => {
    expect(daysLeft('2026-03-17T12:00:00Z', now)).toBe(7)
    expect(daysLeft('2026-03-10T13:00:00Z', now)).toBe(1)
    expect(daysLeft('2026-03-01T00:00:00Z', now)).toBe(0)
    expect(daysLeft(null, now)).toBe(0)
  })

  it('reminds 7, 3 and 1 day(s) before expiry', () => {
    expect(expiryReminder('2026-03-30T12:00:00Z', now)).toBeNull()
    expect(expiryReminder('2026-03-17T12:00:00Z', now)).toBe(7)
    expect(expiryReminder('2026-03-13T12:00:00Z', now)).toBe(3)
    expect(expiryReminder('2026-03-11T12:00:00Z', now)).toBe(1)
    expect(expiryReminder('2026-03-09T12:00:00Z', now)).toBeNull()
  })

  it('grants access only to active and trial states', () => {
    expect(hasAccess('active')).toBe(true)
    expect(hasAccess('trial')).toBe(true)
    for (const s of ['expired', 'none', 'suspended', 'archived'] as const) expect(hasAccess(s)).toBe(false)
  })

  it('localises plan names', () => {
    const plan = { name: 'Monthly', name_translations: { ar: 'شهري' } }
    expect(planName(plan, 'ar')).toBe('شهري')
    expect(planName(plan, 'fr')).toBe('Monthly')
  })
})

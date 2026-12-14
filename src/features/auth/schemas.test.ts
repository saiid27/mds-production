import { describe, expect, it } from 'vitest'
import { loginSchema, registerSchema, otpSchema } from './schemas'
describe('merchant phone authentication forms', () => {
  it('accepts phone and password without email', () => {
    expect(loginSchema.safeParse({ country: 'MR', phone: '36000001', password: 'StrongPass123' }).success).toBe(true)
    expect(registerSchema.safeParse({ country: 'MR', phone: '36000001', password: 'StrongPass123', confirm: 'StrongPass123', full_name: 'Merchant', business_name: 'Test shop', preferred_language: 'fr', signup_intent: 'trial', accept_terms: true }).success).toBe(true)
  })
  it('requires a valid phone rather than an email', () => {
    expect(loginSchema.safeParse({ country: 'MR', phone: 'merchant@example.test', password: 'StrongPass123' }).success).toBe(false)
  })
  it('rejects weak registration passwords and unchecked terms', () => {
    const input = { country: 'MR', phone: '36000001', password: 'weak', confirm: 'weak', full_name: 'Merchant', business_name: 'Test shop', preferred_language: 'fr', signup_intent: 'paid', accept_terms: false }
    expect(registerSchema.safeParse(input).success).toBe(false)
  })
  it.each(['12345', '1234567', 'abcdef', '12 456'])('rejects malformed SMS code %s', code => {
    expect(otpSchema.safeParse({ code }).success).toBe(false)
  })
})

import { z } from 'zod'
import type { CountryCode } from 'libphonenumber-js'
import { toE164 } from '@/lib/phone'

/** Validation messages are i18n keys, translated at render time. */
export const passwordSchema = z
  .string()
  .min(10, 'auth:validation.password_min')
  .regex(/[a-z]/, 'auth:validation.password_lower')
  .regex(/[A-Z]/, 'auth:validation.password_upper')
  .regex(/[0-9]/, 'auth:validation.password_digit')

export const emailSchema = z.string().trim().min(1, 'common:validation.required').email('common:validation.email')

const countrySchema = z.custom<CountryCode>((v) => typeof v === 'string' && /^[A-Z]{2}$/.test(v))

/** Phone fields: a country (default MR) and a national or international number. */
const phoneFields = {
  country: countrySchema,
  phone: z.string().trim().min(1, 'common:validation.required'),
}
function phoneValid(v: { country: CountryCode; phone: string }, ctx: z.RefinementCtx) {
  if (v.phone && !toE164(v.phone, v.country)) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'common:validation.phone' })
}

export const loginSchema = z
  .object({ ...phoneFields, password: z.string().min(1, 'common:validation.required') })
  .superRefine(phoneValid)

export const emailLoginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'common:validation.required') })

export const registerSchema = z
  .object({
    full_name: z.string().trim().min(2, 'common:validation.required').max(200),
    business_name: z.string().trim().min(2, 'common:validation.required').max(200),
    ...phoneFields,
    password: passwordSchema,
    confirm: z.string(),
    preferred_language: z.enum(['ar', 'fr', 'en']),
    signup_intent: z.enum(['trial', 'paid']),
    accept_terms: z.literal(true, { error: 'auth:validation.accept_terms' }),
  })
  .superRefine(phoneValid)
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'auth:validation.password_match' })

export const phoneOnlySchema = z.object(phoneFields).superRefine(phoneValid)

export const otpSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'auth:validation.otp_format') })

export const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'auth:validation.password_match' })

export type LoginValues = z.infer<typeof loginSchema>
export type EmailLoginValues = z.infer<typeof emailLoginSchema>
export type RegisterValues = z.infer<typeof registerSchema>
export type PhoneOnlyValues = z.infer<typeof phoneOnlySchema>
export type OtpValues = z.infer<typeof otpSchema>
export type ResetValues = z.infer<typeof resetSchema>

import { z } from 'zod'

/** Validation messages are i18n keys, translated at render time. */
export const passwordSchema = z
  .string()
  .min(10, 'auth:validation.password_min')
  .regex(/[a-z]/, 'auth:validation.password_lower')
  .regex(/[A-Z]/, 'auth:validation.password_upper')
  .regex(/[0-9]/, 'auth:validation.password_digit')

export const emailSchema = z.string().trim().min(1, 'common:validation.required').email('common:validation.email')

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'common:validation.required'),
})

export const registerSchema = z
  .object({
    full_name: z.string().trim().min(2, 'common:validation.required').max(200),
    email: emailSchema,
    phone: z
      .string()
      .trim()
      .regex(/^(\+?[0-9 ()-]{6,20})?$/, 'common:validation.phone')
      .optional(),
    password: passwordSchema,
    confirm: z.string(),
    preferred_language: z.enum(['ar', 'fr', 'en']),
    accept_terms: z.literal(true, { error: 'auth:validation.accept_terms' }),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'auth:validation.password_match' })

export const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'auth:validation.password_match' })

export type LoginValues = z.infer<typeof loginSchema>
export type RegisterValues = z.infer<typeof registerSchema>
export type ResetValues = z.infer<typeof resetSchema>

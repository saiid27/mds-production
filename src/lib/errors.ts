import type { TFunction } from 'i18next'

/**
 * Server functions raise stable error codes (see private.raise_app_error).
 * They are mapped to translated messages here; unknown errors fall back to a
 * generic message so internal details are never shown to users.
 */
interface PgLikeError {
  message?: string
  code?: string
  details?: string
  hint?: string
}

const PG_CODES: Record<string, string> = {
  '42501': 'permission_denied',
  '23505': 'duplicate_value',
  '23503': 'invalid_reference',
  '23514': 'constraint_violation',
  PGRST301: 'session_expired',
}

export function errorCode(error: unknown): string {
  if (!error) return 'unknown'
  if (error instanceof Error && error.message === 'backend_not_configured') return 'backend_not_configured'
  const e = error as PgLikeError
  if (e.code === 'P0001' && e.message) return e.message
  if (e.code && PG_CODES[e.code]) return PG_CODES[e.code]!
  if (typeof e.message === 'string' && /^[a-z_]+$/.test(e.message)) return e.message
  if (typeof e.message === 'string' && /fetch|network/i.test(e.message)) return 'network_error'
  return 'unknown'
}

export function errorMessage(error: unknown, t: TFunction): string {
  const code = errorCode(error)
  const detail = (error as PgLikeError | null)?.details
  const text = t(`errors:${code}`, { defaultValue: '', detail })
  if (text) return text
  // Supabase Auth errors carry human-readable messages already.
  const msg = (error as PgLikeError | null)?.message
  if (msg && (error as { name?: string })?.name === 'AuthApiError') return msg
  return t('errors:unknown')
}

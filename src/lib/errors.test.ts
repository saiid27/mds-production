import type { TFunction } from 'i18next'
import { errorCode, errorMessage } from './errors'

describe('error mapping', () => {
  it('maps application error codes raised by the database', () => {
    expect(errorCode({ code: 'P0001', message: 'journal_unbalanced' })).toBe('journal_unbalanced')
  })

  it('maps PostgreSQL and PostgREST codes', () => {
    expect(errorCode({ code: '42501', message: 'permission denied for table journal_entries' })).toBe('permission_denied')
    expect(errorCode({ code: '23505', message: 'duplicate key value violates unique constraint "x"' })).toBe('duplicate_value')
    expect(errorCode({ code: 'PGRST301', message: 'JWT expired' })).toBe('session_expired')
  })

  it('never leaks raw database messages', () => {
    expect(errorCode({ code: 'XX000', message: 'relation "secret_table" does not exist' })).toBe('unknown')
    expect(errorCode(new TypeError('Failed to fetch'))).toBe('network_error')
    expect(errorCode(null)).toBe('unknown')
  })

  it('translates with detail interpolation', () => {
    const t = ((key: string, opts?: { detail?: string }) => (key === 'errors:fiscal_period_closed' ? `closed ${opts?.detail}` : '')) as unknown as TFunction
    expect(errorMessage({ code: 'P0001', message: 'fiscal_period_closed', details: '2026-01' }, t)).toBe('closed 2026-01')
  })
})

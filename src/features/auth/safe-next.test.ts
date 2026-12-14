import { safeNext } from './safe-next'

describe('safeNext (open-redirect protection)', () => {
  it.each(['/app', '/app/accounting/journals?x=1', '/invite/abc'])('accepts %s', (p) => {
    expect(safeNext(p)).toBe(p)
  })

  it.each([null, undefined, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/app\nx', 'app'])(
    'rejects %j',
    (p) => {
      expect(safeNext(p)).toBe('/app')
    },
  )
})

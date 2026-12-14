import { accountDepths, accountLabel, accountName } from './accounts'

describe('account helpers', () => {
  const acc = { code: '5111', name: 'Caisse', name_translations: { ar: 'الصندوق', en: 'Cash on hand' } }

  it('uses translations when present', () => {
    expect(accountName(acc, 'ar')).toBe('الصندوق')
    expect(accountName(acc, 'fr')).toBe('Caisse')
    expect(accountName({ name: 'Custom', name_translations: null }, 'en')).toBe('Custom')
    expect(accountName(null, 'en')).toBe('')
  })

  it('builds labels with codes', () => {
    expect(accountLabel(acc, 'en')).toBe('5111 · Cash on hand')
    expect(accountLabel({ ...acc, code: null }, 'en')).toBe('Cash on hand')
  })

  it('computes hierarchy depths and survives cycles', () => {
    const depths = accountDepths([
      { id: 'a', parent_id: null },
      { id: 'b', parent_id: 'a' },
      { id: 'c', parent_id: 'b' },
      { id: 'orphan', parent_id: 'missing' },
    ])
    expect(Object.fromEntries(depths)).toEqual({ a: 0, b: 1, c: 2, orphan: 1, missing: 0 })
    const cyclic = accountDepths([{ id: 'x', parent_id: 'y' }, { id: 'y', parent_id: 'x' }])
    expect(cyclic.get('x')).toBeLessThanOrEqual(21)
  })
})

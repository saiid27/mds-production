import { presetRange, previousRange } from './periods'

const now = new Date(2026, 4, 14) // Thursday 14 May 2026

describe('period presets', () => {
  it('computes calendar ranges', () => {
    expect(presetRange('today', now)).toEqual({ from: '2026-05-14', to: '2026-05-14' })
    expect(presetRange('week', now)).toEqual({ from: '2026-05-11', to: '2026-05-17' })
    expect(presetRange('month', now)).toEqual({ from: '2026-05-01', to: '2026-05-31' })
    expect(presetRange('quarter', now)).toEqual({ from: '2026-04-01', to: '2026-06-30' })
    expect(presetRange('year', now)).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })

  it('computes the preceding period of equal length', () => {
    expect(previousRange({ from: '2026-05-01', to: '2026-05-31' })).toEqual({ from: '2026-03-31', to: '2026-04-30' })
    expect(previousRange({ from: '2026-01-01', to: '2026-12-31' })).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(previousRange({ from: '2026-03-01', to: '2026-03-01' })).toEqual({ from: '2026-02-28', to: '2026-02-28' })
  })
})

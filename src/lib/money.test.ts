import Decimal from 'decimal.js'
import { currencyDecimals, hasValidPrecision, journalTotals, mroToMru, mruToMro, parseAmount, roundTo, sum, toBase, toDecimal, toWire } from './money'

describe('parseAmount', () => {
  it.each([
    ['1234.5', '1234.5'],
    ['1 234,50', '1234.5'],
    ['1\u00a0234,50', '1234.5'],
    ['1\u202f234,50', '1234.5'],
    ['1,234.50', '1234.5'],
    ['1.234,50', '1234.5'],
    ['1,234', '1234'],
    ['1,234,567', '1234567'],
    ['1.234.567', '1234567'],
    ['12,5', '12.5'],
    ['0,123', '0.123'],
    ['0,0263', '0.0263'],
    ['-45,10', '-45.1'],
    ['١٢٣٤٫٥', '1234.5'],
    ['۱۲۳', '123'],
    ['  42  ', '42'],
  ])('parses %j as %s', (input, expected) => {
    expect(parseAmount(input)?.toFixed()).toBe(expected)
  })

  it.each(['', '-', 'abc', '1e5', '12..5', '1.23.4', '12,34.5', '1,2,3', '1-2', '--1', 'NaN', 'Infinity'])('rejects %j', (input) => {
    expect(parseAmount(input)).toBeNull()
  })

  it('handles null, numbers and Decimals', () => {
    expect(parseAmount(null)).toBeNull()
    expect(parseAmount(undefined)).toBeNull()
    expect(parseAmount(Number.NaN)).toBeNull()
    expect(parseAmount(2.5)?.toFixed()).toBe('2.5')
    const d = new Decimal('7.25')
    expect(parseAmount(d)).toBe(d)
  })
})

describe('decimal arithmetic', () => {
  it('sums without floating-point error', () => {
    expect(sum(['0.1', '0.2']).toFixed()).toBe('0.3')
    expect(sum(Array.from({ length: 10 }, () => '0.1')).toFixed()).toBe('1')
    expect(sum([null, undefined, '', 'x', '5']).toFixed()).toBe('5')
  })

  it('keeps precision on very large amounts', () => {
    expect(sum(['99999999999999999.99', '0.01']).toFixed()).toBe('100000000000000000')
  })

  it('rounds half up like the server', () => {
    expect(roundTo('2.345', 2).toFixed()).toBe('2.35')
    expect(roundTo('-2.345', 2).toFixed()).toBe('-2.35')
    expect(roundTo('2.5', 0).toFixed()).toBe('3')
  })

  it('toDecimal defaults invalid input to zero', () => {
    expect(toDecimal('oops').isZero()).toBe(true)
  })

  it('serialises exact strings for RPC payloads', () => {
    expect(toWire('1 234,50')).toBe('1234.5')
    expect(toWire('0.1')).toBe('0.1')
  })
})

describe('currencies', () => {
  it('knows currency decimals', () => {
    expect(currencyDecimals('MRU')).toBe(2)
    expect(currencyDecimals('XOF')).toBe(0)
    expect(currencyDecimals('ZZZ')).toBe(2)
  })

  it('validates precision per currency', () => {
    expect(hasValidPrecision('10.25', 'MRU')).toBe(true)
    expect(hasValidPrecision('10.255', 'MRU')).toBe(false)
    expect(hasValidPrecision('10', 'XOF')).toBe(true)
    expect(hasValidPrecision('10.5', 'XOF')).toBe(false)
    expect(hasValidPrecision('abc', 'MRU')).toBe(false)
  })

  it('converts MRU and MRO at the fixed 1:10 ratio', () => {
    expect(mruToMro('12.34').toFixed()).toBe('123.4')
    expect(mroToMru('1234').toFixed()).toBe('123.4')
    expect(mroToMru('1').toFixed()).toBe('0.1')
    expect(mroToMru('0.05').toFixed(2)).toBe('0.01')
  })

  it('converts to base currency with base precision', () => {
    expect(toBase('100', '39.8765', 'MRU').toFixed()).toBe('3987.65')
    expect(toBase('3.333', '1', 'MRU').toFixed()).toBe('3.33')
    expect(toBase('10', '655.957', 'XOF').toFixed()).toBe('6560')
  })
})

describe('journalTotals', () => {
  it('detects balanced entries', () => {
    const t = journalTotals([{ debit: '100.10' }, { credit: '60' }, { credit: '40.10' }])
    expect(t.debit.toFixed()).toBe('100.1')
    expect(t.credit.toFixed()).toBe('100.1')
    expect(t.balanced).toBe(true)
  })

  it('reports the difference of unbalanced entries', () => {
    const t = journalTotals([{ debit: '100' }, { credit: '99.99' }])
    expect(t.balanced).toBe(false)
    expect(t.difference.toFixed()).toBe('0.01')
  })

  it('does not consider an empty entry balanced', () => {
    expect(journalTotals([{}, {}]).balanced).toBe(false)
  })
})

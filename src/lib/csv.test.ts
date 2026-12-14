import { csvCell, toCsv } from './csv'

describe('csv export', () => {
  it('neutralises formula injection', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`)
    expect(csvCell('+cmd')).toBe("'+cmd")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('-1+2')).toBe("'-1+2")
    expect(csvCell('\tx')).toBe("'\tx")
  })

  it('keeps signed numbers numeric', () => {
    expect(csvCell('-125.50')).toBe('-125.50')
    expect(csvCell(42)).toBe('42')
  })

  it('quotes separators, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('a;b')).toBe('"a;b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"')
    expect(csvCell(null)).toBe('')
  })

  it('prepends a BOM and uses CRLF', () => {
    const out = toCsv([['الحساب', 'Montant'], ['Caisse', '10.00']])
    expect(out.charCodeAt(0)).toBe(0xfeff)
    expect(out.slice(1)).toBe('الحساب,Montant\r\nCaisse,10.00')
  })
})

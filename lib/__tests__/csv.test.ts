import { echapperCelluleCsv, genererCSV, SEPARATEUR_CSV } from '../csv'

describe('moteur CSV unique', () => {
  test('séparateur par défaut point-virgule (Excel FR)', () => {
    expect(SEPARATEUR_CSV).toBe(';')
    expect(genererCSV(['A', 'B'], [['1', '2']])).toBe('A;B\n1;2')
  })

  test('échappe le séparateur, les guillemets et les retours ligne', () => {
    expect(echapperCelluleCsv('a;b')).toBe('"a;b"')
    expect(echapperCelluleCsv('dit "bonjour"')).toBe('"dit ""bonjour"""')
    expect(echapperCelluleCsv('ligne1\nligne2')).toBe('"ligne1\nligne2"')
  })

  test('sérialise objets, dates et valeurs vides', () => {
    expect(echapperCelluleCsv(null)).toBe('')
    expect(echapperCelluleCsv(undefined)).toBe('')
    expect(echapperCelluleCsv({ a: 1 })).toBe('"{""a"":1}"')
    expect(echapperCelluleCsv(new Date('2026-12-23T10:00:00Z'))).toContain('2026')
  })

  test('neutralise les formules tableur dangereuses', () => {
    expect(echapperCelluleCsv('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)")
    expect(echapperCelluleCsv('+1+2')).toBe("'+1+2")
    expect(echapperCelluleCsv('@cmd')).toBe("'@cmd")
  })

  test('supporte un autre séparateur et le BOM optionnel', () => {
    expect(genererCSV(['A', 'B'], [['x,y', 'z']], { separateur: ',' })).toBe('A,B\n"x,y",z')
    expect(genererCSV(['A'], [['1']], { bom: true }).charCodeAt(0)).toBe(0xFEFF)
  })
})

import {
  garantirReferenceEcartUnique,
  computeNextEcartCounter,
  generateEcartReference,
} from '../surveillanceUtils'

describe('garantirReferenceEcartUnique', () => {
  test('conserve la référence si elle est libre', () => {
    expect(garantirReferenceEcartUnique('2026-GOGG-PERIO-SDT-01', ['2026-GOGG-PERIO-SDT-02']))
      .toBe('2026-GOGG-PERIO-SDT-01')
  })

  test('décale au-delà du plus grand numéro du même préfixe', () => {
    const prises = [
      '2026-GOGG-PERIO-SDT-01',
      '2026-GOGG-PERIO-SDT-02',
      '2026-GOGG-PERIO-SDT-03',
      '2026-GOTT-PERIO-SDT-07',
    ]
    expect(garantirReferenceEcartUnique('2026-GOGG-PERIO-SDT-01', prises))
      .toBe('2026-GOGG-PERIO-SDT-04')
  })

  test('respecte la largeur de zéro-padding', () => {
    expect(garantirReferenceEcartUnique('2026-GOGG-SGS-SGS-009', ['2026-GOGG-SGS-SGS-009', '2026-GOGG-SGS-SGS-012']))
      .toBe('2026-GOGG-SGS-SGS-013')
  })

  test('suffixe non numérique : ajoute un incrément', () => {
    expect(garantirReferenceEcartUnique('REF-SPECIALE', ['REF-SPECIALE'])).toBe('REF-SPECIALE-2')
    expect(garantirReferenceEcartUnique('REF-SPECIALE', ['REF-SPECIALE', 'REF-SPECIALE-2'])).toBe('REF-SPECIALE-3')
  })
})

describe('computeNextEcartCounter', () => {
  test('le compteur inclut les écarts officiels de toutes les surveillances', () => {
    const n = computeNextEcartCounter(
      [{ reference: '2026-GOGG-PERIO-SDT-01' }],
      [{ reference: '2026-GOGG-PERIO-SDT-01' }, { reference: '2026-GOGG-PERIO-SDT-02' }],
      2026, 'GOGG', 'PERIO', 'SDT',
    )
    expect(generateEcartReference('GOGG', 2026, 'PERIO', 'SDT', n)).toBe('2026-GOGG-PERIO-SDT-03')
  })
})

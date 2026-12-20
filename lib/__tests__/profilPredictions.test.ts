import {
  canonicaliserHistoriqueQuotidien,
  upsertPointHistoriqueQuotidien,
  computeProfilPredictions,
  computeHawkesContagion,
} from '../risque'

const h = (date: string, score: number) => ({ date, score })

describe('canonicaliserHistoriqueQuotidien', () => {
  test('garde au plus un point par jour UTC (le dernier) et trie chronologiquement', () => {
    const brut = [
      h('2026-12-01T10:00:00.000Z', 70),
      h('2026-12-01T18:00:00.000Z', 68),
      h('2026-11-30T23:00:00.000Z', 75),
      h('2026-12-01T09:00:00.000Z', 72),
    ]
    const canon = canonicaliserHistoriqueQuotidien(brut)
    expect(canon.map(p => `${p.date.slice(0, 10)}:${p.score}`)).toEqual([
      '2026-11-30:75',
      '2026-12-01:68',
    ])
  })

  test('ignore les dates invalides et conserve les champs additionnels', () => {
    const canon = canonicaliserHistoriqueQuotidien([
      { date: 'invalid', score: 10, c1: 1 },
      { date: '2026-12-01T10:00:00.000Z', score: 60, c1: 42 },
    ] as Array<{ date: string; score: number; c1?: number }>)
    expect(canon).toHaveLength(1)
    expect(canon[0].c1).toBe(42)
  })
})

describe('upsertPointHistoriqueQuotidien', () => {
  test('remplace le point du jour courant au lieu de créer un doublon', () => {
    const base = [
      h('2026-12-01T10:00:00.000Z', 70),
      h('2026-12-02T08:00:00.000Z', 65),
    ]
    const result = upsertPointHistoriqueQuotidien(base, h('2026-12-02T17:00:00.000Z', 60))
    expect(result).toHaveLength(2)
    expect(result[1]).toMatchObject({ score: 60, date: '2026-12-02T17:00:00.000Z' })
  })

  test('ajoute un nouveau jour en fin de série', () => {
    const result = upsertPointHistoriqueQuotidien(
      [h('2026-12-01T10:00:00.000Z', 70)],
      h('2026-12-02T10:00:00.000Z', 62),
    )
    expect(result.map(p => p.score)).toEqual([70, 62])
  })
})

describe('computeProfilPredictions', () => {
  const historique = [
    h('2026-11-25T10:00:00.000Z', 80),
    h('2026-11-30T10:00:00.000Z', 75),
    h('2026-12-05T10:00:00.000Z', 70),
    h('2026-12-10T10:00:00.000Z', 64),
    h('2026-12-15T10:00:00.000Z', 60),
    // recalculs intra-journaliers parasites le même jour
    h('2026-12-15T12:00:00.000Z', 40),
    h('2026-12-15T18:00:00.000Z', 58),
  ]

  test('les intervalles 95 % contiennent toujours le point prédit', () => {
    const p = computeProfilPredictions(historique, 58)
    expect(p.prediction_3m).toBeGreaterThanOrEqual(0)
    expect(p.prediction_3m).toBeLessThanOrEqual(100)
    expect(p.prediction_interval_3m.lower).toBeLessThanOrEqual(p.prediction_3m)
    expect(p.prediction_interval_3m.upper).toBeGreaterThanOrEqual(p.prediction_3m)
    expect(p.prediction_interval_6m.lower).toBeLessThanOrEqual(p.prediction_6m)
    expect(p.prediction_interval_6m.upper).toBeGreaterThanOrEqual(p.prediction_6m)
  })

  test('la prédiction 12m prolonge le rythme 3m→6m sans saut', () => {
    const p = computeProfilPredictions(historique, 58)
    expect(p.prediction_12m).toBe(Math.max(0, Math.min(100, p.prediction_6m + (p.prediction_6m - p.prediction_3m))))
  })

  test('les recalculs intra-journaliers ne changent pas la prédiction', () => {
    const sansBruit = historique.filter(x => x.date !== '2026-12-15T12:00:00.000Z')
    const base = computeProfilPredictions(sansBruit, 58)
    const avecBruit = computeProfilPredictions(historique, 58)
    // Seul le dernier point du jour compte (58) : série canonique identique.
    expect(avecBruit).toEqual(base)
  })

  test('série vide ou un seul point : prédiction stable = score courant', () => {
    const p = computeProfilPredictions([], 72)
    expect(p.prediction_3m).toBe(72)
    expect(p.prediction_6m).toBe(72)
    expect(p.prediction_12m).toBe(72)
    expect(p.ensemble_confidence).toBe(20)
  })
})

describe('computeHawkesContagion — horizon avec décroissance', () => {
  test('un seul écart critique récent ne sature pas la probabilité à 100 %', () => {
    const h = computeHawkesContagion([{ createdAt: new Date().toISOString(), niveau: 'critique' }])
    expect(h.currentIntensity).toBeGreaterThan(0.4)
    // Intégration du noyau sur 30 jours : ~0.9 (fond) + ~0.72 (critique) = ~1.6
    expect(h.expectedNewEcarts).toBeGreaterThan(1.2)
    expect(h.expectedNewEcarts).toBeLessThan(2.2)
    expect(h.riskNext30Days).toBeGreaterThan(60)
    expect(h.riskNext30Days).toBeLessThan(90)
  })

  test('un écart ancien (> 90 jours) n’alimente plus la contagion', () => {
    const vieux = new Date(Date.now() - 120 * 86400000).toISOString()
    const h = computeHawkesContagion([{ createdAt: vieux, niveau: 'critique' }])
    expect(h.contributions.triggered).toBe(0)
    expect(h.expectedNewEcarts).toBeCloseTo(0.9, 1)
  })
})

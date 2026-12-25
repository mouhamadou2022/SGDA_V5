// lib/__tests__/maturiteContinue.test.ts
// Maturité SGS continue : fusion partielle, historique, lissage pondéré.

import {
  SGS_COMPOSANTES_STRUCTURE,
  buildEvaluationSGS,
  type PAOELevel,
  type SGSQuestion,
} from '@/types/checklist'
import {
  attacherMaturiteDeclaree,
  construireMaturiteContinue,
  lisserMaturiteSgs,
  type SnapshotMaturiteSgs,
} from '../sgs/maturiteContinue'

function questionsPour(tous: PAOELevel, cibles?: Record<string, PAOELevel>): Record<string, SGSQuestion[]> {
  const out: Record<string, SGSQuestion[]> = {}
  for (const comp of SGS_COMPOSANTES_STRUCTURE) {
    for (const elem of comp.elements) {
      if (cibles && !(elem.id in cibles)) continue
      const niveau = cibles?.[elem.id] ?? tous
      out[elem.id] = [{
        id: `${elem.id}.q1`,
        ref: `REF-${elem.id}`,
        texte: `Question ${elem.id}`,
        niveau,
      }]
    }
  }
  return out
}

function evalFull(niveau: PAOELevel, surveillanceId = 's1') {
  return buildEvaluationSGS('aero-1', surveillanceId, 'u1', 'Inspecteur Test', questionsPour(niveau))
}

describe('maturité SGS continue', () => {
  test('première évaluation complète : score exact, historique créé, couverture 1', () => {
    const r = construireMaturiteContinue(null, evalFull('operationnel'), {
      date: '2026-01-10T00:00:00.000Z',
      evaluePar: 'Inspecteur Test',
      surveillanceId: 's1',
      source: 'SGS_PAOE',
    })
    expect(r.scoreGlobal).toBe(75)
    expect(r.historique).toHaveLength(1)
    expect(r.historique?.[0].couverture).toBe(1)
    expect(r.historique?.[0].elementsEvalues).toHaveLength(14)
    expect(r.couvertureDerniereEvaluation).toBe(1)
    expect(r.composantes[1]?.elements).toHaveLength(5)
  })

  test('évaluation partielle : les éléments non testés sont conservés, pas écrasés', () => {
    const premier = construireMaturiteContinue(null, evalFull('operationnel', 's1'), {
      date: '2026-01-10T00:00:00.000Z',
      evaluePar: 'Inspecteur A',
      surveillanceId: 's1',
      source: 'SGS_PAOE',
    })
    const partielle = buildEvaluationSGS(
      'aero-1', 's2', 'u1', 'Inspecteur B',
      questionsPour('operationnel', { '2.1': 'present' }),
    )
    const r = construireMaturiteContinue(premier, partielle, {
      date: '2026-03-01T00:00:00.000Z',
      evaluePar: 'Inspecteur B',
      surveillanceId: 's2',
      source: 'SGS_CONTINUE',
    })
    expect(r.historique).toHaveLength(2)
    expect(r.historique?.[1].elementsEvalues).toEqual(['2.1'])
    expect(r.historique?.[1].couverture).toBeCloseTo(1 / 14, 2)
    // 1.1 n'a pas été testé : sa valeur précédente (opérationnel) est gardée.
    const elem11 = r.composantes[1]?.elements?.find(e => e.elementId === '1.1')
    expect(elem11?.niveau).toBe('operationnel')
    expect(r.couvertureDerniereEvaluation).toBeCloseTo(1 / 14, 2)
    // La baisse de 2.1 fait baisser la maturité, sans l'effondrer à 25.
    expect(r.scoreGlobal).toBeLessThan(75)
    expect(r.scoreGlobal).toBeGreaterThan(55)
  })

  test('lissage : une évaluation complète en baisse ne fait pas chuter brutalement le score', () => {
    const premier = construireMaturiteContinue(null, evalFull('operationnel', 's1'), {
      date: '2026-01-10T00:00:00.000Z',
      evaluePar: 'Inspecteur A',
      surveillanceId: 's1',
      source: 'SGS_PAOE',
    })
    const second = construireMaturiteContinue(premier, evalFull('present', 's2'), {
      date: '2026-04-10T00:00:00.000Z',
      evaluePar: 'Inspecteur B',
      surveillanceId: 's2',
      source: 'SGS_PAOE',
    })
    expect(second.historique).toHaveLength(2)
    expect(second.historique?.[1].scoreEvaluation).toBe(25)
    expect(second.scoreGlobal).toBeGreaterThan(25)
    expect(second.scoreGlobal).toBeLessThan(75)
    // Poids récent 1 vs précédent 0.65 : (25 + 75*0.65) / 1.65 ≈ 45.
    expect(second.scoreGlobal).toBe(45)
  })

  test('auto-évaluation exploitant : poids réduit dans le lissage', () => {
    const base: SnapshotMaturiteSgs[] = [
      { date: '2026-01-01', source: 'SGS_PAOE', scoreGlobal: 80, couverture: 1 },
      { date: '2026-02-01', source: 'SGS_PAOE', scoreGlobal: 60, couverture: 1 },
    ]
    const officiel = lisserMaturiteSgs(base)
    const avecAuto = lisserMaturiteSgs([
      ...base,
      { date: '2026-03-01', source: 'auto_evaluation', scoreGlobal: 10, couverture: 1 },
    ])
    expect(avecAuto).toBeGreaterThan(10)
    expect(avecAuto).toBeLessThan(officiel)
    // L'auto-évaluation ne peut pas tirer le score sous le dernier score officiel.
    expect(avecAuto).toBeGreaterThan(40)
  })

  test('idempotence : même surveillance et même date remplacent le dernier snapshot', () => {
    const premier = construireMaturiteContinue(null, evalFull('operationnel', 's1'), {
      date: '2026-01-10T00:00:00.000Z',
      surveillanceId: 's1',
    })
    const rejoue = construireMaturiteContinue(premier, evalFull('operationnel', 's1'), {
      date: '2026-01-10T00:00:00.000Z',
      surveillanceId: 's1',
    })
    expect(rejoue.historique).toHaveLength(1)
  })

  test('seed rétrocompatible : une maturité détaillée sans historique sert de point de départ', () => {
    const ancienne = {
      composantes: {},
      scoreGlobal: 80,
      evalueLe: '2025-06-01T00:00:00.000Z',
      evaluePar: 'Ancien',
    }
    const r = construireMaturiteContinue(ancienne as never, evalFull('present', 's2'), {
      date: '2026-01-10T00:00:00.000Z',
      surveillanceId: 's2',
      source: 'SGS_PAOE',
    })
    expect(r.historique?.length).toBe(2)
    expect(r.scoreGlobal).toBeGreaterThan(25)
    expect(r.scoreGlobal).toBeLessThan(80)
  })

  test('maturité déclarée exploitant : attachée sans modifier la maturité officielle', () => {
    const officielle = construireMaturiteContinue(null, evalFull('operationnel', 's1'), {
      date: '2026-01-10T00:00:00.000Z',
      surveillanceId: 's1',
      source: 'SGS_PAOE',
    })
    const avecDeclaree = attacherMaturiteDeclaree(officielle, {
      scoreGlobal: 92,
      date: '2026-02-01T00:00:00.000Z',
      campagneId: 'camp-1',
      titre: 'Auto-évaluation',
      source: 'auto_evaluation',
    })
    expect(avecDeclaree.scoreGlobal).toBe(officielle.scoreGlobal)
    expect(avecDeclaree.declaree?.scoreGlobal).toBe(92)
    expect(avecDeclaree.historique).toEqual(officielle.historique)
  })
})

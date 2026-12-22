// lib/__tests__/scoreChecklist.test.ts
// Le score de checklist (C3) doit évoluer avec les résultats signés, sans
// jamais produire NaN quand la vue d'un délégué ne contient aucun item évalué,
// ni régresser à cause d'une vue partielle.

import { calculerScoreChecklist } from '../workflow/scoreChecklist'

const item = (resultat: string, extra: Record<string, unknown> = {}) => ({
  resultat,
  modified_by: 'u1',
  ...extra,
})

const fiches = [{ id: 'f1', user_id: 'u1', type: 'inspecteur_titulaire' }]
const comptes = [{ id: 'u1', role: 'inspector', type_inspecteur: 'inspecteur_titulaire' }]

describe('calculerScoreChecklist', () => {
  test('checklist vide → repli neutre 70', () => {
    expect(calculerScoreChecklist([], fiches, comptes).score).toBe(70)
  })

  test('aucun item évalué (vue partielle / délégué) → pas de NaN', () => {
    const r = calculerScoreChecklist(
      [{ nom: 'PHY', items: [item('NV'), item('NV')] }],
      fiches,
      comptes,
    )
    expect(Number.isFinite(r.score)).toBe(true)
    expect(r.total).toBe(2)
    expect(r.termines).toBe(0)
    expect(r.score).toBe(70)
  })

  test('conformité SA/(SA+NS) + complétude sur la hiérarchie complète', () => {
    // 50 SA + 2 NS + 73 NV = 52/125 terminés (42 %), conformité 96 % → 80
    const items = [
      ...Array.from({ length: 50 }, () => item('SA')),
      item('NS'),
      item('NS'),
      ...Array.from({ length: 73 }, () => item('NV')),
    ]
    const r = calculerScoreChecklist([{ nom: 'OPS', items }], fiches, comptes)
    expect(r.termines).toBe(52)
    expect(r.progression).toBe(42)
    expect(r.conformite).toBe(96)
    expect(r.score).toBe(Math.round(96 * 0.7 + 42 * 0.3))
  })

  test('la signature finale (tous les domaines) fait évoluer C3', () => {
    const items = [
      ...Array.from({ length: 75 }, () => item('SA')),
      ...Array.from({ length: 3 }, () => item('NS')),
      ...Array.from({ length: 47 }, () => item('NV')),
    ]
    const r = calculerScoreChecklist(
      [
        { nom: 'OPS', items: items.slice(0, 50) },
        { nom: 'SLI', items: items.slice(50, 76) },
        { nom: 'PHY', items: items.slice(76) },
      ],
      fiches,
      comptes,
    )
    expect(r.conformite).toBe(96)
    expect(r.progression).toBe(62)
    expect(r.score).toBe(86)
  })

  test('NV motivé compte comme terminé sans fausser la conformité', () => {
    const r = calculerScoreChecklist(
      [{ nom: 'OPS', items: [item('SA'), item('NV', { observation: 'Non accessible' })] }],
      fiches,
      comptes,
    )
    expect(r.termines).toBe(2)
    expect(r.conformite).toBe(100)
    expect(r.score).toBe(100)
  })
})

// lib/__tests__/conformiteContinue.test.ts
// Conformité continue par domaine + C3 glissant.

import { calculerScoreChecklist } from '../workflow/scoreChecklist'
import {
  calculerConformiteDomaines,
  calculerConformiteGlissante,
  type ConformiteDomaine,
} from '../workflow/conformiteContinue'
import { computeProfilScore } from '../risque/profilScoreEngine'

const item = (resultat: string, extra: Record<string, unknown> = {}) => ({
  resultat,
  modified_by: 'u1',
  ...extra,
})
const fiches = [{ id: 'f1', user_id: 'u1', type: 'inspecteur_titulaire' }]
const comptes = [{ id: 'u1', role: 'inspector', type_inspecteur: 'inspecteur_titulaire' }]

const domaine = (over: Partial<ConformiteDomaine> & { code: string }): ConformiteDomaine => ({
  total: 10, termines: 10, sa: 8, ns: 2, nv: 0, na: 0,
  progression: 100, taux: 80, score: 86, ...over,
})

describe('calculerConformiteDomaines', () => {
  test('détail par domaine cohérent avec le score global de la checklist', () => {
    const itemsOPS = [
      ...Array.from({ length: 8 }, () => item('SA')),
      item('NS'),
      item('NS'),
      item('NV', { observation: 'Non accessible' }),
    ]
    const itemsPHY = [item('SA'), item('SA'), item('NA')]
    const hierarchie = [
      { nom: 'OPS', items: itemsOPS },
      { code: 'PHY', items: itemsPHY },
    ]
    const parDomaine = calculerConformiteDomaines(hierarchie, fiches, comptes)
    const global = calculerScoreChecklist(hierarchie, fiches, comptes)
    expect(parDomaine.domaines.OPS.total).toBe(11)
    expect(parDomaine.domaines.OPS.sa).toBe(8)
    expect(parDomaine.domaines.OPS.ns).toBe(2)
    expect(parDomaine.domaines.OPS.taux).toBe(80)
    expect(parDomaine.domaines.PHY.total).toBe(3)
    expect(parDomaine.domaines.PHY.na).toBe(1)
    expect(parDomaine.domaines.PHY.taux).toBe(100)
    // Le global reconstruit depuis les compteurs par domaine = score checklist.
    expect(parDomaine.global.total).toBe(global.total)
    expect(parDomaine.global.sa).toBe(global.sa)
    expect(parDomaine.global.ns).toBe(global.ns)
    expect(parDomaine.global.score).toBe(global.score)
  })

  test('vue partielle non signataire : un item observateur reste NV', () => {
    const hierarchie = [{
      nom: 'OPS',
      items: [item('SA', { modified_by: 'obs' }), item('SA')],
    }]
    const r = calculerConformiteDomaines(hierarchie, fiches, [
      ...comptes,
      { id: 'obs', role: 'inspector', type_inspecteur: 'observateur' },
    ])
    expect(r.domaines.OPS.nv).toBe(1)
    expect(r.domaines.OPS.sa).toBe(1)
  })
})

describe('calculerConformiteGlissante', () => {
  test('C3 glissant : récente poids 2, détail par domaine lissé et tendance', () => {
    const r = calculerConformiteGlissante([
      {
        date_debut: '2026-01-01', statut: 'checklist_signee', score_global: 60,
        conformite_domaines: {
          OPS: domaine({ code: 'OPS', score: 50, taux: 50 }),
          PHY: domaine({ code: 'PHY', score: 100, taux: 100 }),
        },
      },
      {
        date_debut: '2026-06-01', statut: 'checklist_signee', score_global: 80,
        conformite_domaines: {
          OPS: domaine({ code: 'OPS', score: 80, taux: 80 }),
          PHY: domaine({ code: 'PHY', score: 100, taux: 100 }),
        },
      },
    ])
    expect(r.scoreGlobal).toBe(73) // (80*2 + 60) / 3
    expect(r.domaines.OPS.score).toBe(70) // (80*2 + 50) / 3
    expect(r.domaines.OPS.dernierScore).toBe(80)
    expect(r.domaines.OPS.tendance).toBe('hausse')
    expect(r.domaines.PHY.score).toBe(100)
    expect(r.domaines.PHY.tendance).toBe('stable')
    expect(r.utiliseDomaines).toBe(true)
  })

  test('repli sur checklist_hierarchy brute pour les anciennes surveillances', () => {
    const r = calculerConformiteGlissante([{
      date_debut: '2026-01-01',
      statut: 'checklist_signee',
      score_global: 80,
      checklist_hierarchy: [{
        nom: 'OPS',
        items: [item('SA'), item('SA'), item('NS')],
      }],
    }])
    expect(r.utiliseDomaines).toBe(true)
    expect(r.domaines.OPS?.score).toBeGreaterThan(0)
    expect(r.domaines.OPS?.sa).toBe(2)
    expect(r.domaines.OPS?.ns).toBe(1)
  })

  test('sans résumé par domaine : C3 glissant sur score_global uniquement', () => {
    const r = calculerConformiteGlissante([
      { date_debut: '2025-01-01', score_global: 0 },
      { date_debut: '2025-06-01', score_global: 100 },
    ])
    expect(r.scoreGlobal).toBe(67)
    expect(r.utiliseDomaines).toBe(false)
    expect(r.domaines).toEqual({})
  })

  test('intégration computeProfilScore : C3 et conformitéContinue exposés', () => {
    const r = computeProfilScore({
      aerodrome: { type: 'national', maturite_sgs: 60 },
      ecarts: [],
      evenements: [],
      surveillances: [{
        date_debut: '2026-06-01',
        statut: 'checklist_signee',
        score_global: 80,
        conformite_domaines: {
          OPS: domaine({ code: 'OPS', score: 86, taux: 80 }),
        },
      }],
    })
    expect(r.c3Base).toBe(80)
    expect(r.conformiteContinue?.scoreGlobal).toBe(80)
    expect(r.conformiteContinue?.domaines.OPS?.score).toBe(86)
  })

  test('un écart critique non soldé plafonne C3 à 59', () => {
    const r = computeProfilScore({
      aerodrome: { type: 'national', maturite_sgs: 60 },
      ecarts: [{
        id: 'ec-crit', aerodrome_id: 'a1', domaine: 'OPS', reference: 'E1',
        libelle: 'Écart critique', niveau_risque: 'critique', statut: 'ouvert',
        delai_pac: '2027-01-01', delai_regularisation: '2027-12-31', inspecteur_ref_id: '',
      }],
      evenements: [],
      surveillances: [{
        date_debut: '2026-06-01', statut: 'checklist_signee', score_global: 85,
        conformite_domaines: { OPS: domaine({ code: 'OPS', score: 86, taux: 80 }) },
      }],
    })
    expect(r.c3).toBeLessThanOrEqual(59)
    expect(r.c3PlafonneCritique).toBe(true)
  })
})

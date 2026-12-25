// lib/__tests__/pacProgression.test.ts
// Progression PAC : pondération 0 / 0,5 / 1, progression par écart, progression
// globale (actions uniquement) et progression séparée des mesures d'atténuation.

import {
  calculerProgressionPac,
  construireSynthesePac,
  evaluationsPacManquantes,
  formaterTauxPac,
  OPTIONS_SUITE_PAC,
  LIBELLES_SUITE_PAC,
} from '../pac/pacProgression'

const action = (reference: string, resultat?: 'SA' | 'NS' | 'NV', extra: Record<string, unknown> = {}) => ({
  id: `${reference}-${resultat || 'V'}-${Math.random().toString(36).slice(2, 6)}`,
  type: 'action_pac',
  reference,
  resultat,
  description: `Action ${reference}`,
  ...extra,
})

const mesure = (reference: string, resultat?: 'SA' | 'NS' | 'NV') => ({
  id: `mesure-${reference}-${resultat || 'V'}`,
  type: 'mesure_atténuation',
  reference,
  resultat,
  description: `Mesure ${reference}`,
})

describe('progression PAC — pondération', () => {
  test('exemple 4 actions : 2 réalisées, 1 en cours, 1 non réalisée = 62,5 %', () => {
    const p = calculerProgressionPac([
      action('E1', 'SA'),
      action('E1', 'SA'),
      action('E1', 'NV'),
      action('E1', 'NS'),
    ])
    expect(p).toMatchObject({
      total: 4,
      realisees: 2,
      enCours: 1,
      nonRealisees: 1,
      nonEvaluees: 0,
      taux: 62.5,
    })
    expect(formaterTauxPac(p.taux)).toBe('62,5 %')
  })

  test('actions non évaluées : 0 % et comptées dans le total', () => {
    const p = calculerProgressionPac([action('E1'), action('E1')])
    expect(p.total).toBe(2)
    expect(p.nonEvaluees).toBe(2)
    expect(p.taux).toBe(0)
    expect(formaterTauxPac(p.taux)).toBe('0 %')
  })

  test('taux entier formaté sans décimale', () => {
    const p = calculerProgressionPac([action('E1', 'SA'), action('E1', 'NS')])
    expect(p.taux).toBe(50)
    expect(formaterTauxPac(p.taux)).toBe('50 %')
  })
})

describe('synthese PAC — par écart, global, mesures séparées', () => {
  const checklistPac = {
    items: [
      action('2026-GOBD-CERT-PHY-02', 'SA', { ecart_libelle: 'Clôture non conforme', domaine: 'PHY' }),
      action('2026-GOBD-CERT-PHY-02', 'NV', { ecart_libelle: 'Clôture non conforme', domaine: 'PHY' }),
      action('2026-GOBD-PERIO-SDT-01', 'NS', { ecart_libelle: 'Structure non formalisée', domaine: 'OPS' }),
      action('2026-GOBD-PERIO-SDT-01', 'SA', { ecart_libelle: 'Structure non formalisée', domaine: 'OPS' }),
      mesure('EX-CERT-GOBD-2026-63', 'SA'),
      mesure('EX-CERT-GOBD-2026-63', 'NV'),
    ],
    evaluations_pac: {
      '2026-GOBD-CERT-PHY-02': {
        conclusion: 'SA',
        suite_donnee: 'maintenir_ouvert',
        niveau_risque_reevalue: 'moyen',
      },
      '2026-GOBD-PERIO-SDT-01': {
        conclusion: 'NS',
        suite_donnee: 'cloturer',
      },
    },
  }

    const synthese = construireSynthesePac({
      checklistPac: { ...checklistPac, evaluations_mesures: { 'EX-CERT-GOBD-2026-63': { conclusion: 'SA' } } },
      ecarts: [
        { reference: '2026-GOBD-CERT-PHY-02', libelle: 'Clôture non conforme', domaine: 'PHY', niveau_risque: 'moyen' },
        { reference: '2026-GOBD-PERIO-SDT-01', libelle: 'Structure non formalisée', domaine: 'OPS', niveau_risque: 'eleve' },
      ],
    })

  test('progression par écart', () => {
    expect(synthese.parEcart).toHaveLength(2)
    const phy = synthese.parEcart.find(g => g.reference === '2026-GOBD-CERT-PHY-02')!
    expect(phy.progression).toMatchObject({ total: 2, realisees: 1, enCours: 1, nonRealisees: 0, taux: 75 })
    expect(phy.evaluation.conclusion).toBe('SA')
    expect(phy.evaluation.suite_donnee).toBe('maintenir_ouvert')
    expect(phy.evaluation.niveau_risque_reevalue).toBe('moyen')
    expect(phy.cellule_risque_oaci).toBe('3C')

    const ops = synthese.parEcart.find(g => g.reference === '2026-GOBD-PERIO-SDT-01')!
    expect(ops.progression).toMatchObject({ total: 2, realisees: 1, enCours: 0, nonRealisees: 1, taux: 50 })
  })

  test('progression globale actions et mesures séparées (mesures exclues du global)', () => {
    expect(synthese.actions).toMatchObject({ total: 4, realisees: 2, enCours: 1, nonRealisees: 1, taux: 62.5 })
    expect(synthese.mesures).toMatchObject({ total: 2, realisees: 1, enCours: 1, taux: 75 })
    expect(synthese.evaluationsMesures['EX-CERT-GOBD-2026-63']?.conclusion).toBe('SA')
    expect(synthese.parExemption[0]?.evaluation.conclusion).toBe('SA')
  })

  test('suite donnée et réévaluation du risque obligatoires', () => {
    // SGS applicable : suite + risque requis sur chaque écart
    const manquesSgs = evaluationsPacManquantes(synthese, true)
    expect(manquesSgs).toEqual([])

    // SGS non applicable : le risque n'est plus obligatoire
    const manquesSansSgs = evaluationsPacManquantes(synthese, false)
    expect(manquesSansSgs).toEqual([])
  })

  test('libellés de suite donnée', () => {
    expect(OPTIONS_SUITE_PAC.map(o => o.value)).toEqual(['cloturer', 'maintenir_ouvert', 'suivi_renforce'])
    expect(LIBELLES_SUITE_PAC.suivi_renforce).toBe('Suivi renforcé')
  })
})

import { computeProfilScore } from '../risque/profilScoreEngine'
import {
  extraireImpactChecklists,
  niveauEffectifEcart,
  trouverEvaluationEcart,
} from '../risque/impactChecklists'
import { genererPlanning } from '../services/planningGenerator'

const AERO = {
  type: 'national',
  maturite_sgs: 60,
  type_entite: 'aerodrome',
  categorie_sslia: '3',
  region: 'Dakar',
}

const ecartBase = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  aerodrome_id: 'a1',
  domaine: 'PHY',
  reference: 'EC-1',
  libelle: 'Écart test',
  niveau_risque: 'moyen',
  statut: 'pac_accepte',
  created_at: '2026-01-01T00:00:00Z',
  delai_pac: '2026-02-01',
  delai_regularisation: '2026-06-01',
  inspecteur_ref_id: 'u1',
  pac: {
    actions: [{ description: 'Action test', responsable: 'Exploitant', date_prevue: '2026-03-01', livrables: [] }],
    observations: '',
    fichiers: [],
    soumis_par: 'op',
    soumis_le: '2026-01-15T00:00:00Z',
    version: 1,
  },
  ...over,
})

const signature = (checklist: string) => [{
  signataire_id: 'u1',
  signataire_nom: 'Inspecteur Test',
  signature_url: 'data:image/png;base64,xxx',
  date_signature: '2026-12-20T10:00:00Z',
  checklist,
}]

const survPac = (checklistPac: any, over: Record<string, unknown> = {}) => ({
  id: 's-pac',
  aerodrome_id: 'a1',
  type: 'mise_oeuvre_pac',
  portee: ['PHY'],
  statut: 'checklist_signee',
  date_debut: '2026-12-20',
  date_fin: '2026-12-21',
  signatures_checklist: signature('pac'),
  checklist_pac: checklistPac,
  updated_at: '2026-12-20T10:00:00Z',
  ...over,
})

const survSuivi = (checklistSuivi: any, over: Record<string, unknown> = {}) => ({
  id: 's-suivi',
  aerodrome_id: 'a1',
  type: 'suivi_ecarts',
  portee: ['PHY'],
  statut: 'checklist_signee',
  date_debut: '2026-12-20',
  date_fin: '2026-12-21',
  signatures_checklist: signature('suivi_ecarts'),
  checklist_suivi_ecarts: checklistSuivi,
  updated_at: '2026-12-20T10:00:00Z',
  ...over,
})

const PAC_NS = {
  items: [{
    type: 'action_pac',
    reference: 'EC-1',
    resultat: 'NS',
    evaluation_action: {
      realisation: false, conformitePAC: false, efficacite: false,
      perennite: false, preuves: false, effetsSecondaires: false,
      score: 0, decision: 'non_validee',
    },
  }],
  evaluations_pac: { 'EC-1': { conclusion: 'NS', suite_donnee: 'suivi_renforce' } },
}

const PAC_SA = {
  items: [{
    type: 'action_pac',
    reference: 'EC-1',
    resultat: 'SA',
    evaluation_action: {
      realisation: true, conformitePAC: true, efficacite: true,
      perennite: true, preuves: true, effetsSecondaires: true,
      score: 100, decision: 'validee',
    },
  }],
  evaluations_pac: { 'EC-1': { conclusion: 'SA', suite_donnee: 'cloturer' } },
}

const SUIVI_LOW = {
  items: [{
    ecart_id: 'e1',
    reference: 'EC-1',
    domaine: 'PHY',
    conclusion: 'NS',
    risque_initial: 'moyen',
    risque_residuel: 'faible',
    statut_mesure: 'aucune',
  }],
}

const SUIVI_HIGH = {
  items: [{
    ecart_id: 'e1',
    reference: 'EC-1',
    domaine: 'PHY',
    conclusion: 'NS',
    risque_initial: 'moyen',
    risque_residuel: 'critique',
    statut_mesure: 'aucune',
  }],
}

const SUIVI_CRITERES = {
  items: [{
    ecart_id: 'e1',
    reference: 'EC-1',
    domaine: 'PHY',
    conclusion: 'NS',
    risque_initial: 'moyen',
    statut_mesure: 'aucune',
    criticite: {
      defenses_existantes: { valeur: false },
      facteurs_aggravants: { valeur: true },
      recurrence: { valeur: true },
      impact_operationnel: { valeur: true },
      delai_correction: { valeur: false },
    },
  }],
}

describe('impactChecklists — extraction', () => {
  test('ignore les checklists non signées par défaut, les inclut sur demande', () => {
    const surv = survPac(PAC_NS, { signatures_checklist: [] })
    const ignore = extraireImpactChecklists([surv], { ecarts: [ecartBase()] })
    expect(ignore.evaluations).toHaveLength(0)
    expect(ignore.pac.presente).toBe(false)

    const inclus = extraireImpactChecklists([surv], { ecarts: [ecartBase()], inclureNonSignees: true })
    expect(inclus.evaluations).toHaveLength(1)
    expect(inclus.pac.efficacite).toBe(0)
  })

  test('extrait progression, critères, conclusion et risque résiduel PAC', () => {
    const impact = extraireImpactChecklists([survPac(PAC_SA)], { ecarts: [ecartBase()] })
    expect(impact.pac.presente).toBe(true)
    expect(impact.pac.progressionMoyenne).toBe(100)
    expect(impact.pac.scoreCriteresMoyen).toBe(100)
    expect(impact.pac.efficacite).toBe(100)
    expect(impact.pac.conclusionsSa).toBe(1)
    const ev = trouverEvaluationEcart(impact, { id: 'e1', reference: 'EC-1' })
    expect(ev?.source).toBe('pac')
    expect(ev?.ecartId).toBe('e1')
  })

  test('risque résiduel Suivi : baisse si non-NS, une conclusion NS ne peut pas abaisser', () => {
    const impactBas = extraireImpactChecklists([survSuivi(SUIVI_LOW)], { ecarts: [ecartBase()] })
    expect(niveauEffectifEcart(ecartBase(), impactBas)).toBe('moyen')

    const impactHaut = extraireImpactChecklists([survSuivi(SUIVI_HIGH)], { ecarts: [ecartBase()] })
    expect(niveauEffectifEcart(ecartBase(), impactHaut)).toBe('critique')
  })

  test('critères de criticité Suivi sans risque résiduel : orientent le niveau effectif', () => {
    const impact = extraireImpactChecklists([survSuivi(SUIVI_CRITERES)], { ecarts: [ecartBase()] })
    expect(niveauEffectifEcart(ecartBase(), impact)).toBe('eleve')
  })

  test('Suivi non conclu (NV) : score terrain neutre non nul pour le ML', () => {
    const suiviNv = {
      items: [{
        ecart_id: 'e1', reference: 'EC-1', domaine: 'PHY',
        conclusion: 'NV', risque_initial: 'moyen', statut_mesure: 'aucune',
        criticite: {
          defenses_existantes: { valeur: true },
          facteurs_aggravants: { valeur: false },
          recurrence: { valeur: false },
          impact_operationnel: { valeur: false },
          delai_correction: { valeur: false },
        },
      }],
    }
    const impact = extraireImpactChecklists([survSuivi(suiviNv)], { ecarts: [ecartBase()] })
    expect(impact.suivi.scoreTerrain).not.toBeNull()
    expect(impact.suivi.scoreTerrain).toBeGreaterThan(0)
  })
})

describe('computeProfilScore — intégration PAC / Suivi', () => {
  const baseInput = (surveillances: any[] = [], ecarts: any[] = [ecartBase()]) => ({
    aerodrome: AERO,
    ecarts,
    surveillances,
    evenements: [],
  })

  test('sans checklist signée : C2/C4 inchangés', () => {
    const sans = computeProfilScore(baseInput())
    expect(sans.c2).toBe(100)
    expect(sans.c4).toBe(98)
    expect(sans.checklistsImpact?.evaluations).toBe(0)
  })

  test('PAC non satisfaisant / progression nulle : C2 baisse', () => {
    const sans = computeProfilScore(baseInput())
    const avec = computeProfilScore(baseInput([survPac(PAC_NS)]))
    expect(avec.c2).toBeLessThan(sans.c2)
    expect(avec.checklistsImpact?.pacEfficacite).toBe(0)
    expect(avec.checklistsImpact?.pacProgression).toBe(0)
  })

  test('PAC satisfaisant : C2 reste au niveau maximal', () => {
    const avec = computeProfilScore(baseInput([survPac(PAC_SA)]))
    expect(avec.c2).toBe(100)
    expect(avec.checklistsImpact?.pacEfficacite).toBe(100)
  })

  test('risque résiduel critique : C4 se dégrade', () => {
    const sans = computeProfilScore(baseInput())
    const avec = computeProfilScore(baseInput([survSuivi(SUIVI_HIGH)]))
    expect(avec.c4).toBeLessThan(sans.c4)
    expect(avec.checklistsImpact?.ecartsRisqueAjuste).toBe(1)
  })

  test('risque résiduel faible (sans conclusion NS) : C4 s’améliore', () => {
    const ecart = ecartBase({ statut: 'ouvert' })
    const suivi = {
      items: [{
        ecart_id: 'e1', reference: 'EC-1', domaine: 'PHY',
        risque_initial: 'moyen', risque_residuel: 'faible', statut_mesure: 'aucune',
      }],
    }
    const sans = computeProfilScore(baseInput([], [ecart]))
    const avec = computeProfilScore(baseInput([survSuivi(suivi)], [ecart]))
    expect(avec.c4).toBeGreaterThanOrEqual(sans.c4)
    expect(avec.c4).toBe(99)
  })
})

describe('planning — prise en compte des checklists PAC / Suivi', () => {
  test('PAC en difficulté (NS, progression faible) remonte la pertinence et la priorité', () => {
    const ecart = ecartBase({ niveau_risque: 'eleve' })
    const sans = genererPlanning({
      aerodromeId: 'a1', annee: 2027, ecartsActifs: [ecart as never],
    }).find(p => p.source.type === 'carryover_pac')
    const avec = genererPlanning({
      aerodromeId: 'a1', annee: 2027, ecartsActifs: [ecart as never],
      surveillances: [survPac(PAC_NS, { statut: 'checklist_signee' }) as never],
    }).find(p => p.source.type === 'carryover_pac')

    expect(sans).toBeTruthy()
    expect(avec).toBeTruthy()
    expect((avec!.pertinence?.score ?? 0)).toBeGreaterThan(sans!.pertinence?.score ?? 0)
    expect(avec!.pertinence?.justifications.join(' ')).toContain('PAC en difficulté')
    expect(avec!.objectifs).toContain('[Checklist PAC] progression: 0 %')
  })

  test('risque résiduel abaissé par le Suivi : la priorité de carry-over PAC tient compte du niveau effectif', () => {
    const ecart = ecartBase({ niveau_risque: 'critique' })
    const suiviBas = {
      items: [{
        ecart_id: 'e1', reference: 'EC-1', domaine: 'PHY',
        risque_initial: 'critique', risque_residuel: 'faible', statut_mesure: 'aucune',
      }],
    }
    const sans = genererPlanning({
      aerodromeId: 'a1', annee: 2027, ecartsActifs: [ecart as never],
    }).find(p => p.source.type === 'carryover_pac')
    const avec = genererPlanning({
      aerodromeId: 'a1', annee: 2027, ecartsActifs: [ecart as never],
      surveillances: [survSuivi(suiviBas) as never],
    }).find(p => p.source.type === 'carryover_pac')

    expect(sans?.priorite).toBe('critique')
    expect(avec?.priorite).toBe('haute')
  })
})

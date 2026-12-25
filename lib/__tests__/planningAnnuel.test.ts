// lib/__tests__/planningAnnuel.test.ts
// Plan annuel : clôture réelle (surveillance clôturée + rapport transmis),
// pertinence, carry-over des missions N, anti-doublon, fusion et plafond.

import {
  estPlanningCloture,
  calculerPertinence,
  fusionnerPropositions,
  plafonnerPropositions,
  signatureProposition,
} from '../planning/pertinence'
import { genererPlanning, type PlanningProposal } from '../services/planningGenerator'
import { DEFAULT_REGLES_METIER, normaliserReglesMetier, validerReglesMetier } from '../parametres/reglesMetier'

const planBase = (over: Record<string, unknown> = {}) => ({
  id: 'p1', aerodrome_id: 'a1', type: 'periodique' as const,
  date_debut: '2026-06-01', date_fin: '2026-06-03', portee: ['SGS'],
  equipe_ids: ['u1'], chef_id: 'u1', statut: 'planifiee' as const,
  priorite: 'haute' as const, objectifs: 'Objectif', est_proposition: false,
  annee_cible: 2026, created_at: '', updated_at: '', ...over,
})

function maturiteSgsMature(scoreGlobal = 88): any {
  const elements = [
    ['1', '1.1'], ['1', '1.2'], ['1', '1.3'], ['1', '1.4'], ['1', '1.5'],
    ['2', '2.1'], ['2', '2.2'],
    ['3', '3.1'], ['3', '3.2'], ['3', '3.3'],
    ['4', '4.1'], ['4', '4.2'],
    ['5', '5.1'], ['5', '5.2'],
  ]
  const composantes: Record<string, any> = {}
  for (const [compId, elemId] of elements) {
    if (!composantes[compId]) composantes[compId] = { score: 90, niveauGlobal: 'operationnel', elements: [] }
    composantes[compId].elements.push({
      elementId: elemId, niveau: 'operationnel',
      questions: [{ questionId: `${elemId}.1`, niveau: 'operationnel' }],
    })
  }
  return { composantes, scoreGlobal, evalueLe: '2026-01-01', evaluePar: 'Test' }
}

describe('clôture réelle d’un planning', () => {
  test('clôturé uniquement si la surveillance liée est transmise/archivée', () => {
    const plan = planBase({ id: 'p1' })
    expect(estPlanningCloture(plan, [{ planning_id: 'p1', statut: 'en_cours' }])).toBe(false)
    expect(estPlanningCloture(plan, [{ planning_id: 'p1', statut: 'lettre_signee' }])).toBe(false)
    expect(estPlanningCloture(plan, [{ planning_id: 'p1', statut: 'transmise' }])).toBe(true)
    expect(estPlanningCloture(plan, [{ planning_id: 'p1', statut: 'archivee' }])).toBe(true)
    // Statut planning « realisee » sans rapport transmis : pas clôturé.
    expect(estPlanningCloture(planBase({ statut: 'realisee' }), [{ planning_id: 'p1', statut: 'rapport_signe' }])).toBe(false)
    // Planning annulé : jamais clôturé.
    expect(estPlanningCloture(planBase({ statut: 'annulee' }), [])).toBe(false)
  })
})

describe('pertinence et plan annuel', () => {
  test('les règles métier par défaut sont valides et bornées', () => {
    expect(validerReglesMetier(DEFAULT_REGLES_METIER)).toEqual([])
    const regles = normaliserReglesMetier({ planning: { maxMissionsParAerodromeAn: 99, seuilPertinenceMin: -5, fenetreFusionJours: 500 } })
    expect(regles.planning.maxMissionsParAerodromeAn).toBe(12)
    expect(regles.planning.seuilPertinenceMin).toBe(0)
    expect(regles.planning.fenetreFusionJours).toBe(180)
  })

  test('score de pertinence : renouvellement réglementaire > suggestion AERORISQ faible', () => {
    const cert = calculerPertinence({ type: 'certification_renouvellement', raison: 'Cert expire' }, { joursAvantEcheance: 40 })
    const suggestion = calculerPertinence({ type: 'suggestion_aerorisq', raison: 'Suggestion' }, { confiance: 0.3 })
    expect(cert.score).toBe(100)
    expect(cert.niveau).toBe('haute')
    expect(suggestion.score).toBeLessThan(cert.score)
    expect(cert.justifications.length).toBeGreaterThan(0)
    expect(cert.impact.length).toBeGreaterThan(0)
  })

  test('carry-over des missions N non clôturées uniquement', () => {
    const plannings = [
      planBase({ id: 'p-ouvert', statut: 'planifiee' }),
      planBase({ id: 'p-cloture', statut: 'realisee', surveillance_id: 's-cloture' }),
      planBase({ id: 'p-annule', statut: 'annulee' }),
      planBase({ id: 'p-n1', date_debut: '2027-03-01', date_fin: '2027-03-03', annee_cible: 2027 }),
    ]
    const props = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      planningsActifs: plannings,
      surveillances: [{ id: 's-cloture', planning_id: 'p-cloture', statut: 'transmise' }],
    })
    const reports = props.filter(p => p.source.type === 'carryover_surveillance')
    expect(reports).toHaveLength(1)
    expect(reports[0].objectifs).toContain('[REPORT 2026]')
    expect(new Date(reports[0].date_debut!).getFullYear()).toBe(2027)
    expect(reports[0].equipe_ids).toEqual(['u1'])
    expect(reports[0].pertinence?.score).toBeGreaterThanOrEqual(45)
  })

  test('une proposition refusée n’est pas régénérée ; les dates réelles N+1 sont utilisées', () => {
    const props = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      planningsActifs: [planBase({ id: 'p-ouvert' })],
    })
    const signature = signatureProposition(props[0])
    const rejets = [{ ...planBase({ id: 'rejet' }), annee_cible: 2027, ...props[0], decision_n1: { statut: 'refusee' as const, le: '' } }]
    const regeneré = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      planningsActifs: [planBase({ id: 'p-ouvert' })],
      rejetsN1: rejets,
    })
    expect(signature).toBeTruthy()
    expect(regeneré.some(p => signatureProposition(p) === signature)).toBe(false)
  })

  test('plafond annuel déduit des missions déjà inscrites et seuil de pertinence', () => {
    const existing = [
      planBase({ id: 'e1', date_debut: '2027-02-01', date_fin: '2027-02-03', annee_cible: 2027 }),
      planBase({ id: 'e2', date_debut: '2027-05-01', date_fin: '2027-05-03', annee_cible: 2027 }),
    ]
    const props = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      planningsActifs: existing,
      ecartsActifs: [{
        id: 'ec1', aerodrome_id: 'a1', domaine: 'SGS', reference: 'E1', ref_reglementaire: '', libelle: 'Écart critique',
        niveau_risque: 'critique', statut: 'ouvert', delai_pac: '2027-01-01', delai_regularisation: '2027-12-31', inspecteur_ref_id: '',
      } as never],
    })
    // Plafond par défaut 3 : 2 missions déjà inscrites => au plus 1 proposition.
    expect(props.length).toBeLessThanOrEqual(1)
  })

  test('fusion de deux propositions proches du même aérodrome et même type', () => {
    const base = {
      aerodrome_id: 'a1', type: 'suivi_ecarts', portee: ['SGS'], equipe_ids: [], chef_id: '',
      sort_order: 1, pertinence: { score: 70, niveau: 'moyenne' as const, justifications: [], impact: '' },
      source: { type: 'carryover_ecart' as const, raison: 'Écart' },
    }
    const fusion = fusionnerPropositions([
      { ...base, date_debut: '2027-01-15', date_fin: '2027-01-16', portee: ['SGS'] },
      { ...base, date_debut: '2027-02-10', date_fin: '2027-02-11', portee: ['SLI'] },
    ], 45)
    expect(fusion).toHaveLength(1)
    expect(fusion[0].portee).toEqual(expect.arrayContaining(['SGS', 'SLI']))
  })

  test('plafonnement conserve les meilleures pertinences', () => {
    const props = plafonnerPropositions([
      { aerodrome_id: 'a1', type: 'periodique', pertinence: { score: 40, niveau: 'faible', justifications: [], impact: '' } },
      { aerodrome_id: 'a1', type: 'periodique', pertinence: { score: 90, niveau: 'haute', justifications: [], impact: '' } },
    ], 1, {})
    expect(props).toHaveLength(1)
    expect(props[0].pertinence?.score).toBe(90)
  })

  test('crédit SGS : un SGS mature et stable allège la fréquence et la portée du plan annuel', () => {
    const elements = [
      ['1', '1.1'], ['1', '1.2'], ['1', '1.3'], ['1', '1.4'], ['1', '1.5'],
      ['2', '2.1'], ['2', '2.2'],
      ['3', '3.1'], ['3', '3.2'], ['3', '3.3'],
      ['4', '4.1'], ['4', '4.2'],
      ['5', '5.1'], ['5', '5.2'],
    ]
    const composantes: any = {}
    for (const [compId, elemId] of elements) {
      if (!composantes[compId]) composantes[compId] = { score: 85, niveauGlobal: 'operationnel', elements: [] }
      composantes[compId].elements.push({
        elementId: elemId, niveau: 'operationnel',
        questions: [{ questionId: `${elemId}.1`, niveau: 'operationnel' }],
      })
    }
    const maturite = { composantes, scoreGlobal: 85, evalueLe: '2026-01-01', evaluePar: 'Test' }
    const profil = {
      score_global: 65, niveau: 'moyen', c1: 85, c2: 50, c3: 50, c4: 50, c5: 50,
      tendance: 'stable', infrastructure: { type: 'national' },
    } as never
    const sans = genererPlanning({ aerodromeId: 'a1', annee: 2027, profilRisque: profil, statut_sgs: 'complet', type_entite: 'aerodrome' })
      .filter(p => p.source.type === 'profil_risque')
    const avec = genererPlanning({
      aerodromeId: 'a1', annee: 2027, profilRisque: profil, statut_sgs: 'complet', type_entite: 'aerodrome',
      maturite_sgs_detaillee: maturite as never,
    }).filter(p => p.source.type === 'profil_risque')
    expect(sans.length).toBeGreaterThan(avec.length)
    expect(avec[0]?.objectifs).toContain('[SGS]')
    expect(avec[0]?.portee?.length || 0).toBeLessThanOrEqual(sans[0]?.portee?.length || 0)
    expect(avec[0]?.source.type === 'profil_risque' ? avec[0].source.details?.some(d => d.includes('crédit')) : false).toBe(true)
  })

  test('crédit SGS suspendu en présence d\'un écart critique', () => {
    const elements = [
      ['1', '1.1'], ['2', '2.1'], ['3', '3.1'], ['4', '4.1'], ['5', '5.1'], ['5', '5.2'],
    ]
    const composantes: any = {}
    for (const [compId, elemId] of elements) {
      if (!composantes[compId]) composantes[compId] = { score: 90, niveauGlobal: 'operationnel', elements: [] }
      composantes[compId].elements.push({
        elementId: elemId, niveau: 'efficace',
        questions: [{ questionId: `${elemId}.1`, niveau: 'efficace' }],
      })
    }
    const maturite = { composantes, scoreGlobal: 95, evalueLe: '2026-01-01', evaluePar: 'Test' }
    const ecartCritique = {
      id: 'ec1', aerodrome_id: 'a1', domaine: 'OPS', reference: 'E1', ref_reglementaire: '', libelle: 'Écart critique',
      niveau_risque: 'critique', statut: 'ouvert', delai_pac: '2027-01-01', delai_regularisation: '2027-12-31', inspecteur_ref_id: '',
    }
    const props = genererPlanning({
      aerodromeId: 'a1', annee: 2027, profilRisque: {
        score_global: 65, niveau: 'moyen', c1: 95, c2: 50, c3: 50, c4: 50, c5: 50,
        tendance: 'stable', infrastructure: { type: 'national' },
      } as never,
      statut_sgs: 'complet', type_entite: 'aerodrome',
      maturite_sgs_detaillee: maturite as never,
      ecartsActifs: [ecartCritique as never],
    }).filter(p => p.source.type === 'profil_risque')
    expect(props.some(p => p.objectifs?.includes('crédit SGS'))).toBe(false)
  })

  test('les suggestions AERORISQ sont intégrées comme source du plan annuel', () => {
    const props: PlanningProposal[] = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      suggestionsAerorisq: [{
        id: 'sug1', aerodrome_id: 'a1', type: 'periodique', portee: ['SGS'],
        date_debut: '2027-04-01', date_fin: '2027-04-03', equipe_ids: [], chef_id: '',
        priorite: 'haute', objectifs: 'AERORISQ', raison: 'Risque détecté', confiance: 0.8,
        source: 'risque_critique', created_at: '',
      }],
    })
    const suggestion = props.find(p => p.source.type === 'suggestion_aerorisq')
    expect(suggestion).toBeTruthy()
    expect(suggestion?.pertinence?.score).toBeGreaterThanOrEqual(45)
  })

  test('crédit SGS appliqué aussi aux suggestions AERORISQ du plan N+1', () => {
    const suggestionBase = {
      id: 'sug-credit', aerodrome_id: 'a1', type: 'periodique' as const,
      portee: ['SGS', 'SLI', 'PHY', 'OLS', 'ELEC', 'MFP'],
      date_debut: '2027-04-01', date_fin: '2027-04-03', equipe_ids: [], chef_id: '',
      priorite: 'haute' as const, objectifs: 'Surveillance AERORISQ', raison: 'Risque détecté',
      confiance: 0.8, source: 'risque_critique' as const, created_at: '',
    }
    const props = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      statut_sgs: 'complet', type_entite: 'aerodrome',
      maturite_sgs_detaillee: maturiteSgsMature(88),
      suggestionsAerorisq: [suggestionBase],
    })
    const suggestion = props.find(p => p.source.type === 'suggestion_aerorisq')
    expect(suggestion).toBeTruthy()
    expect(suggestion!.portee).toContain('SGS')
    expect(suggestion!.portee?.length || 0).toBeLessThan(suggestionBase.portee.length)
    expect(suggestion!.objectifs).toContain('[SGS]')
    expect(suggestion!.source?.raison).toContain('crédit')
    expect(suggestion!.source?.details?.some(d => d.includes('crédit'))).toBe(true)
  })

  test('crédit SGS neutre pour SGS non applicable sur les suggestions AERORISQ', () => {
    const portee = ['SLI', 'PHY', 'OLS', 'ELEC']
    const props = genererPlanning({
      aerodromeId: 'a1', annee: 2027,
      statut_sgs: 'non_applicable', type_entite: 'aerodrome',
      maturite_sgs_detaillee: maturiteSgsMature(88),
      suggestionsAerorisq: [{
        id: 'sug-sans-sgs', aerodrome_id: 'a1', type: 'periodique',
        portee, date_debut: '2027-04-01', date_fin: '2027-04-03', equipe_ids: [], chef_id: '',
        priorite: 'haute', objectifs: 'Surveillance AERORISQ', raison: 'Risque détecté',
        confiance: 0.8, source: 'risque_critique', created_at: '',
      }],
    })
    const suggestion = props.find(p => p.source.type === 'suggestion_aerorisq')
    expect(suggestion?.portee).toEqual(portee)
    expect(suggestion?.objectifs).not.toContain('[SGS]')
  })
})

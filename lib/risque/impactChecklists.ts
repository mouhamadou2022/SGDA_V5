// lib/risque/impactChecklists.ts
// Effets métier des checklists Mise en œuvre PAC et Suivi des écarts :
//  - progression des actions, critères, conclusions SA/NS et risque résiduel
//    sont extraits des checklists signées (source unique de vérité) ;
//  - le profil de risque (C2 efficacité PAC + C4 charge critique résiduelle),
//    la programmation des surveillances et la boucle ML les consomment.
//
// Fonctions pures (aucun store, aucun réseau). Les brouillons non signés sont
// ignorés par défaut pour le profil et le planning ; l'argument
// `inclureNonSignees` sert à la boucle ML déclenchée juste après signature.

import { calculerProgressionPac } from '../pac/pacProgression'

export type NiveauRisque4 = 'faible' | 'moyen' | 'eleve' | 'critique'
export type ConclusionChecklist = 'SA' | 'NS'
export type SourceChecklistImpact = 'pac' | 'suivi_ecarts'

const RANG_NIVEAU: Record<NiveauRisque4, number> = {
  faible: 0,
  moyen: 1,
  eleve: 2,
  critique: 3,
}
const NIVEAUX_ORDONNES: NiveauRisque4[] = ['faible', 'moyen', 'eleve', 'critique']

export function normaliserNiveauRisque4(valeur: unknown): NiveauRisque4 | null {
  if (typeof valeur !== 'string') return null
  const n = valeur.trim().toLowerCase()
  if (n === 'tres_faible' || n === 'très_faible') return 'faible'
  return n in RANG_NIVEAU ? (n as NiveauRisque4) : null
}

export function niveauLePlusGrave(a: NiveauRisque4 | null, b: NiveauRisque4 | null): NiveauRisque4 | null {
  if (!a) return b
  if (!b) return a
  return RANG_NIVEAU[a] >= RANG_NIVEAU[b] ? a : b
}

export function ajusterNiveauRisque(niveau: NiveauRisque4 | null, delta: number): NiveauRisque4 | null {
  if (!niveau || !Number.isFinite(delta) || delta === 0) return niveau
  const idx = NIVEAUX_ORDONNES.indexOf(niveau)
  const cible = Math.max(0, Math.min(NIVEAUX_ORDONNES.length - 1, idx + Math.trunc(delta)))
  return NIVEAUX_ORDONNES[cible]
}

export interface EvaluationChecklistEcart {
  reference: string
  ecartId?: string
  domaine?: string
  source: SourceChecklistImpact
  surveillanceId: string
  date: string
  conclusion?: ConclusionChecklist
  suiteDonnee?: 'cloturer' | 'maintenir_ouvert' | 'suivi_renforce'
  /** Progression pondérée PAC (0-100). */
  progression?: number
  /** Moyenne des scores des critères d'évaluation (0-100). */
  scoreCriteres?: number
  risqueInitial?: NiveauRisque4
  risqueResiduel?: NiveauRisque4
  /** Score terrain Suivi (0-100) utilisé pour le label ML. */
  scoreTerrain?: number
  /** Pression des critères de criticité Suivi (aggravants - défenses). */
  pressionCriticite?: number
  nbCriteresEvalues?: number
  nbActions?: number
  nbActionsSa?: number
  nbActionsNv?: number
  nbActionsNs?: number
}

export interface ResumePacSurveillance {
  presente: boolean
  evaluations: EvaluationChecklistEcart[]
  nbItems: number
  progression: number | null
  progressionMesures: number | null
  scoreCriteres: number | null
  efficacite: number | null
  conclusionsSa: number
  conclusionsNs: number
  mesuresSa: number
  mesuresNs: number
}

export interface ResumeSuiviSurveillance {
  presente: boolean
  evaluations: EvaluationChecklistEcart[]
  nbItems: number
  scoreTerrain: number | null
  conclusionsSa: number
  conclusionsNs: number
  enDifficulte: number
}

export interface ResultatsChecklistsSurveillance {
  surveillanceId: string
  pac?: ResumePacSurveillance
  suivi?: ResumeSuiviSurveillance
}

export interface ImpactChecklists {
  evaluations: EvaluationChecklistEcart[]
  parSurveillance: Record<string, ResultatsChecklistsSurveillance>
  pac: {
    presente: boolean
    evaluations: number
    progressionMoyenne: number | null
    scoreCriteresMoyen: number | null
    efficacite: number | null
    conclusionsSa: number
    conclusionsNs: number
    enDifficulte: number
    mesuresSa: number
    mesuresNs: number
    progressionMesures: number | null
  }
  suivi: {
    presente: boolean
    evaluations: number
    conclusionsSa: number
    conclusionsNs: number
    enDifficulte: number
    scoreTerrain: number | null
  }
}

export interface OptionsImpactChecklists {
  aerodromeId?: string
  ecarts?: readonly any[] | null
  /** Inclure les checklists non encore signées (boucle ML post-signature, tests). */
  inclureNonSignees?: boolean
}

function moyenne(valeurs: number[]): number | null {
  if (valeurs.length === 0) return null
  return Math.round(valeurs.reduce((a, b) => a + b, 0) / valeurs.length)
}

function estMesureAttenuation(item: any): boolean {
  const t = String(item?.type || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  return t === 'mesure_attenuation'
}

function signatureChecklist(surveillance: any, kind: SourceChecklistImpact): { signee: boolean; date: string } {
  const sigs = Array.isArray(surveillance?.signatures_checklist) ? surveillance.signatures_checklist : []
  const match = sigs.filter((sig: any) => String(sig?.checklist || 'standard') === kind)
  if (match.length === 0) return { signee: false, date: String(surveillance?.updated_at || surveillance?.date_fin || '') }
  const dates = match.map((sig: any) => String(sig?.date_signature || '')).filter(Boolean).sort()
  return {
    signee: true,
    date: dates[dates.length - 1] || String(surveillance?.updated_at || surveillance?.date_fin || ''),
  }
}

function pressionCriticiteSuivi(criticite: any): { pression: number; nbEvalues: number } {
  if (!criticite || typeof criticite !== 'object') return { pression: 0, nbEvalues: 0 }
  let pression = 0
  let nbEvalues = 0
  for (const [cle, valeur] of Object.entries(criticite)) {
    const v = (valeur as any)?.valeur
    if (v === true || v === false) nbEvalues++
    if (cle === 'defenses_existantes') {
      if (v === true) pression -= 1
      else if (v === false) pression += 1
    } else if (v === true && ['facteurs_aggravants', 'recurrence', 'impact_operationnel', 'delai_correction'].includes(cle)) {
      pression += 1
    }
  }
  return { pression, nbEvalues }
}

/** Résultat d'efficacité PAC (0-100) pour une évaluation d'écart. */
export function resultatPacEvaluation(ev: EvaluationChecklistEcart): number | null {
  const base = ev.progression != null && ev.scoreCriteres != null
    ? Math.round(ev.progression * 0.5 + ev.scoreCriteres * 0.5)
    : ev.progression ?? ev.scoreCriteres ?? null
  if (base == null && !ev.conclusion) return null
  if (ev.conclusion === 'SA') return Math.max(base ?? 75, 75)
  if (ev.conclusion === 'NS') return Math.min(base ?? 40, 40)
  return base ?? 50
}

function scoreTerrainSuivi(
  ev: EvaluationChecklistEcart,
  item: any,
  pression = 0,
  nbCriteresEvalues = 0,
): number | null {
  if (ev.conclusion === 'SA') return 100
  if (ev.conclusion === 'NS') return 0
  const statutMesure = String(item?.statut_mesure || 'aucune').toLowerCase()
  if (statutMesure === 'realisee') return 80
  if (statutMesure === 'en_cours') return 60
  if (statutMesure === 'prevue') return 40
  // NV / non conclu : indicateur neutre, orienté par les critères de criticité
  // (pression ∈ [-1..4]) pour que la checklist alimente quand même le ML.
  if (nbCriteresEvalues > 0) {
    const p = Math.max(-1, Math.min(4, pression))
    return Math.round(70 - p * 15)
  }
  return 65
}

function construireIndexEcarts(ecarts: readonly any[] | null | undefined) {
  const parId = new Map<string, any>()
  const parRef = new Map<string, any>()
  for (const e of ecarts || []) {
    if (e?.id) parId.set(String(e.id), e)
    if (e?.reference) parRef.set(String(e.reference), e)
  }
  return { parId, parRef }
}

function extrairePacSurveillance(
  surveillance: any,
  date: string,
  index: ReturnType<typeof construireIndexEcarts>,
): ResumePacSurveillance | null {
  const cp = surveillance?.checklist_pac
  if (!cp || typeof cp !== 'object' || !Array.isArray(cp.items)) return null
  const items: any[] = cp.items
  const actions = items.filter(i => !estMesureAttenuation(i))
  const mesures = items.filter(estMesureAttenuation)
  const evaluationsPac = cp.evaluations_pac && typeof cp.evaluations_pac === 'object' ? cp.evaluations_pac : {}
  const evaluationsMesures = cp.evaluations_mesures && typeof cp.evaluations_mesures === 'object' ? cp.evaluations_mesures : {}

  const references = new Set<string>()
  for (const a of actions) references.add(String(a?.reference || 'SANS_REF'))
  for (const ref of Object.keys(evaluationsPac)) references.add(String(ref))

  const evaluations: EvaluationChecklistEcart[] = []
  for (const reference of references) {
    const actionsRef = actions.filter(a => String(a?.reference || 'SANS_REF') === reference)
    const actionPac = actionsRef.filter(a => String(a?.type || '') === 'action_pac')
    const itemsActions = actionPac.length > 0 ? actionPac : actionsRef
    const ecart = index.parRef.get(reference) || null
    const evaluationBrute = evaluationsPac[reference] && typeof evaluationsPac[reference] === 'object' ? evaluationsPac[reference] : {}

    const progression = itemsActions.length > 0 ? calculerProgressionPac(itemsActions).taux : undefined
    const scores = itemsActions
      .map(a => Number(a?.evaluation_action?.score))
      .filter(v => Number.isFinite(v))
    const scoreCriteres = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined

    const conclusionBrute = evaluationBrute.conclusion
    let conclusion: ConclusionChecklist | undefined =
      conclusionBrute === 'SA' || conclusionBrute === 'NS' ? conclusionBrute : undefined
    if (!conclusion && itemsActions.length > 0) {
      if (itemsActions.every(a => String(a?.resultat || '').toUpperCase() === 'SA')) conclusion = 'SA'
      else if (itemsActions.every(a => String(a?.resultat || '').toUpperCase() === 'NS')) conclusion = 'NS'
    }

    const suite = ['cloturer', 'maintenir_ouvert', 'suivi_renforce'].includes(evaluationBrute.suite_donnee)
      ? evaluationBrute.suite_donnee as EvaluationChecklistEcart['suiteDonnee']
      : undefined

    let risqueResiduel = normaliserNiveauRisque4(evaluationBrute.niveau_risque_reevalue)
    for (const a of itemsActions) {
      risqueResiduel = niveauLePlusGrave(risqueResiduel, normaliserNiveauRisque4(a?.risque_residuel))
    }
    const risqueInitial = normaliserNiveauRisque4(ecart?.niveau_risque)
      || normaliserNiveauRisque4(itemsActions.find(a => a?.ecart_niveau_risque)?.ecart_niveau_risque)

    const nbActionsSa = itemsActions.filter(a => String(a?.resultat || '').toUpperCase() === 'SA').length
    const nbActionsNv = itemsActions.filter(a => String(a?.resultat || '').toUpperCase() === 'NV').length
    const nbActionsNs = itemsActions.filter(a => String(a?.resultat || '').toUpperCase() === 'NS').length

    // Ne créer une évaluation que si l'écart a une matière exploitable.
    if (
      progression === undefined
      && scoreCriteres === undefined
      && !conclusion
      && !suite
      && risqueResiduel === null
      && nbActionsSa + nbActionsNv + nbActionsNs === 0
    ) continue

    evaluations.push({
      reference,
      ecartId: ecart?.id ? String(ecart.id) : undefined,
      domaine: ecart?.domaine || itemsActions[0]?.domaine || undefined,
      source: 'pac',
      surveillanceId: String(surveillance?.id || ''),
      date,
      conclusion,
      suiteDonnee: suite,
      progression,
      scoreCriteres,
      risqueInitial: risqueInitial || undefined,
      risqueResiduel: risqueResiduel || undefined,
      nbActions: itemsActions.length,
      nbActionsSa,
      nbActionsNv,
      nbActionsNs,
    })
  }

  let mesLues: any[] = mesures
  if (mesLues.length === 0 && Object.keys(evaluationsMesures).length > 0) {
    mesLues = Object.entries(evaluationsMesures).map(([reference, ev]: [string, any]) => ({
      reference,
      conclusion: ev?.conclusion,
      resultat: ev?.conclusion,
    }))
  }
  const mesuresSa = mesLues.filter(m => m?.conclusion === 'SA').length
  const mesuresNs = mesLues.filter(m => m?.conclusion === 'NS').length
  const progressionMesures = mesures.length > 0 ? calculerProgressionPac(mesures).taux : null

  const progressions = evaluations.map(e => e.progression).filter((v): v is number => typeof v === 'number')
  const criteres = evaluations.map(e => e.scoreCriteres).filter((v): v is number => typeof v === 'number')
  const resultats = evaluations.map(resultatPacEvaluation).filter((v): v is number => typeof v === 'number')

  return {
    presente: evaluations.length > 0 || mesures.length > 0 || Object.keys(evaluationsPac).length > 0,
    evaluations,
    nbItems: items.length,
    progression: moyenne(progressions),
    progressionMesures,
    scoreCriteres: moyenne(criteres),
    efficacite: moyenne(resultats),
    conclusionsSa: evaluations.filter(e => e.conclusion === 'SA').length,
    conclusionsNs: evaluations.filter(e => e.conclusion === 'NS').length,
    mesuresSa,
    mesuresNs,
  }
}

function extraireSuiviSurveillance(
  surveillance: any,
  date: string,
  index: ReturnType<typeof construireIndexEcarts>,
): ResumeSuiviSurveillance | null {
  const cs = surveillance?.checklist_suivi_ecarts
  if (!cs || typeof cs !== 'object' || !Array.isArray(cs.items)) return null
  const items: any[] = cs.items
  const evaluations: EvaluationChecklistEcart[] = []
  const scoresTerrain: number[] = []

  for (const item of items) {
    const ecart = (item?.ecart_id && index.parId.get(String(item.ecart_id)))
      || (item?.reference && index.parRef.get(String(item.reference)))
      || null
    const conclusion: ConclusionChecklist | undefined =
      item?.conclusion === 'SA' || item?.conclusion === 'NS' ? item.conclusion : undefined
    const initial = normaliserNiveauRisque4(item?.risque_initial)
      || normaliserNiveauRisque4(ecart?.niveau_risque)
    const { pression, nbEvalues } = pressionCriticiteSuivi(item?.criticite)
    let residuel = normaliserNiveauRisque4(item?.risque_residuel)
    // Sans risque résiduel saisi, les critères de criticité orientent le niveau.
    if (!residuel && initial && (conclusion || nbEvalues >= 2)) {
      if (pression >= 2) residuel = ajusterNiveauRisque(initial, 1)
      else if (pression <= -1) residuel = ajusterNiveauRisque(initial, -1)
      else residuel = initial
    }
    const ev: EvaluationChecklistEcart = {
      reference: String(item?.reference || ecart?.reference || 'SANS_REF'),
      ecartId: item?.ecart_id ? String(item.ecart_id) : ecart?.id ? String(ecart.id) : undefined,
      domaine: item?.domaine || ecart?.domaine || undefined,
      source: 'suivi_ecarts',
      surveillanceId: String(surveillance?.id || ''),
      date,
      conclusion,
      risqueInitial: initial || undefined,
      risqueResiduel: residuel || undefined,
      pressionCriticite: nbEvalues > 0 ? pression : undefined,
      nbCriteresEvalues: nbEvalues,
    }
    const score = scoreTerrainSuivi(ev, item, pression, nbEvalues)
    if (score != null) ev.scoreTerrain = score
    evaluations.push(ev)
    if (score != null) scoresTerrain.push(score)
  }

  return {
    presente: items.length > 0,
    evaluations,
    nbItems: items.length,
    scoreTerrain: moyenne(scoresTerrain),
    conclusionsSa: evaluations.filter(e => e.conclusion === 'SA').length,
    conclusionsNs: evaluations.filter(e => e.conclusion === 'NS').length,
    enDifficulte: evaluations.filter(e => e.conclusion === 'NS').length,
  }
}

function cleEvaluation(ev: EvaluationChecklistEcart): string {
  return ev.ecartId ? `id:${ev.ecartId}` : `ref:${ev.reference}`
}

function plusRecente(a: EvaluationChecklistEcart, b: EvaluationChecklistEcart): EvaluationChecklistEcart {
  if (a.date !== b.date) return a.date > b.date ? a : b
  if (a.source !== b.source) return a.source === 'pac' ? a : b
  return a
}

function dedupliquerDernieres(evaluations: EvaluationChecklistEcart[]): EvaluationChecklistEcart[] {
  const map = new Map<string, EvaluationChecklistEcart>()
  for (const ev of evaluations) {
    const cle = cleEvaluation(ev)
    const existante = map.get(cle)
    map.set(cle, existante ? plusRecente(existante, ev) : ev)
  }
  return [...map.values()]
}

export function extraireImpactChecklists(
  surveillances: readonly any[] | null | undefined,
  options: OptionsImpactChecklists = {},
): ImpactChecklists {
  const index = construireIndexEcarts(options.ecarts)
  const parSurveillance: Record<string, ResultatsChecklistsSurveillance> = {}
  const toutesEvaluations: EvaluationChecklistEcart[] = []
  const evaluationsPac: EvaluationChecklistEcart[] = []
  const evaluationsSuivi: EvaluationChecklistEcart[] = []
  let mesuresSaTotal = 0
  let mesuresNsTotal = 0
  const progressionsMesures: number[] = []

  for (const s of surveillances || []) {
    if (!s || typeof s !== 'object') continue
    if (options.aerodromeId && String(s.aerodrome_id || '') !== options.aerodromeId) continue
    const id = String(s.id || '')
    if (!id && !s.checklist_pac && !s.checklist_suivi_ecarts) continue

    const sigPac = signatureChecklist(s, 'pac')
    const sigSuivi = signatureChecklist(s, 'suivi_ecarts')
    const autoriserPac = options.inclureNonSignees || sigPac.signee
    const autoriserSuivi = options.inclureNonSignees || sigSuivi.signee
    if (!autoriserPac && !autoriserSuivi) continue

    const resume: ResultatsChecklistsSurveillance = { surveillanceId: id }

    if (autoriserPac) {
      const pac = extrairePacSurveillance(s, sigPac.date, index)
      if (pac && pac.presente) {
        resume.pac = pac
        toutesEvaluations.push(...pac.evaluations)
        evaluationsPac.push(...pac.evaluations)
        mesuresSaTotal += pac.mesuresSa
        mesuresNsTotal += pac.mesuresNs
        if (pac.progressionMesures != null) progressionsMesures.push(pac.progressionMesures)
      }
    }

    if (autoriserSuivi) {
      const suivi = extraireSuiviSurveillance(s, sigSuivi.date, index)
      if (suivi && suivi.presente) {
        resume.suivi = suivi
        toutesEvaluations.push(...suivi.evaluations)
        evaluationsSuivi.push(...suivi.evaluations)
      }
    }

    if (resume.pac || resume.suivi) parSurveillance[id] = resume
  }

  const dernieres = dedupliquerDernieres(toutesEvaluations)
  const dernieresPac = dedupliquerDernieres(evaluationsPac)
  const dernieresSuivi = dedupliquerDernieres(evaluationsSuivi)

  const resultatsPac = dernieresPac.map(resultatPacEvaluation).filter((v): v is number => typeof v === 'number')
  const progressionsPac = dernieresPac.map(e => e.progression).filter((v): v is number => typeof v === 'number')
  const criteresPac = dernieresPac.map(e => e.scoreCriteres).filter((v): v is number => typeof v === 'number')
  const enDifficultePac = dernieresPac.filter(e =>
    e.conclusion === 'NS'
    || e.suiteDonnee === 'suivi_renforce'
    || (typeof e.progression === 'number' && e.progression < 50),
  ).length

  const scoresSuivi = dernieresSuivi
    .map(e => e.scoreTerrain)
    .filter((v): v is number => typeof v === 'number')

  return {
    evaluations: dernieres,
    parSurveillance,
    pac: {
      presente: evaluationsPac.length > 0 || mesuresSaTotal + mesuresNsTotal > 0,
      evaluations: dernieresPac.length,
      progressionMoyenne: moyenne(progressionsPac),
      scoreCriteresMoyen: moyenne(criteresPac),
      efficacite: moyenne(resultatsPac),
      conclusionsSa: dernieresPac.filter(e => e.conclusion === 'SA').length,
      conclusionsNs: dernieresPac.filter(e => e.conclusion === 'NS').length,
      enDifficulte: enDifficultePac,
      mesuresSa: mesuresSaTotal,
      mesuresNs: mesuresNsTotal,
      progressionMesures: moyenne(progressionsMesures),
    },
    suivi: {
      presente: dernieresSuivi.length > 0,
      evaluations: dernieresSuivi.length,
      conclusionsSa: dernieresSuivi.filter(e => e.conclusion === 'SA').length,
      conclusionsNs: dernieresSuivi.filter(e => e.conclusion === 'NS').length,
      enDifficulte: dernieresSuivi.filter(e => e.conclusion === 'NS').length,
      scoreTerrain: moyenne(scoresSuivi),
    },
  }
}

/** Retrouve l'évaluation la plus récente rattachée à un écart (par id puis référence). */
export function trouverEvaluationEcart(
  impact: ImpactChecklists,
  ecart: { id?: string | null; reference?: string | null } | null | undefined,
): EvaluationChecklistEcart | null {
  if (!ecart) return null
  if (ecart.id) {
    const parId = impact.evaluations.find(e => e.ecartId && e.ecartId === String(ecart.id))
    if (parId) return parId
  }
  if (ecart.reference) {
    const parRef = impact.evaluations.find(e => e.reference === String(ecart.reference))
    if (parRef) return parRef
  }
  return null
}

/**
 * Niveau de risque effectif d'un écart actif :
 *  - une conclusion NS ne peut jamais abaisser le risque (max initial/résiduel) ;
 *  - sinon le risque résiduel évalué remplace le niveau initial (baisse ou hausse).
 */
export function niveauEffectifEcart(
  ecart: { id?: string | null; reference?: string | null; niveau_risque?: string | null } | null | undefined,
  impact: ImpactChecklists,
): NiveauRisque4 | null {
  const initial = normaliserNiveauRisque4(ecart?.niveau_risque)
  const ev = trouverEvaluationEcart(impact, ecart)
  const residuel = ev?.risqueResiduel || null
  if (!residuel) return initial
  if (ev?.conclusion === 'NS') return niveauLePlusGrave(initial, residuel)
  return residuel
}

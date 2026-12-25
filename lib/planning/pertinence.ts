// lib/planning/pertinence.ts
// Briques pures du plan de surveillance annuel :
// - clôture d'un planning (surveillance clôturée + rapport transmis à l'exploitant) ;
// - score de pertinence et justification traçable d'une proposition ;
// - anti-doublon (décisions de refus), fusion des missions proches, plafond annuel.
//
// Aucune dépendance au store : utilisable dans le générateur, les tests et l'UI.

export type PlanningSourceType =
  | 'profil_risque'
  | 'carryover_ecart'
  | 'carryover_pac'
  | 'carryover_surveillance'
  | 'certification_renouvellement'
  | 'homologation_renouvellement'
  | 'suggestion_aerorisq'
  | 'injection'

export interface PlanningSource {
  type: PlanningSourceType
  raison: string
  details?: string[]
}

export type NiveauPertinence = 'haute' | 'moyenne' | 'faible'

export interface PertinencePlanning {
  score: number
  niveau: NiveauPertinence
  justifications: string[]
  impact: string
}

export interface PlanningLikePertinence {
  id?: string
  aerodrome_id: string
  type: string
  date_debut?: string
  date_fin?: string
  statut?: string
  portee?: string[]
  equipe_ids?: string[]
  chef_id?: string
  priorite?: string
  objectifs?: string
  annee_cible?: number
  est_proposition?: boolean
  deleted_at?: string
  surveillance_id?: string
  source?: PlanningSource
  pertinence?: PertinencePlanning
}

export interface SurveillanceLikePertinence {
  id?: string
  planning_id?: string
  statut?: string
}

export interface SignauxPertinence {
  /** Score global du profil de risque (0-100, plus bas = plus risqué). */
  scoreGlobal?: number
  niveauRisque?: string
  ecartsCritiques?: number
  ecartsEleves?: number
  delaisDepasses?: number
  aPacEnRetard?: boolean
  /** Jours de retard de la mission reportée / de l'échéance. */
  joursRetard?: number
  /** Progression moyenne des actions PAC (0-100) issue des checklists signées. */
  progressionPac?: number | null
  /** Nombre de PAC en difficulté (conclusion NS, suivi renforcé ou progression < 50 %). */
  pacEnSouffrance?: number
  /** Confiance d'une suggestion AERORISQ (0-1). */
  confiance?: number
  /** Nombre de jours avant l'échéance réglementaire. */
  joursAvantEcheance?: number
}

export const SOURCE_LABELS: Record<PlanningSourceType, string> = {
  profil_risque: 'Profil de risque',
  carryover_ecart: 'Écarts à suivre',
  carryover_pac: 'PAC à vérifier',
  carryover_surveillance: 'Report mission N',
  certification_renouvellement: 'Renouvellement certification',
  homologation_renouvellement: 'Renouvellement homologation',
  suggestion_aerorisq: 'Suggestion AERORISQ',
  injection: 'Ajout manuel',
}

export const PERTINENCE_LABELS: Record<NiveauPertinence, string> = {
  haute: 'Pertinence haute',
  moyenne: 'Pertinence moyenne',
  faible: 'Pertinence faible',
}

/**
 * Un planning est clôturé (exécuté) lorsque la surveillance liée est clôturée
 * et que son rapport a été transmis à l'exploitant (`transmise` / `archivee`).
 * Sans surveillance liée (données historiques), on retombe sur le statut
 * propre `realisee`. Un planning annulé n'est jamais considéré comme clôturé.
 */
export function estPlanningCloture(
  planning: PlanningLikePertinence,
  surveillances: SurveillanceLikePertinence[] = [],
): boolean {
  if (planning.statut === 'annulee') return false
  const liee = surveillances.find((s) =>
    (!!planning.surveillance_id && s.id === planning.surveillance_id)
    || (!!planning.id && s.planning_id === planning.id),
  )
  if (liee) return liee.statut === 'transmise' || liee.statut === 'archivee'
  return planning.statut === 'realisee'
}

/** Planning encore ouvert (planifié, en cours ou en retard) et non supprimé. */
export function estPlanningOuvert(planning: PlanningLikePertinence): boolean {
  if (planning.deleted_at || planning.est_proposition) return false
  if (planning.statut === 'annulee' || planning.statut === 'realisee') return false
  return true
}

export function intervallesSeChevauchent(
  a: { date_debut?: string; date_fin?: string },
  b: { date_debut?: string; date_fin?: string },
): boolean {
  const aDebut = a.date_debut ? new Date(a.date_debut).getTime() : NaN
  const aFin = a.date_fin ? new Date(a.date_fin).getTime() : aDebut
  const bDebut = b.date_debut ? new Date(b.date_debut).getTime() : NaN
  const bFin = b.date_fin ? new Date(b.date_fin).getTime() : bDebut
  if ([aDebut, aFin, bDebut, bFin].some(Number.isNaN)) return false
  return aDebut <= bFin && bDebut <= aFin
}

export function scoreVersNiveau(score: number): NiveauPertinence {
  if (score >= 75) return 'haute'
  if (score >= 50) return 'moyenne'
  return 'faible'
}

/**
 * Calcule un score de pertinence 0-100 et sa justification traçable.
 * Le score combine la source, la gravité des signaux de sécurité et l'échéance.
 */
export function calculerPertinence(
  source: PlanningSource,
  signaux: SignauxPertinence = {},
): PertinencePlanning {
  const justifications: string[] = []
  let score = 45
  let impact = 'Surveillance de routine inscrite au plan annuel.'

  switch (source.type) {
    case 'certification_renouvellement': {
      score = 95
      impact = 'Risque de non-conformité réglementaire si le renouvellement n’est pas instruit avant expiration.'
      justifications.push(source.raison || 'Certification à renouveler')
      if (typeof signaux.joursAvantEcheance === 'number') {
        justifications.push(`Échéance dans ${Math.max(0, signaux.joursAvantEcheance)} jour(s)`)
        if (signaux.joursAvantEcheance <= 90) score = 100
      }
      break
    }
    case 'homologation_renouvellement': {
      score = 90
      impact = 'Risque de suspension ou d’expiration de l’homologation si le renouvellement n’est pas instruit.'
      justifications.push(source.raison || 'Homologation à renouveler')
      if (typeof signaux.joursAvantEcheance === 'number') {
        justifications.push(`Échéance dans ${Math.max(0, signaux.joursAvantEcheance)} jour(s)`)
        if (signaux.joursAvantEcheance <= 90) score = 98
      }
      break
    }
    case 'carryover_surveillance': {
      score = 72
      impact = 'Mission de l’année N non clôturée : elle doit être reportée pour ne pas laisser un risque sans surveillance.'
      justifications.push(source.raison || 'Mission N non clôturée')
      if (signaux.joursRetard && signaux.joursRetard > 0) {
        score += Math.min(18, Math.round(signaux.joursRetard / 10))
        justifications.push(`Mission en retard de ${signaux.joursRetard} jour(s)`)
      }
      break
    }
    case 'carryover_ecart': {
      score = 58
      impact = 'Des écarts non soldés restent ouverts sans vérification sur site : risque de persistance de la non-conformité.'
      const critiques = signaux.ecartsCritiques || 0
      const eleves = signaux.ecartsEleves || 0
      score += Math.min(35, critiques * 18 + eleves * 8)
      if (critiques > 0) justifications.push(`${critiques} écart(s) critique(s) à suivre`)
      if (eleves > 0) justifications.push(`${eleves} écart(s) de niveau élevé à suivre`)
      if (signaux.delaisDepasses) {
        score += Math.min(10, signaux.delaisDepasses * 4)
        justifications.push(`${signaux.delaisDepasses} délai(s) dépassé(s)`)
      }
      justifications.push(source.raison)
      break
    }
    case 'carryover_pac': {
      score = 62
      impact = 'Des plans d’actions correctives ne sont pas soldés ou vérifiés : risque de mesures non efficaces.'
      score += Math.min(25, (signaux.ecartsCritiques || 0) * 12 + (signaux.ecartsEleves || 0) * 6)
      if (signaux.aPacEnRetard) {
        score += 8
        justifications.push('Au moins un PAC est en retard')
      }
      const souffrance = signaux.pacEnSouffrance || 0
      if (souffrance > 0) {
        score += Math.min(16, souffrance * 8)
        justifications.push(`${souffrance} PAC en difficulté (non satisfait, suivi renforcé ou progression faible)`)
      }
      if (typeof signaux.progressionPac === 'number') {
        if (signaux.progressionPac < 50) {
          score += 8
          justifications.push(`Progression PAC faible (${Math.round(signaux.progressionPac)} %)`)
        } else if (signaux.progressionPac >= 80) {
          score -= 5
          justifications.push(`Progression PAC élevée (${Math.round(signaux.progressionPac)} %)`)
        }
      }
      justifications.push(source.raison)
      break
    }
    case 'suggestion_aerorisq': {
      score = 52 + Math.round((signaux.confiance ?? 0.5) * 30)
      impact = 'Opportunité de surveillance prioritaire proposée par AERORISQ.'
      justifications.push(source.raison || 'Suggestion AERORISQ en attente')
      if (typeof signaux.confiance === 'number') {
        justifications.push(`Confiance AERORISQ : ${Math.round(signaux.confiance * 100)} %`)
      }
      break
    }
    case 'profil_risque':
    default: {
      const s = signaux.scoreGlobal
      if (typeof s === 'number') {
        score = s < 30 ? 88 : s < 50 ? 76 : s < 70 ? 60 : 42
        justifications.push(`Score de risque ${s}/100 (${signaux.niveauRisque || 'non évalué'})`)
      }
      if ((signaux.ecartsCritiques || 0) > 0) {
        score += 8
        justifications.push(`${signaux.ecartsCritiques} écart(s) critique(s) actif(s)`)
      }
      if ((signaux.delaisDepasses || 0) > 0) {
        score += 4
        justifications.push(`${signaux.delaisDepasses} délai(s) dépassé(s)`)
      }
      if ((signaux.pacEnSouffrance || 0) > 0) {
        score += Math.min(10, (signaux.pacEnSouffrance || 0) * 5)
        justifications.push(`${signaux.pacEnSouffrance} PAC en difficulté`)
      }
      justifications.push(source.raison)
      impact = 'Défaillance potentielle non détectée si l’aérodrome n’est pas surveillé dans l’année.'
      break
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)))
  const niveau = scoreVersNiveau(score)
  return {
    score,
    niveau,
    justifications: justifications.filter(Boolean),
    impact,
  }
}

/**
 * Empreinte d'une proposition pour l'anti-doublon (notamment les refus
 * conservés d'une génération à l'autre) : année + aérodrome + type + source.
 */
export function signatureProposition(p: PlanningLikePertinence): string {
  const sourceType = p.source?.type || 'injection'
  const annee = p.annee_cible
    ?? (p.date_debut && !Number.isNaN(new Date(p.date_debut).getTime())
      ? new Date(p.date_debut).getFullYear()
      : '')
  return [annee, p.aerodrome_id, p.type, sourceType].join('|')
}

function fusionnerPortee(a?: string[], b?: string[]): string[] {
  return Array.from(new Set([...(a || []), ...(b || [])]))
}

/**
 * Fusionne les propositions d'un même aérodrome qui portent sur le même type
 * de mission et dont les fenêtres se chevauchent ou sont proches
 * (≤ `fenetreJours`). Une seule mission multi-domaines remplace alors la
 * multiplication de lignes quasi identiques.
 */
export function fusionnerPropositions<T extends PlanningLikePertinence>(
  propositions: T[],
  fenetreJours = 45,
): T[] {
  const fenetreMs = Math.max(0, fenetreJours) * 24 * 60 * 60 * 1000
  const triees = [...propositions].sort((a, b) => {
    const pA = a.pertinence?.score ?? 0
    const pB = b.pertinence?.score ?? 0
    if (pB !== pA) return pB - pA
    return new Date(a.date_debut || 0).getTime() - new Date(b.date_debut || 0).getTime()
  })
  const resultat: T[] = []
  for (const prop of triees) {
    const debut = new Date(prop.date_debut || 0).getTime()
    const fin = new Date(prop.date_fin || prop.date_debut || 0).getTime()
    const cible = resultat.find((r) => {
      if (r.aerodrome_id !== prop.aerodrome_id || r.type !== prop.type) return false
      // Ne jamais fusionner entre elles les occurrences volontairement
      // périodiques (fréquence annuelle) ni deux échéances réglementaires.
      const sourceR = r.source?.type
      const sourceP = prop.source?.type
      if (sourceR === sourceP && sourceR && ['profil_risque', 'certification_renouvellement', 'homologation_renouvellement'].includes(sourceR)) {
        return false
      }
      const rDebut = new Date(r.date_debut || 0).getTime()
      const rFin = new Date(r.date_fin || r.date_debut || 0).getTime()
      if ([debut, fin, rDebut, rFin].some(Number.isNaN)) return false
      const chevauche = debut <= rFin && rDebut <= fin
      const ecart = Math.min(Math.abs(debut - rFin), Math.abs(rDebut - fin))
      return chevauche || ecart <= fenetreMs
    })
    if (!cible) {
      resultat.push({ ...prop, portee: [...(prop.portee || [])] })
      continue
    }
    cible.portee = fusionnerPortee(cible.portee, prop.portee)
    cible.equipe_ids = (cible.equipe_ids && cible.equipe_ids.length > 0)
      ? cible.equipe_ids
      : [...(prop.equipe_ids || [])]
    cible.chef_id = cible.chef_id || prop.chef_id || ''
    const debutCible = new Date(cible.date_debut || 0).getTime()
    const finCible = new Date(cible.date_fin || cible.date_debut || 0).getTime()
    if (!Number.isNaN(debut) && (Number.isNaN(debutCible) || debut < debutCible)) cible.date_debut = prop.date_debut
    if (!Number.isNaN(fin) && (Number.isNaN(finCible) || fin > finCible)) cible.date_fin = prop.date_fin
    const sourceCible: PlanningSource = cible.source || { type: 'injection', raison: '' }
    const sourceProp: PlanningSource = prop.source || { type: 'injection', raison: '' }
    const details = Array.from(new Set([...(sourceCible.details || []), ...(sourceProp.details || [])]))
    cible.source = {
      type: sourceCible.type,
      raison: sourceCible.raison || sourceProp.raison,
      details,
    }
    const justifs = Array.from(new Set([
      ...(cible.pertinence?.justifications || []),
      ...(prop.pertinence?.justifications || []),
    ]))
    const scoreMax = Math.max(cible.pertinence?.score ?? 0, prop.pertinence?.score ?? 0)
    cible.pertinence = {
      score: scoreMax,
      niveau: scoreVersNiveau(scoreMax),
      justifications: justifs,
      impact: cible.pertinence?.impact || prop.pertinence?.impact || '',
    }
    const raisons = [cible.source?.raison, sourceProp.raison].filter((r): r is string => !!r && r !== cible.source?.raison)
    if (raisons.length > 0 && cible.objectifs) {
      cible.objectifs = `${cible.objectifs}\n[FUSION] ${raisons[0]}`
    }
  }
  return resultat
}

/**
 * Plafonne le nombre de nouvelles propositions par aérodrome et par exercice.
 * Les propositions les plus pertinentes sont conservées ; les autres sont
 * écartées (elles resteront visibles via les écarts/PAC et le risque).
 */
export function plafonnerPropositions<T extends PlanningLikePertinence>(
  propositions: T[],
  maxParAerodrome: number,
  dejaPlanifieesParAerodrome: Record<string, number> = {},
): T[] {
  const plafond = Math.max(0, Math.round(maxParAerodrome))
  const parAerodrome = new Map<string, T[]>()
  for (const p of propositions) {
    const liste = parAerodrome.get(p.aerodrome_id) || []
    liste.push(p)
    parAerodrome.set(p.aerodrome_id, liste)
  }
  const retenues: T[] = []
  for (const [aerodromeId, liste] of parAerodrome.entries()) {
    const deja = Math.max(0, dejaPlanifieesParAerodrome[aerodromeId] || 0)
    const place = Math.max(0, plafond - deja)
    const triees = [...liste].sort((a, b) => {
      const pA = a.pertinence?.score ?? 0
      const pB = b.pertinence?.score ?? 0
      if (pB !== pA) return pB - pA
      return new Date(a.date_debut || 0).getTime() - new Date(b.date_debut || 0).getTime()
    })
    retenues.push(...triees.slice(0, place))
  }
  return retenues
}

/** Retire les propositions déjà refusées (même signature) pour éviter leur régénération. */
export function exclurePropositionsRejetees<T extends PlanningLikePertinence>(
  propositions: T[],
  rejets: PlanningLikePertinence[] = [],
): T[] {
  if (!rejets.length) return propositions
  const signatures = new Set(rejets.map(signatureProposition))
  return propositions.filter((p) => !signatures.has(signatureProposition(p)))
}

export function compterMissionsExistantes(
  plannings: PlanningLikePertinence[],
  annee: number,
  surveillances: SurveillanceLikePertinence[] = [],
): Record<string, number> {
  const compteur: Record<string, number> = {}
  for (const p of plannings) {
    if (p.deleted_at || p.est_proposition || p.statut === 'annulee') continue
    const anneeMission = p.date_debut && !Number.isNaN(new Date(p.date_debut).getTime())
      ? new Date(p.date_debut).getFullYear()
      : p.annee_cible
    if (anneeMission !== annee) continue
    // Toute mission déjà inscrite à l'exercice cible (planifiée, en cours,
    // réalisée ou en retard) consomme une place du plafond annuel.
    compteur[p.aerodrome_id] = (compteur[p.aerodrome_id] || 0) + 1
  }
  return compteur
}

/**
 * Missions de l'exercice N encore ouvertes (ou dont la surveillance liée n'est
 * pas clôturée) et qui doivent être reportées sur N+1.
 */
export function missionsACarryOver<T extends PlanningLikePertinence>(
  plannings: T[],
  anneeCible: number,
  surveillances: SurveillanceLikePertinence[] = [],
): T[] {
  return plannings.filter((p) => {
    if (p.deleted_at || p.est_proposition || p.statut === 'annulee') return false
    if (estPlanningCloture(p, surveillances)) return false
    const anneeMission = p.date_debut && !Number.isNaN(new Date(p.date_debut).getTime())
      ? new Date(p.date_debut).getFullYear()
      : p.annee_cible
    if (anneeMission === undefined || anneeMission >= anneeCible) return false
    // Une mission terminée sans surveillance transmise n'est pas clôturée :
    // elle reste ouverte et doit être reportée.
    return p.statut === 'planifiee' || p.statut === 'en_cours' || p.statut === 'en_retard'
      || p.statut === 'realisee'
  })
}

/** Conflits par chevauchement de dates réelles (toutes années confondues). */
export function conflitsDatesReelles<T extends PlanningLikePertinence>(
  proposition: PlanningLikePertinence,
  missions: T[],
  surveillances: SurveillanceLikePertinence[] = [],
): T[] {
  return missions.filter((m) => {
    if (m.id === proposition.id || m.deleted_at || m.est_proposition || m.statut === 'annulee') return false
    if (m.aerodrome_id !== proposition.aerodrome_id) return false
    if (estPlanningCloture(m, surveillances)) return false
    return intervallesSeChevauchent(proposition, m)
  })
}

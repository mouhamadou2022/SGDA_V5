// lib/usoap/ei/moteur.ts
// Moteur EI déterministe et pur (testable sans base ni IA).
// Formule officielle : EI = (PQ satisfaisantes / PQ applicables) × 100.

import {
  EC_CODES,
  FORMULE_EI_VERSION,
  type EcCode,
  type StatutInterne,
  type StatutOfficiel,
} from '@/lib/usoap/constantes'

export interface PqPopulation {
  pq_id: string
  numero?: string | null
  ec_code: string
  ppq: boolean
}

export interface ResultatOfficielPq {
  pq_id: string
  statut_officiel: StatutOfficiel | string
  date_resultat?: string | null
  valide_le?: string | null
  created_at?: string | null
  mission_id?: string | null
}

export interface EvaluationInternePq {
  pq_id: string
  statut_interne?: StatutInterne | string | null
  statut_interne_valide?: StatutInterne | string | null
  etat_cycle_vie?: string | null
  a_reviser?: boolean | null
  justification?: string | null
}

export interface ComposantesEi {
  disponible: boolean
  nb_total: number
  nb_satisfaisantes: number
  nb_non_satisfaisantes: number
  nb_non_applicables: number
  nb_non_evaluees: number
  nb_applicables: number
  valeur: number | null
  taux_couverture: number | null
}

export interface SnapshotEiCalcule {
  type_ei: 'officiel' | 'interne'
  portee: 'domaine' | 'ec' | 'ppq'
  ec_code: EcCode | null
  ppq_only: boolean
  portee_calcul: 'mission' | 'cumul_cycle' | 'edition'
  nb_satisfaisantes: number
  nb_non_satisfaisantes: number
  nb_non_applicables: number
  nb_non_evaluees: number
  nb_applicables: number
  valeur: number | null
  taux_couverture: number | null
  formule_version: string
  disponible: boolean
  details: {
    population: number
    pq_satisfaisantes: string[]
    pq_non_satisfaisantes: string[]
    pq_non_evaluees: string[]
    pq_non_applicables: string[]
    pq_ids: string[]
    [cle: string]: unknown
  }
}

function arrondir(valeur: number): number {
  return Math.round(valeur * 100) / 100
}

function calculerComposantes(
  population: PqPopulation[],
  statuts: Map<string, string | null>,
  type: 'officiel' | 'interne',
): ComposantesEi {
  let satisfaisantes = 0
  let nonSatisfaisantes = 0
  let nonApplicables = 0
  let nonEvaluees = 0
  let nbResultats = 0

  for (const pq of population) {
    const statut = statuts.get(pq.pq_id) ?? null
    if (statut) nbResultats += 1
    if (type === 'officiel') {
      if (statut === 'non_applicable') {
        nonApplicables += 1
      } else if (statut === 'satisfaisant') {
        satisfaisantes += 1
      } else if (statut === 'non_satisfaisant') {
        nonSatisfaisantes += 1
      } else {
        nonEvaluees += 1
      }
    } else {
      if (statut === 'na') {
        nonApplicables += 1
      } else if (statut === 'satisfaisant') {
        satisfaisantes += 1
      } else if (statut === 'non_satisfaisant') {
        nonSatisfaisantes += 1
      } else {
        nonEvaluees += 1
      }
    }
  }

  const applicables = population.length - nonApplicables
  const evalues = satisfaisantes + nonSatisfaisantes
  const disponible = type === 'officiel' ? nbResultats > 0 : evalues > 0
  // Pour l'EI officiel, la présence d'au moins un résultat officiel validé rend
  // le calcul disponible ; pour l'interne, il faut au moins une évaluation validée.
  const valeur = disponible && applicables > 0 ? arrondir((satisfaisantes / applicables) * 100) : null
  const tauxCouverture = applicables > 0
    ? arrondir((evalues / applicables) * 100)
    : null

  return {
    disponible,
    nb_total: population.length,
    nb_satisfaisantes: satisfaisantes,
    nb_non_satisfaisantes: nonSatisfaisantes,
    nb_non_applicables: nonApplicables,
    nb_non_evaluees: nonEvaluees,
    nb_applicables: applicables,
    valeur,
    taux_couverture: tauxCouverture,
  }
}

/**
 * EI officiel : uniquement les résultats officiels OACI validés (dernier résultat
 * actif par PQ pour le cumul cycle, ou résultats de la mission pour un calcul mission).
 */
export function calculerEiOfficiel(
  population: PqPopulation[],
  resultatsParPq: Map<string, ResultatOfficielPq | string>,
): ComposantesEi {
  const statuts = new Map<string, string | null>()
  for (const pq of population) {
    const r = resultatsParPq.get(pq.pq_id)
    if (!r) continue
    statuts.set(pq.pq_id, typeof r === 'string' ? r : r.statut_officiel)
  }
  return calculerComposantes(population, statuts, 'officiel')
}

/**
 * EI interne estimé : uniquement les évaluations internes validées. Une
 * évaluation `a_reviser` conserve son dernier statut validé jusqu'à revalidation.
 */
export function calculerEiInterne(
  population: PqPopulation[],
  evaluationsParPq: Map<string, EvaluationInternePq>,
): ComposantesEi {
  const statuts = new Map<string, string | null>()
  for (const pq of population) {
    const e = evaluationsParPq.get(pq.pq_id)
    if (!e) continue
    const etat = e.etat_cycle_vie || ''
    const valide = (etat === 'valide' || etat === 'a_reviser') && !!e.statut_interne_valide
    if (!valide) continue
    if (e.statut_interne_valide === 'na' && !String(e.justification || '').trim()) continue
    statuts.set(pq.pq_id, e.statut_interne_valide || null)
  }
  return calculerComposantes(population, statuts, 'interne')
}

export function filtrerPopulation(
  population: PqPopulation[],
  filtre: { ec?: string | null; ppq_only?: boolean },
): PqPopulation[] {
  return population.filter(pq => {
    if (filtre.ec && pq.ec_code !== filtre.ec) return false
    if (filtre.ppq_only && !pq.ppq) return false
    return true
  })
}

function detailsSnapshot(
  population: PqPopulation[],
  statuts: Map<string, string | null>,
  type: 'officiel' | 'interne',
): SnapshotEiCalcule['details'] {
  const pq_satisfaisantes: string[] = []
  const pq_non_satisfaisantes: string[] = []
  const pq_non_evaluees: string[] = []
  const pq_non_applicables: string[] = []
  for (const pq of population) {
    const statut = statuts.get(pq.pq_id) ?? null
    if (type === 'officiel') {
      if (statut === 'non_applicable') pq_non_applicables.push(pq.pq_id)
      else if (statut === 'satisfaisant') pq_satisfaisantes.push(pq.pq_id)
      else if (statut === 'non_satisfaisant') pq_non_satisfaisantes.push(pq.pq_id)
      else pq_non_evaluees.push(pq.pq_id)
    } else {
      if (statut === 'na') pq_non_applicables.push(pq.pq_id)
      else if (statut === 'satisfaisant') pq_satisfaisantes.push(pq.pq_id)
      else if (statut === 'non_satisfaisant') pq_non_satisfaisantes.push(pq.pq_id)
      else pq_non_evaluees.push(pq.pq_id)
    }
  }
  return {
    population: population.length,
    pq_satisfaisantes,
    pq_non_satisfaisantes,
    pq_non_evaluees,
    pq_non_applicables,
    pq_ids: population.map(p => p.pq_id),
  }
}

function versSnapshot(
  composantes: ComposantesEi,
  type: 'officiel' | 'interne',
  portee: 'domaine' | 'ec' | 'ppq',
  ecCode: EcCode | null,
  ppqOnly: boolean,
  porteeCalcul: 'mission' | 'cumul_cycle' | 'edition',
  population: PqPopulation[],
  statuts: Map<string, string | null>,
): SnapshotEiCalcule {
  return {
    type_ei: type,
    portee,
    ec_code: ecCode,
    ppq_only: ppqOnly,
    portee_calcul: porteeCalcul,
    nb_satisfaisantes: composantes.nb_satisfaisantes,
    nb_non_satisfaisantes: composantes.nb_non_satisfaisantes,
    nb_non_applicables: composantes.nb_non_applicables,
    nb_non_evaluees: composantes.nb_non_evaluees,
    nb_applicables: composantes.nb_applicables,
    valeur: composantes.valeur,
    taux_couverture: composantes.taux_couverture,
    formule_version: FORMULE_EI_VERSION,
    disponible: composantes.disponible,
    details: detailsSnapshot(population, statuts, type),
  }
}

function statutsOfficiels(resultatsParPq: Map<string, ResultatOfficielPq | string>): Map<string, string | null> {
  const m = new Map<string, string | null>()
  for (const [pqId, r] of resultatsParPq) {
    m.set(pqId, typeof r === 'string' ? r : r.statut_officiel)
  }
  return m
}

function statutsInternes(evaluationsParPq: Map<string, EvaluationInternePq>): Map<string, string | null> {
  const m = new Map<string, string | null>()
  for (const [pqId, e] of evaluationsParPq) {
    const etat = e.etat_cycle_vie || ''
    const valide = (etat === 'valide' || etat === 'a_reviser') && !!e.statut_interne_valide
    if (!valide) continue
    if (e.statut_interne_valide === 'na' && !String(e.justification || '').trim()) continue
    m.set(pqId, e.statut_interne_valide || null)
  }
  return m
}

/**
 * Calcule l'ensemble des snapshots EI (domaine, 8 EC, PPQ) pour un type donné.
 */
export function calculerTousSnapshotsEi(params: {
  type: 'officiel' | 'interne'
  portee_calcul: 'mission' | 'cumul_cycle' | 'edition'
  population: PqPopulation[]
  resultats_officiels?: Map<string, ResultatOfficielPq | string>
  evaluations_internes?: Map<string, EvaluationInternePq>
}): SnapshotEiCalcule[] {
  const { type, portee_calcul, population } = params
  const statuts = type === 'officiel'
    ? statutsOfficiels(params.resultats_officiels ?? new Map())
    : statutsInternes(params.evaluations_internes ?? new Map())

  const calculer = (pop: PqPopulation[]) => {
    const comp = calculerComposantes(pop, statuts, type)
    return { comp, snap: versSnapshot(comp, type, 'domaine', null, false, portee_calcul, pop, statuts) }
  }

  const snapshots: SnapshotEiCalcule[] = []
  const global = calculer(population)
  snapshots.push({ ...global.snap, portee: 'domaine', ec_code: null, ppq_only: false })

  for (const ec of EC_CODES) {
    const pop = filtrerPopulation(population, { ec })
    const comp = calculerComposantes(pop, statuts, type)
    snapshots.push(versSnapshot(comp, type, 'ec', ec, false, portee_calcul, pop, statuts))
  }

  const popPpq = filtrerPopulation(population, { ppq_only: true })
  const compPpq = calculerComposantes(popPpq, statuts, type)
  snapshots.push(versSnapshot(compPpq, type, 'ppq', null, true, portee_calcul, popPpq, statuts))

  return snapshots
}

/**
 * Variation entre deux snapshots comparables (mêmes type, portée, EC/PPQ, édition).
 * Retourne null si l'un des snapshots n'a pas de valeur ou n'est pas comparable.
 */
export function variationEi(
  precedent: { valeur: number | null } | null | undefined,
  courant: { valeur: number | null } | null | undefined,
): { points: number | null; relative_pct: number | null } {
  if (!precedent || !courant || precedent.valeur === null || courant.valeur === null) {
    return { points: null, relative_pct: null }
  }
  const points = arrondir(courant.valeur - precedent.valeur)
  const relative = precedent.valeur > 0
    ? arrondir(((courant.valeur - precedent.valeur) / precedent.valeur) * 100)
    : null
  return { points, relative_pct: relative }
}

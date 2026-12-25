// lib/checklists/reglesEvaluation.ts
// Règles métier d'évaluation communes aux checklists PAC et Suivi des écarts.
// Fonctions pures, partagées par l'UI, la signature et les tests.

import { getOACICellForLevel, OACI_PAR_NIVEAU } from '@/lib/risque/coherence'
import { normaliserNiveauRisque, type NiveauRisqueCouleur } from '@/lib/risque/couleurs'

export type NiveauRisque4 = NiveauRisqueCouleur

export const ORDRE_NIVEAUX_RISQUE: NiveauRisque4[] = ['faible', 'moyen', 'eleve', 'critique']

export const CRITERES_PAC: Array<{ key: string; label: string }> = [
  { key: 'realisation', label: 'Réalisation' },
  { key: 'conformitePAC', label: 'Conformité au PAC' },
  { key: 'efficacite', label: 'Efficacité' },
  { key: 'perennite', label: 'Pérennité' },
  { key: 'preuves', label: 'Preuves' },
  { key: 'effetsSecondaires', label: 'Effets secondaires' },
]

export const CRITERES_CRITICITE_SUIVI: Array<{ key: string; label: string }> = [
  { key: 'defenses_existantes', label: 'Défenses existantes' },
  { key: 'facteurs_aggravants', label: 'Facteurs aggravants' },
  { key: 'recurrence', label: 'Récurrence' },
  { key: 'impact_operationnel', label: 'Impact opérationnel' },
  { key: 'delai_correction', label: 'Délai de correction' },
]

export interface DiagnosticRegles {
  observationManquante: boolean
  preuveManquante: boolean
  conclusionManquante: boolean
  criteresManquants: string[]
  messages: string[]
}

function aObservation(item: any): boolean {
  return !!((item?.observation || '').trim() || (item?.observation_stylus_data || '').trim()
    || (item?.commentaire || '').trim() || (item?.commentaire_stylus_data || '').trim())
}

function aPreuves(item: any): boolean {
  return Array.isArray(item?.preuves) && item.preuves.length > 0
}

export function diagnostiquerItemPac(item: any): DiagnosticRegles {
  const resultat = String(item?.resultat || '').trim().toUpperCase()
  const diagnostic: DiagnosticRegles = {
    observationManquante: false,
    preuveManquante: false,
    conclusionManquante: false,
    criteresManquants: [],
    messages: [],
  }
  if (!resultat) return diagnostic

  // Mesure d'atténuation : conclusion SA/NS obligatoire pour chaque mesure.
  if (item?.type === 'mesure_atténuation' && item?.conclusion !== 'SA' && item?.conclusion !== 'NS') {
    diagnostic.conclusionManquante = true
    diagnostic.messages.push('Conclusion SA/NS obligatoire pour cette mesure d’atténuation.')
  }

  // Observation obligatoire dans tous les cas (SA, NS, NV).
  if (!aObservation(item)) {
    diagnostic.observationManquante = true
    diagnostic.messages.push('Observation obligatoire : renseignez la colonne Observations.')
  }

  // Réalisé (SA) ou En cours (NV) : preuve obligatoire + tous les critères.
  if (resultat === 'SA' || resultat === 'NV') {
    if (!aPreuves(item)) {
      diagnostic.preuveManquante = true
      diagnostic.messages.push('Preuve obligatoire pour un état Réalisé ou En cours.')
    }
    const criteres = item?.evaluation_action || {}
    const manquants = CRITERES_PAC
      .filter(c => criteres[c.key] !== true && criteres[c.key] !== false)
      .map(c => c.label)
    if (manquants.length > 0) {
      diagnostic.criteresManquants = manquants
      diagnostic.messages.push(`Critères à évaluer (Oui/Non) : ${manquants.join(', ')}.`)
    }
  }
  return diagnostic
}

export function diagnostiquerItemSuivi(item: any): DiagnosticRegles {
  const diagnostic: DiagnosticRegles = {
    observationManquante: false,
    preuveManquante: false,
    conclusionManquante: false,
    criteresManquants: [],
    messages: [],
  }
  const conclusion = String(item?.conclusion || '').trim().toUpperCase()
  const statutMesure = String(item?.statut_mesure || 'aucune').toLowerCase()
  const etatActif = statutMesure === 'en_cours' || statutMesure === 'realisee'

  if (!conclusion && statutMesure === 'aucune') return diagnostic

  // Observation obligatoire dans tous les cas.
  if (!aObservation(item)) {
    diagnostic.observationManquante = true
    diagnostic.messages.push('Observation obligatoire : renseignez la colonne Observations.')
  }

  // Même principe que PAC : mesure en cours/réalisée ou conclusion satisfaisante
  // → preuve obligatoire.
  if (etatActif || conclusion === 'SA') {
    if (!aPreuves(item)) {
      diagnostic.preuveManquante = true
      diagnostic.messages.push('Preuve obligatoire pour une mesure en cours/réalisée ou une conclusion SA.')
    }
  }

  // Critères de criticité obligatoires quand l'évaluation est engagée.
  if (conclusion || etatActif) {
    const criticite = item?.criticite || {}
    const manquants = CRITERES_CRITICITE_SUIVI
      .filter(c => {
        const valeur = criticite[c.key]?.valeur
        return valeur !== true && valeur !== false
      })
      .map(c => c.label)
    if (manquants.length > 0) {
      diagnostic.criteresManquants = manquants
      diagnostic.messages.push(`Critères à évaluer (Oui/Non) : ${manquants.join(', ')}.`)
    }
  }

  return diagnostic
}

function niveauDepuisValeur(valeur: unknown): NiveauRisque4 | null {
  return normaliserNiveauRisque(typeof valeur === 'string' ? valeur : null)
}

export function proposerCellulePourNiveau(niveau: string | null | undefined): string | null {
  return getOACICellForLevel(niveau)
}

export interface PropositionRisqueResiduel {
  niveau: NiveauRisque4
  cellule: string
  justification: string
}

/**
 * Proposition de risque résiduel PAC tenant compte de l'état de l'action
 * (réalisé / en cours / non réalisé) et du score des critères d'évaluation.
 * L'inspecteur reste libre d'ajuster le niveau et l'indice OACI proposé.
 */
export function proposerRisqueResiduelPac(entree: {
  niveauInitial?: string | null
  resultat?: string | null
  scoreCriteres?: number | null
}): PropositionRisqueResiduel {
  const initial = niveauDepuisValeur(entree.niveauInitial) || 'moyen'
  const resultat = String(entree.resultat || '').trim().toUpperCase()
  const score = Number.isFinite(Number(entree.scoreCriteres)) ? Number(entree.scoreCriteres) : 0

  let pas = 0
  if (resultat === 'NV') pas = score >= 75 ? 1 : 0
  else if (resultat === 'SA') pas = score >= 75 ? 2 : score >= 50 ? 1 : 0

  const indexInitial = ORDRE_NIVEAUX_RISQUE.indexOf(initial)
  const indexPropose = Math.max(0, Math.min(ORDRE_NIVEAUX_RISQUE.length - 1, indexInitial - pas))
  const niveau = ORDRE_NIVEAUX_RISQUE[indexPropose]
  const cellule = OACI_PAR_NIVEAU[niveau]

  const etatLabel = resultat === 'SA' ? 'action réalisée' : resultat === 'NV' ? 'action en cours' : resultat === 'NS' ? 'action non réalisée' : 'action non évaluée'
  const justification = resultat === 'SA' || resultat === 'NV'
    ? `Proposition basée sur ${etatLabel} et un score de critères de ${Math.round(score)} %.`
    : `Proposition basée sur ${etatLabel} : le risque initial est maintenu.`

  return { niveau, cellule, justification }
}

export type VerdictImpactMesures = 'reduction' | 'reduction_partielle' | 'aggravation' | 'indetermine'

export interface ImpactMesuresRisque {
  verdict: VerdictImpactMesures
  message: string
}

/**
 * AERORISQ — Impact de la mise en œuvre des mesures d'atténuation sur le
 * risque de l'écart (réduction / aggravation). Les mesures ne portent pas
 * elles-mêmes de risque résiduel : c'est l'écart qui est réévalué.
 */
export function analyserImpactMesuresSurRisque(entree: {
  niveauInitial?: string | null
  mesures: Array<{ resultat?: string | null; conclusion?: string | null }>
}): ImpactMesuresRisque {
  const mesures = entree.mesures || []
  if (mesures.length === 0) {
    return { verdict: 'indetermine', message: 'Aucune mesure d’atténuation à évaluer pour cet écart.' }
  }
  const conclusionNS = mesures.filter(m => m.conclusion === 'NS' || String(m.resultat || '').toUpperCase() === 'NS').length
  const conclusionSA = mesures.filter(m => m.conclusion === 'SA' || String(m.resultat || '').toUpperCase() === 'SA').length
  const enCours = mesures.filter(m => String(m.resultat || '').toUpperCase() === 'NV').length

  if (conclusionNS > 0) {
    return {
      verdict: 'aggravation',
      message: `${conclusionNS} mesure(s) non satisfaisante(s) : le risque de l’écart n’est pas réduit, une aggravation reste possible.`,
    }
  }
  if (conclusionSA === mesures.length && enCours === 0) {
    return {
      verdict: 'reduction',
      message: `Les ${mesures.length} mesure(s) sont satisfaisantes : la mise en œuvre contribue à réduire le risque de l’écart.`,
    }
  }
  if (conclusionSA > 0 && enCours > 0) {
    return {
      verdict: 'reduction_partielle',
      message: `${conclusionSA} mesure(s) satisfaisante(s) et ${enCours} en cours : réduction partielle du risque, à confirmer.`,
    }
  }
  return {
    verdict: 'indetermine',
    message: 'Impact sur le risque non déterminé : concluez les mesures d’atténuation (SA/NS).',
  }
}

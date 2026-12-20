// lib/ia/skills/resolution.ts
// Résolveur déterministe des Skills (pur, sans réseau ni LLM).
//
// Architecture extensible : le résolveur ne fait QUE filtrer (tâche,
// confidentialité), déléguer le score à une `StrategieSelectionSkills`,
// trier et plafonner. La stratégie L0 (`STRATEGIE_DECLENCHEURS`) repose sur les
// déclencheurs ; une stratégie contextuelle plus avancée pourra être injectée
// plus tard sans réécrire le résolveur.
//
// Limite configurable : explicite (`contexte.limite`), sinon dérivée de la
// complexité de la tâche (`contexte.complexite` ou l'intention), bornée à
// MAX_SKILLS_ABSOLU.

import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import type { IntentionOrchestrateur } from '@/lib/ia/orchestrateur/typesTaches'
import {
  COMPLEXITE_PAR_INTENTION,
  LIMITES_SKILLS_DEFAUT,
  MAX_SKILLS_ABSOLU,
  confidentialiteCompatible,
} from './constantes'
import { normaliserTexteSkill } from './validation'
import type {
  CandidatSkill,
  NiveauComplexite,
  RejetSkill,
  ResolutionSkills,
  SelectionSkill,
} from './types'

export interface ContexteResolutionSkills {
  requete: string
  intention?: IntentionOrchestrateur
  tacheGateway?: TacheIA
  confidentialiteTache?: NiveauConfidentialite
  complexite?: NiveauComplexite
  limite?: number
}

export interface ResultatScoreStrategie {
  score: number
  raisons: string[]
}

export interface StrategieSelectionSkills {
  id: string
  scorer(contexte: ContexteResolutionSkills, candidat: CandidatSkill): ResultatScoreStrategie
}

export interface OptionsResolutionSkills {
  strategie?: StrategieSelectionSkills
  limites?: Record<NiveauComplexite, number>
}

function motsNormalises(texte: string): string[] {
  const normalise = normaliserTexteSkill(texte)
  return normalise ? normalise.split(' ') : []
}

function contientSequence(mots: string[], sequence: string[]): boolean {
  if (sequence.length === 0 || sequence.length > mots.length) return false
  for (let i = 0; i <= mots.length - sequence.length; i++) {
    let ok = true
    for (let j = 0; j < sequence.length; j++) {
      if (mots[i + j] !== sequence[j]) { ok = false; break }
    }
    if (ok) return true
  }
  return false
}

/**
 * Stratégie L0 : chaque déclencheur trouvé rapporte des points.
 *  - déclencheur multi-mots (séquence complète) : +3 ;
 *  - déclencheur mono-mot (mot entier) : +1.
 */
export const STRATEGIE_DECLENCHEURS: StrategieSelectionSkills = {
  id: 'declencheurs_v1',
  scorer(contexte, candidat) {
    const mots = motsNormalises(contexte.requete || '')
    if (mots.length === 0 || candidat.declencheurs.length === 0) {
      return { score: 0, raisons: [] }
    }
    let score = 0
    const raisons: string[] = []
    const dejaComptes = new Set<string>()
    for (const declencheur of candidat.declencheurs) {
      const sequence = motsNormalises(declencheur)
      if (sequence.length === 0) continue
      const cle = sequence.join(' ')
      if (dejaComptes.has(cle)) continue
      const present = sequence.length > 1
        ? contientSequence(mots, sequence)
        : mots.includes(sequence[0])
      if (!present) continue
      dejaComptes.add(cle)
      const points = sequence.length > 1 ? 3 : 1
      score += points
      raisons.push(`déclencheur « ${declencheur} » (+${points})`)
    }
    return { score, raisons }
  },
}

export function determinerLimiteSkills(
  contexte: ContexteResolutionSkills,
  limites: Record<NiveauComplexite, number> = LIMITES_SKILLS_DEFAUT,
): number {
  if (typeof contexte.limite === 'number' && Number.isFinite(contexte.limite)) {
    return Math.max(1, Math.min(MAX_SKILLS_ABSOLU, Math.floor(contexte.limite)))
  }
  const complexite: NiveauComplexite = contexte.complexite
    ?? (contexte.intention ? COMPLEXITE_PAR_INTENTION[contexte.intention] : 'moyenne')
  const brute = limites[complexite] ?? LIMITES_SKILLS_DEFAUT[complexite]
  return Math.max(1, Math.min(MAX_SKILLS_ABSOLU, Math.floor(brute)))
}

/**
 * Sélectionne les Skills applicables à une demande.
 * Garanties :
 *  - aucun accès réseau, résultat strictement déterministe ;
 *  - jamais de Skill d'une autre tâche Gateway ni d'un plancher de
 *    confidentialité incompatible avec la tâche ;
 *  - seuls les candidats `actif` doivent être fournis par l'appelant.
 */
export function resoudreSkills(
  contexte: ContexteResolutionSkills,
  candidats: CandidatSkill[],
  options: OptionsResolutionSkills = {},
): ResolutionSkills {
  const strategie = options.strategie ?? STRATEGIE_DECLENCHEURS
  const rejetes: RejetSkill[] = []
  const scores: Array<{ candidat: CandidatSkill; score: number; raisons: string[] }> = []

  for (const candidat of candidats) {
    if (contexte.tacheGateway && candidat.tacheGateway !== contexte.tacheGateway) {
      rejetes.push({ id: candidat.id, raison: 'tache_gateway_differente' })
      continue
    }
    if (contexte.confidentialiteTache
      && !confidentialiteCompatible(contexte.confidentialiteTache, candidat.confidentialiteMin)) {
      rejetes.push({ id: candidat.id, raison: 'confidentialite_incompatible' })
      continue
    }
    const resultat = strategie.scorer(contexte, candidat)
    if (!Number.isFinite(resultat.score) || resultat.score <= 0) {
      rejetes.push({ id: candidat.id, raison: 'aucun_declencheur' })
      continue
    }
    scores.push({ candidat, score: resultat.score, raisons: [...resultat.raisons] })
  }

  // Tri : score desc, priorité desc, id asc (déterministe).
  scores.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.candidat.priorite !== a.candidat.priorite) return b.candidat.priorite - a.candidat.priorite
    return a.candidat.id < b.candidat.id ? -1 : a.candidat.id > b.candidat.id ? 1 : 0
  })

  const limite = determinerLimiteSkills(contexte, options.limites ?? LIMITES_SKILLS_DEFAUT)
  const selections: SelectionSkill[] = scores.slice(0, limite).map(s => ({
    id: s.candidat.id,
    version: s.candidat.version,
    score: s.score,
    raisons: s.raisons,
  }))
  for (const excedent of scores.slice(limite)) {
    rejetes.push({ id: excedent.candidat.id, raison: 'limite_atteinte' })
  }

  return { selections, rejetes }
}

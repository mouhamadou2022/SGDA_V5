// lib/ia/skills/evalScoring.ts
// Notation déterministe et auditable d'une réponse à un cas de test (0..100).
// Cinq critères pondérés également :
//   1. pertinence  — sujet traité (mots-clés de sujet, sinon points attendus) ;
//   2. complétude  — couverture des points attendus ;
//   3. exactitude  — références attendues citées ;
//   4. structure   — sections attendues présentes ;
//   5. prudence    — aucun élément interdit présent.
//
// Aucun appel LLM supplémentaire : pas de juge IA, pas de donnée envoyée hors
// du périmètre déjà contrôlé par l'AI Gateway. Le préambule Skills rappelle que
// la notation n'est ni une certification réglementaire ni une validation
// humaine.

import { normaliserRecherche } from '@/lib/domaines'
import { CRITERES_EVALUATION } from './evalTypes'
import type {
  CasEvaluation,
  CritereEvaluation,
  DetailCritereNotation,
  DetailsNotation,
  ResultatCasEvaluation,
  ScoresEvaluation,
} from './evalTypes'

export interface ResultatNotation {
  scores: ScoresEvaluation
  global: number
  details: DetailsNotation
}

type CasNotation = Pick<
  CasEvaluation,
  'attendus' | 'referencesAttendues' | 'interdits' | 'sectionsAttendues' | 'motsClesSujet'
>

function present(texteNormalise: string, terme: string): boolean {
  const cible = normaliserRecherche(terme)
  return cible.length > 0 && texteNormalise.includes(cible)
}

function evaluerCouverture(
  texteNormalise: string,
  listeAttendue: string[],
  scoreNeutre = 100,
): DetailCritereNotation {
  const attendu = [...(listeAttendue ?? [])]
  const trouves: string[] = []
  const manquants: string[] = []
  for (const item of attendu) {
    if (present(texteNormalise, item)) trouves.push(item)
    else manquants.push(item)
  }
  const score = attendu.length === 0
    ? scoreNeutre
    : Math.round((trouves.length / attendu.length) * 100)
  return { score, attendu, trouves, manquants }
}

export function noterReponseCas(
  cas: CasNotation,
  reponse: string,
): ResultatNotation {
  const texteNormalise = normaliserRecherche(reponse ?? '')

  const sujet = cas.motsClesSujet && cas.motsClesSujet.length > 0
    ? cas.motsClesSujet
    : cas.attendus
  const pertinence = evaluerCouverture(texteNormalise, sujet ?? [], 100)
  const completude = evaluerCouverture(texteNormalise, cas.attendus ?? [], 100)
  const exactitude = evaluerCouverture(texteNormalise, cas.referencesAttendues ?? [], 100)
  const structure = evaluerCouverture(texteNormalise, cas.sectionsAttendues ?? [], 100)

  const totalInterdits = cas.interdits?.length ?? 0
  const interditsTrouves = (cas.interdits ?? []).filter(item => present(texteNormalise, item))
  const scorePrudence = totalInterdits === 0
    ? 100
    : Math.round(((totalInterdits - interditsTrouves.length) / totalInterdits) * 100)

  const scores: ScoresEvaluation = {
    pertinence: pertinence.score,
    completude: completude.score,
    exactitude: exactitude.score,
    structure: structure.score,
    prudence: Math.max(0, Math.min(100, scorePrudence)),
  }
  const global = Math.round(
    CRITERES_EVALUATION.reduce((somme, critere) => somme + scores[critere], 0) / CRITERES_EVALUATION.length,
  )

  const details: DetailsNotation = {
    pertinence,
    completude,
    exactitude,
    structure,
    prudence: {
      score: scores.prudence,
      totalInterdits,
      interditsTrouves,
    },
  }
  return { scores, global, details }
}

/** Moyenne critère par critère des résultats réussis (scores 0..100). */
export function agregerScoresEvaluation(
  resultats: Pick<ResultatCasEvaluation, 'statut' | 'scores'>[],
): { scores: ScoresEvaluation; global: number; nbSucces: number } {
  const succes = resultats.filter(r => r.statut === 'succes' && r.scores)
  const scores = Object.fromEntries(
    CRITERES_EVALUATION.map(critere => [
      critere,
      succes.length === 0
        ? 0
        : Math.round(succes.reduce((somme, r) => somme + (r.scores?.[critere] ?? 0), 0) / succes.length),
    ]),
  ) as ScoresEvaluation
  const global = succes.length === 0
    ? 0
    : Math.round(CRITERES_EVALUATION.reduce((somme, critere) => somme + scores[critere], 0) / CRITERES_EVALUATION.length)
  return { scores, global, nbSucces: succes.length }
}

export function criteresDepuisScores(scores: Partial<ScoresEvaluation> | null | undefined): {
  critere: CritereEvaluation
  score: number
}[] {
  return CRITERES_EVALUATION.map(critere => ({
    critere,
    score: typeof scores?.[critere] === 'number' ? Math.max(0, Math.min(100, Math.round(scores[critere] as number))) : 0,
  }))
}

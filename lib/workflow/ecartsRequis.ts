// lib/workflow/ecartsRequis.ts — Logique pure : l'étape « écarts » est-elle
// sans objet ?
//
// Règle métier : une surveillance dont la checklist ne comporte AUCUN item
// NS/NV (et dont l'évaluation SGS n'a produit aucun élément PAOE à traiter)
// ne peut pas produire d'écart. Bloquer le workflow sur cette étape rendait
// la surveillance impossible à clôturer (impasse : la signature des écarts
// n'est proposée que s'il existe au moins un écart rédigé).
//
// Ce module est volontairement pur (aucun accès store) pour être testable
// isolément et réutilisable par le store, la page écarts et le stepper.

import type { Surveillance } from '../store/surveillancesSlice'

/** Niveaux PAOE qui déclenchent la rédaction d'un écart SGS (règle existante
 *  de la page /surveillance/[id]/ecarts/sgs : absent, présent, approprié). */
export const NIVEAUX_PAOE_ECART = ['absent', 'present', 'approprie'] as const

type NiveauPAOE = (typeof NIVEAUX_PAOE_ECART)[number]

interface SGSQuestionLike {
  niveau?: string
}

interface SGSElementLike {
  niveauGlobal?: string
  questions?: SGSQuestionLike[]
}

interface SGSComposanteLike {
  elements?: SGSElementLike[]
}

/**
 * Nombre d'éléments SGS qui doivent donner lieu à un écart.
 *
 * Miroir exact de `itemsNonConformes` de la page écarts SGS : un élément non
 * évalué (aucune question) ne génère JAMAIS d'écart fantôme ; un élément dont
 * le niveauGlobal est absent/présent/approprié en génère un.
 */
export function compterElementsSGSASuivre(sgsEvaluation: unknown): number {
  const composantes = (sgsEvaluation as { composantes?: SGSComposanteLike[] } | null | undefined)?.composantes
  if (!Array.isArray(composantes)) return 0

  let total = 0
  for (const composante of composantes) {
    for (const element of composante?.elements ?? []) {
      if (!element?.questions || element.questions.length === 0) continue
      if (!NIVEAUX_PAOE_ECART.includes(element.niveauGlobal as NiveauPAOE)) continue
      total++
    }
  }
  return total
}

/**
 * La partie SGS (PAOE + écarts SGS) est réellement engagée : l'évaluation a
 * produit des éléments à suivre ou des écarts SGS ont déjà été signés.
 * Une simple présence de « SGS » dans la portée, sans évaluation PAOE, ne doit
 * pas rediriger l'utilisateur vers le module d'écarts SGS (impasse).
 */
export function partieSgsEngagee(
  surveillance: { sgs_evaluation_prepa?: unknown; sgs_ecarts_signes_le?: string | null } | null | undefined,
): boolean {
  if (!surveillance) return false
  if (surveillance.sgs_ecarts_signes_le) return true
  return compterElementsSGSASuivre(surveillance.sgs_evaluation_prepa) > 0
}

export interface ContexteEtapeEcarts {
  /** Nombre d'items de checklist NS/NV (standard, hors SGS). */
  itemsNSNV: number
  /** Nombre d'écarts déjà rédigés (brouillons ecartsRedaction + écarts officiels). */
  ecartsCount: number
  /** Évaluation SGS éventuelle (portée mixte / SGS seule). */
  sgsEvaluation?: unknown
  /** Écarts SGS déjà signés : l'étape a déjà été traitée. */
  sgsEcartsSignesLe?: string | null
}

/**
 * `true` quand l'étape « écarts signés » peut être franchie sans rédaction :
 * aucun item NS/NV, aucun écart existant et aucun élément SGS à traiter.
 */
export function etapeEcartsSansObjet(ctx: ContexteEtapeEcarts): boolean {
  if (ctx.sgsEcartsSignesLe) return false
  if (ctx.itemsNSNV > 0) return false
  if (ctx.ecartsCount > 0) return false
  return compterElementsSGSASuivre(ctx.sgsEvaluation) === 0
}

/** Raccourci pour une surveillance complète (store / UI). */
export function surveillanceSansEcarts(
  surveillance: Pick<Surveillance, 'sgs_evaluation_prepa' | 'sgs_ecarts_signes_le'> | null | undefined,
  itemsNSNV: number,
  ecartsCount: number,
): boolean {
  if (!surveillance) return false
  return etapeEcartsSansObjet({
    itemsNSNV,
    ecartsCount,
    sgsEvaluation: surveillance.sgs_evaluation_prepa,
    sgsEcartsSignesLe: surveillance.sgs_ecarts_signes_le,
  })
}

// lib/workflow/scoreChecklist.ts
// Score de conformité d'une checklist standard (0-100) — calculé sur la
// hiérarchie COMPLÈTE (tous domaines délégués compris), indépendamment de la
// vue filtrée d'un inspecteur délégué. Source unique utilisée à la signature
// pour alimenter C3 (Conformité technique) du profil de risque.

import { estItemTermine, estResultatValide } from '@/lib/domaines'

type Fiche = Parameters<typeof estItemTermine>[1]
type Compte = Parameters<typeof estItemTermine>[2]

interface ItemsLike {
  items?: Array<{
    resultat?: string | null
    conclusion?: string | null
    observation?: string | null
    observation_stylus_data?: string | null
    commentaire?: string | null
    modified_by?: string
  }>
  sousDomaines?: ItemsLike[]
  sousSousDomaines?: ItemsLike[]
}

export interface StatistiquesChecklistScore {
  total: number
  termines: number
  sa: number
  ns: number
  nv: number
  na: number
  progression: number
  conformite: number
  score: number
}

/**
 * Calcule le score de surveillance :
 *  - conformité = SA / (SA + NS) (les NV ne masquent pas la conformité) ;
 *  - complétude = items terminés / total (SA/NS/NA + NV motivé) ;
 *  - score = 70 % conformité + 30 % complétude.
 * Sans aucun item (checklist vide) ou aucun item évalué : repli neutre 70.
 */
export function calculerScoreChecklist(
  domaines: unknown,
  fiches: Fiche,
  comptes: Compte,
): StatistiquesChecklistScore {
  const liste = (Array.isArray(domaines) ? domaines : []) as ItemsLike[]
  let total = 0
  let termines = 0
  let sa = 0
  let ns = 0
  let nv = 0
  let na = 0

  const parcourir = (noeud: ItemsLike | undefined) => {
    if (!noeud) return
    for (const item of noeud.items || []) {
      total++
      if (estItemTermine(item, fiches, comptes)) termines++
      const r = estResultatValide(item, fiches, comptes)
        ? String(item.resultat || item.conclusion || 'NV').toUpperCase()
        : 'NV'
      if (r === 'SA') sa++
      else if (r === 'NS') ns++
      else if (r === 'NA') na++
      else nv++
    }
    for (const sd of noeud.sousDomaines || []) parcourir(sd)
    for (const ssd of noeud.sousSousDomaines || []) parcourir(ssd)
  }
  for (const d of liste) parcourir(d)

  const progression = total > 0 ? Math.round((termines / total) * 100) : 0
  const conformite = sa + ns > 0 ? Math.round((sa / (sa + ns)) * 100) : 0
  const score = total === 0 || termines === 0
    ? 70
    : Math.round(conformite * 0.7 + progression * 0.3)

  return { total, termines, sa, ns, nv, na, progression, conformite, score }
}

// lib/workflow/conformiteContinue.ts
// Conformité continue par domaine (checklist standard) et agrégation glissante
// des surveillances signées (C3). Source pure, partagée store / cron / tests.
//
// Mêmes règles que `calculerScoreChecklist` :
//  - taux = SA / (SA + NS) (NV/NA exclus du taux) ;
//  - progression = terminés / total ;
//  - score = 70 % taux + 30 % progression (repli neutre 70 si rien d'évalué).

import { estItemTermine, estResultatValide } from '@/lib/domaines'

type Fiche = Parameters<typeof estItemTermine>[1]
type Compte = Parameters<typeof estItemTermine>[2]

interface ItemsLike {
  code?: string | null
  nom?: string | null
  id?: string | null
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

export interface ConformiteDomaine {
  code: string
  total: number
  termines: number
  sa: number
  ns: number
  nv: number
  na: number
  progression: number
  taux: number
  score: number
}

export interface ConformiteDomainesChecklist {
  domaines: Record<string, ConformiteDomaine>
  global: ConformiteDomaine
}

interface CompteursBruts {
  total: number
  termines: number
  sa: number
  ns: number
  nv: number
  na: number
}

function zero(): CompteursBruts {
  return { total: 0, termines: 0, sa: 0, ns: 0, nv: 0, na: 0 }
}

function ajouter(cible: CompteursBruts, source: CompteursBruts): void {
  cible.total += source.total
  cible.termines += source.termines
  cible.sa += source.sa
  cible.ns += source.ns
  cible.nv += source.nv
  cible.na += source.na
}

export function versConformiteDomaine(code: string, c: CompteursBruts): ConformiteDomaine {
  const progression = c.total > 0 ? Math.round((c.termines / c.total) * 100) : 0
  const taux = c.sa + c.ns > 0 ? Math.round((c.sa / (c.sa + c.ns)) * 100) : 0
  const score = c.total === 0 || c.termines === 0
    ? 70
    : Math.round(taux * 0.7 + progression * 0.3)
  return { code, ...c, progression, taux, score }
}

function compterNoeud(
  noeud: ItemsLike | undefined,
  fiches: Fiche,
  comptes: Compte,
  ignorerQualification: boolean,
): CompteursBruts {
  const c = zero()
  if (!noeud) return c
  const parcourir = (n: ItemsLike | undefined) => {
    if (!n) return
    for (const item of n.items || []) {
      c.total++
      if (ignorerQualification) {
        const valeur = String(item.resultat || item.conclusion || '').toUpperCase()
        if (valeur && valeur !== 'NV') c.termines++
        else if (valeur === 'NV' && (item.observation || item.observation_stylus_data || item.commentaire || '').trim()) {
          c.termines++
        }
        if (valeur === 'SA') c.sa++
        else if (valeur === 'NS') c.ns++
        else if (valeur === 'NA') c.na++
        else c.nv++
      } else {
        if (estItemTermine(item, fiches, comptes)) c.termines++
        const r = estResultatValide(item, fiches, comptes)
          ? String(item.resultat || item.conclusion || 'NV').toUpperCase()
          : 'NV'
        if (r === 'SA') c.sa++
        else if (r === 'NS') c.ns++
        else if (r === 'NA') c.na++
        else c.nv++
      }
    }
    for (const sd of n.sousDomaines || []) parcourir(sd)
    for (const ssc of n.sousSousDomaines || []) parcourir(ssc)
  }
  parcourir(noeud)
  return c
}

/**
 * Calcule la conformité de chaque domaine d'une checklist (clé = code/nom
 * normalisé) + le global reconstruit sur les mêmes compteurs.
 */
export function calculerConformiteDomaines(
  domaines: unknown,
  fiches?: Fiche,
  comptes?: Compte,
  options: { ignorerQualification?: boolean } = {},
): ConformiteDomainesChecklist {
  const liste = (Array.isArray(domaines) ? domaines : []) as ItemsLike[]
  const ignorerQualification = options.ignorerQualification === true
  const parCode = new Map<string, CompteursBruts>()
  const totalGlobal = zero()

  for (const d of liste) {
    const code = String(d?.code || d?.nom || d?.id || 'AUTRE').trim().toUpperCase() || 'AUTRE'
    const compteurs = compterNoeud(d, fiches, comptes, ignorerQualification)
    const cumul = parCode.get(code) || zero()
    ajouter(cumul, compteurs)
    parCode.set(code, cumul)
    ajouter(totalGlobal, compteurs)
  }

  const resultat: Record<string, ConformiteDomaine> = {}
  for (const [code, compteurs] of parCode.entries()) {
    resultat[code] = versConformiteDomaine(code, compteurs)
  }
  return {
    domaines: resultat,
    global: versConformiteDomaine('GLOBAL', totalGlobal),
  }
}

export interface SurveillanceConformiteLike {
  date?: string
  date_debut?: string
  date_fin?: string
  statut?: string
  type?: string
  score_global?: number
  conformite_domaines?: Record<string, ConformiteDomaine> | null
  checklist_hierarchy?: unknown
}

export interface ConformiteGlissanteDomaine {
  code: string
  score: number
  taux: number
  progression: number
  total: number
  termines: number
  sa: number
  ns: number
  nv: number
  na: number
  nbEvaluations: number
  dernierScore: number
  tendance: 'hausse' | 'baisse' | 'stable'
}

export interface ResultatConformiteGlissante {
  /** C3 glissant sur les 5 dernières surveillances (récente poids 2). */
  scoreGlobal: number
  domaines: Record<string, ConformiteGlissanteDomaine>
  nbSurveillances: number
  utiliseDomaines: boolean
  details: string[]
}

function domainesDeSurveillance(s: SurveillanceConformiteLike): Record<string, ConformiteDomaine> | null {
  if (s.conformite_domaines && typeof s.conformite_domaines === 'object'
    && Object.keys(s.conformite_domaines).length > 0) {
    return s.conformite_domaines
  }
  if (Array.isArray(s.checklist_hierarchy) && s.checklist_hierarchy.length > 0) {
    // Repli pour les anciennes surveillances (ou avant migration de la colonne) :
    // lecture brute des résultats, sans filtrage de qualité (fiches absentes).
    const calc = calculerConformiteDomaines(s.checklist_hierarchy, undefined, undefined, { ignorerQualification: true })
    return Object.keys(calc.domaines).length > 0 ? calc.domaines : null
  }
  return null
}

function dateSurveillance(s: SurveillanceConformiteLike): number {
  const brut = s.date_debut || s.date || s.date_fin
  if (!brut) return 0
  const t = new Date(brut).getTime()
  return Number.isNaN(t) ? 0 : t
}

function moyennePondereeRecente(valeurs: Array<{ valeur: number; index: number }>): number {
  if (valeurs.length === 0) return 0
  let total = 0
  let poidsTotal = 0
  for (const { valeur, index } of valeurs) {
    // index 0 = plus récente (poids 2), les suivantes poids 1 (règle C3).
    const poids = index === 0 ? 2 : 1
    total += valeur * poids
    poidsTotal += poids
  }
  return Math.round(total / poidsTotal)
}

/**
 * Agrège la conformité des surveillances signées : C3 glissant (5 dernières,
 * récente poids 2) et score glissant par domaine (même fenêtre). Les
 * surveillances sans résumé par domaine retombent sur `score_global`.
 */
export function calculerConformiteGlissante(
  surveillances: SurveillanceConformiteLike[] | null | undefined,
): ResultatConformiteGlissante {
  const liste = (surveillances || [])
    .filter(s => s && typeof s === 'object')
    .map((s, i) => ({ s, i, t: dateSurveillance(s) }))
    .sort((a, b) => (a.t - b.t) || (a.i - b.i))
    .map(x => x.s)

  const recentes = liste.slice(-5)
  const details: string[] = []
  let utiliseDomaines = false

  // C3 glissant : score_global si présent, sinon score global reconstruit
  // depuis le résumé par domaine.
  const valeursGlobal: Array<{ valeur: number; index: number }> = []
  const domainesSeries = new Map<string, ConformiteDomaine[]>()

  for (let idx = recentes.length - 1; idx >= 0; idx--) {
    const s = recentes[idx]
    const domaines = domainesDeSurveillance(s)
    if (domaines) utiliseDomaines = true
    let score = typeof s.score_global === 'number' && Number.isFinite(s.score_global)
      ? Math.round(s.score_global)
      : null
    if (score == null && domaines) {
      const cumul = zero()
      for (const d of Object.values(domaines)) {
        ajouter(cumul, {
          total: d.total || 0, termines: d.termines || 0,
          sa: d.sa || 0, ns: d.ns || 0, nv: d.nv || 0, na: d.na || 0,
        })
      }
      score = versConformiteDomaine('GLOBAL', cumul).score
    }
    if (score != null) {
      valeursGlobal.push({ valeur: score, index: valeursGlobal.length })
    }
    if (domaines) {
      for (const [code, d] of Object.entries(domaines)) {
        const serie = domainesSeries.get(code) || []
        // On stocke du plus ancien au plus récent pour le calcul de tendance.
        serie.push({ ...d, code })
        domainesSeries.set(code, serie)
      }
    }
  }

  const scoreGlobal = moyennePondereeRecente(valeursGlobal)
  const domaines: Record<string, ConformiteGlissanteDomaine> = {}
  for (const [code, serie] of domainesSeries.entries()) {
    const ordonnee = serie // déjà dans l'ordre récent -> ancien
    const score = moyennePondereeRecente(ordonnee.map((d, i) => ({ valeur: d.score, index: i })))
    const taux = moyennePondereeRecente(ordonnee.map((d, i) => ({ valeur: d.taux, index: i })))
    const progression = moyennePondereeRecente(ordonnee.map((d, i) => ({ valeur: d.progression, index: i })))
    const dernierScore = ordonnee[0]?.score ?? score
    const precedent = ordonnee[1]?.score
    const tendance = precedent == null
      ? 'stable'
      : dernierScore >= precedent + 3 ? 'hausse'
        : dernierScore <= precedent - 3 ? 'baisse'
          : 'stable'
    const dernier = ordonnee[0]
    domaines[code] = {
      code,
      score,
      taux,
      progression,
      total: dernier?.total ?? 0,
      termines: dernier?.termines ?? 0,
      sa: dernier?.sa ?? 0,
      ns: dernier?.ns ?? 0,
      nv: dernier?.nv ?? 0,
      na: dernier?.na ?? 0,
      nbEvaluations: ordonnee.length,
      dernierScore,
      tendance,
    }
  }

  if (recentes.length > 0) {
    details.push(`Conformité glissante : ${recentes.length} surveillance(s) prise(s) en compte (dernière poids 2).`)
  }
  if (utiliseDomaines) {
    details.push(`Détail par domaine disponible sur ${Object.keys(domaines).length} domaine(s).`)
  }

  return {
    scoreGlobal,
    domaines,
    nbSurveillances: recentes.length,
    utiliseDomaines,
    details,
  }
}

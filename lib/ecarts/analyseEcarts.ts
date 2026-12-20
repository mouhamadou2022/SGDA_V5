// lib/ecarts/analyseEcarts.ts
// Helpers purs (sans React, sans store) pour l'espace « Écarts » de la surveillance :
//   - lecture homogène d'un écart (libellé, indice OACI, criticité, ancienneté) ;
//   - regroupement par domaine puis tri par criticité ;
//   - détection de doublons probables entre écarts anciens et items NS/NV en cours ;
//   - proposition d'évolution déduite des résultats de la checklist « suivi des écarts ».
//
// Aucune écriture ici : les décisions restent validées par l'inspecteur.

import { DOMAINES_SURVEILLANCE } from '@/lib/domaines'
import { getRiskLevelFromCell } from '@/lib/risque/matrix'
import { ORDRE_MATURITE, rangMaturite } from '@/lib/ecarts/niveauEcart'

/** Forme tolérante : accepte les écarts officiels comme les brouillons. */
export interface EcartLike {
  id: string
  reference?: string
  libelle?: string
  domaine?: string
  niveau_risque?: string
  cellule_risque_oaci?: string
  probabilite_risque?: number
  gravite_risque?: string
  statut?: string
  delai_pac?: string
  delai_regularisation?: string
  date_detection?: string
  created_at?: string
  motif_cloture?: string
  fusionne_vers_id?: string
  retard_inspecteur?: boolean
  /** Maturité PAOE pour les écarts SGS (le SGS n'a pas de niveau de risque OACI). */
  niveau_maturite?: string
}

/** Item NS/NV issu de la checklist (hiérarchie de surveillance). */
export interface ItemNSNVLike {
  id: string
  numero?: string
  description?: string
  reference_reglementaire?: string
  domaine?: string
  sousDomaine?: string
  resultat?: 'NS' | 'NV'
  observation?: string
}

/** Évaluation persistée dans `checklist_suivi_ecarts`. */
export interface SuiviEcartLike {
  ecart_id?: string
  reference?: string
  statut_mesure?: 'aucune' | 'prevue' | 'en_cours' | 'realisee'
  conclusion?: 'SA' | 'NS' | 'NV'
  risque_initial?: string
  risque_residuel?: string
  /** Maturité PAOE initiale / résiduelle (écarts SGS). */
  niveau_maturite?: string
  niveau_maturite_residuel?: string
  commentaire?: string
}

export const ORDRE_NIVEAUX = ['critique', 'eleve', 'moyen', 'faible', 'tres_faible'] as const

const LABELS_NIVEAU: Record<string, string> = {
  critique: 'Critique',
  eleve: 'Élevé',
  moyen: 'Moyen',
  faible: 'Faible',
  tres_faible: 'Très faible',
}

const LABELS_DOMAINE: Record<string, string> = Object.fromEntries(
  DOMAINES_SURVEILLANCE.map(d => [d.code, d.label]),
)

/** Ordre d'affichage des domaines (ordre métier de DOMAINES_SURVEILLANCE). */
const ORDRE_DOMAINES: string[] = DOMAINES_SURVEILLANCE.map(d => d.code)

const STATUTS_CLOS = new Set(['cloture'])

/** Libellé lisible d'un code domaine. */
export function libelleDomaine(domaine?: string): string {
  if (!domaine) return 'Sans domaine'
  return LABELS_DOMAINE[domaine] || domaine
}

/** Rang d'un domaine pour le tri (inconnus en fin de liste). */
export function rangDomaine(domaine?: string): number {
  const idx = ORDRE_DOMAINES.indexOf(domaine || '')
  return idx === -1 ? ORDRE_DOMAINES.length + 1 : idx
}

/** Libellé lisible d'un niveau de risque. */
export function libelleNiveau(niveau?: string): string {
  if (!niveau) return 'Non évalué'
  return LABELS_NIVEAU[niveau] || niveau
}

/** Nettoie un libellé (HTML résiduel, JSON IA non parsé, fences Markdown). */
export function texteEcart(libelle?: string): string {
  let texte = (libelle || '').trim()
  if (!texte) return ''
  // Réponse IA stockée en JSON : on tente d'en extraire le champ texte.
  if (texte.startsWith('{') || texte.startsWith('```')) {
    const m = texte.match(/"(?:libelle|constatation|texte)"\s*:\s*"((?:[^"\\]|\\.)*)"/i)
    if (m) {
      texte = m[1].replace(/\\n/g, ' ').replace(/\\"/g, '"')
    } else {
      texte = texte.replace(/```[a-z]*\n?/gi, '').replace(/[{}]/g, '')
    }
  }
  return texte
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|li|div)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Indice de risque OACI (« 2A », « 3C », « 4B »…).
 * Le SGS n'a pas d'indice (matrice non applicable) → null.
 */
export function indiceRisque(ecart: EcartLike): string | null {
  if ((ecart.domaine || '').toUpperCase() === 'SGS') return null
  const cellule = (ecart.cellule_risque_oaci || '').toUpperCase()
  if (/^[1-5][A-E]$/.test(cellule)) return cellule
  const proba = Number(ecart.probabilite_risque)
  const gravite = (ecart.gravite_risque || '').toUpperCase()
  if (proba >= 1 && proba <= 5 && /^[A-E]$/.test(gravite)) return `${proba}${gravite}`
  return null
}

/** Niveau de risque effectif : celui de la cellule OACI prime, sinon le niveau déclaré. */
export function niveauEffectif(ecart: EcartLike): string {
  const indice = indiceRisque(ecart)
  if (indice) {
    const fromCell = getRiskLevelFromCell(indice)
    if (fromCell) return fromCell
  }
  return (ecart.niveau_risque || 'moyen') as string
}

/** Rang de criticité (0 = très faible … 4 = critique). */
export function rangNiveau(niveau?: string): number {
  const idx = ORDRE_NIVEAUX.indexOf((niveau || '') as (typeof ORDRE_NIVEAUX)[number])
  return idx === -1 ? 1 : ORDRE_NIVEAUX.length - 1 - idx
}

/**
 * Clé de tri par criticité décroissante : niveau, puis probabilité, puis gravité.
 * Un « 4C » (critique) passe avant un « 3C ».
 */
export function cleCriticite(ecart: EcartLike): number {
  const indice = indiceRisque(ecart)
  const proba = indice ? Number(indice[0]) : 0
  const gravite = indice ? indice.charCodeAt(1) - 64 : 0
  return rangNiveau(niveauEffectif(ecart)) * 1000 + proba * 10 + gravite
}

/** Tri : criticité décroissante, puis référence croissante (stable et lisible). */
export function comparerEcarts(a: EcartLike, b: EcartLike): number {
  const diff = cleCriticite(b) - cleCriticite(a)
  if (diff !== 0) return diff
  return (a.reference || '').localeCompare(b.reference || '')
}

export function estClos(ecart: EcartLike): boolean {
  return STATUTS_CLOS.has(ecart.statut || '')
}

/** Un écart SGS se lit en maturité PAOE, jamais en niveau de risque OACI. */
export function estEcartSgs(ecart?: EcartLike | null): boolean {
  return (ecart?.domaine || '').trim().toUpperCase() === 'SGS'
}

/** Nombre de jours depuis la détection (0 si date absente/invalide). */
export function ancienneteJours(ecart: EcartLike, maintenant: number = Date.now()): number {
  const brut = ecart.date_detection || ecart.created_at
  if (!brut) return 0
  const ts = new Date(brut).getTime()
  if (Number.isNaN(ts)) return 0
  return Math.max(0, Math.floor((maintenant - ts) / 86400000))
}

/** Jours de retard sur l'échéance pertinente (PAC ou régularisation), 0 sinon. */
export function joursRetard(ecart: EcartLike, maintenant: number = Date.now()): number {
  if (estClos(ecart)) return 0
  const echeance = ecart.delai_pac || ecart.delai_regularisation
  if (!echeance) return 0
  const ts = new Date(echeance).getTime()
  if (Number.isNaN(ts)) return 0
  return Math.max(0, Math.floor((maintenant - ts) / 86400000))
}

export interface GroupeEcarts {
  domaine: string
  label: string
  ecarts: EcartLike[]
  total: number
  critiques: number
  enRetard: number
}

/** Regroupe par domaine (ordre métier) et trie chaque groupe par criticité. */
export function grouperParDomaine(ecarts: EcartLike[], maintenant: number = Date.now()): GroupeEcarts[] {
  const parDomaine = new Map<string, EcartLike[]>()
  for (const ecart of ecarts) {
    const domaine = ecart.domaine || 'AUTRE'
    const liste = parDomaine.get(domaine) || []
    liste.push(ecart)
    parDomaine.set(domaine, liste)
  }
  return [...parDomaine.entries()]
    .map(([domaine, liste]) => {
      const tries = [...liste].sort(comparerEcarts)
      return {
        domaine,
        label: libelleDomaine(domaine),
        ecarts: tries,
        total: tries.length,
        critiques: tries.filter(e => rangNiveau(niveauEffectif(e)) >= 3).length,
        enRetard: tries.filter(e => joursRetard(e, maintenant) > 0).length,
      }
    })
    .sort((a, b) => rangDomaine(a.domaine) - rangDomaine(b.domaine))
}

// ─────────────────────────────────────────────────────────────
// Détection de doublons / recouvrement (heuristique locale, sans IA distante)
// ─────────────────────────────────────────────────────────────

const MOTS_VIDES = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux', 'et', 'ou', 'a',
  'en', 'sur', 'sous', 'pour', 'par', 'avec', 'sans', 'dans', 'est', 'sont', 'il', 'elle',
  'ils', 'elles', 'ce', 'cet', 'cette', 'ces', 'que', 'qui', 'quoi', 'dont', 'ne', 'pas',
  'plus', 'moins', 'son', 'sa', 'ses', 'leur', 'leurs', 'n', 'y', 'l', 's', 'se', 'ont',
  'être', 'avoir', 'fait', 'faire', 'tout', 'tous', 'toute', 'toutes', 'ainsi', 'lors',
  'doit', 'doivent', 'été', 'etre', 'a', 'afin', 'selon', 'cas', 'autre', 'autres',
])

/** Tokens significatifs normalisés (sans accents, sans mots vides). */
export function tokensSignificatifs(texte?: string): string[] {
  return texteEcart(texte)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(t => t.length > 3 && !MOTS_VIDES.has(t))
}

/** Similarité de Jaccard entre deux textes (0 → 1). */
export function similariteTextes(a?: string, b?: string): number {
  const ta = new Set(tokensSignificatifs(a))
  const tb = new Set(tokensSignificatifs(b))
  if (ta.size === 0 || tb.size === 0) return 0
  let communs = 0
  for (const t of ta) if (tb.has(t)) communs++
  return communs / (ta.size + tb.size - communs)
}

/**
 * Recouvrement (containment) : part des tokens du texte le plus court retrouvés
 * dans l'autre. Plus robuste que Jaccard quand un constat est reformulé en plus
 * long (cas typique d'un écart ancien enrichi lors d'une nouvelle surveillance).
 */
export function recouvrementTextes(a?: string, b?: string): { score: number; communs: number } {
  const ta = new Set(tokensSignificatifs(a))
  const tb = new Set(tokensSignificatifs(b))
  if (ta.size === 0 || tb.size === 0) return { score: 0, communs: 0 }
  let communs = 0
  for (const t of ta) if (tb.has(t)) communs++
  return { score: communs / Math.min(ta.size, tb.size), communs }
}

export interface DoublonPotentiel {
  ecartId: string
  ecartReference: string
  itemId: string
  itemNumero: string
  score: number
}

/**
 * Repère les items NS/NV qui recouvrent probablement un écart ancien déjà suivi
 * (même constat reformulé, même exigence réglementaire).
 */
export function detecterDoublons(
  ecarts: EcartLike[],
  items: ItemNSNVLike[],
  seuil = 0.4,
): DoublonPotentiel[] {
  const resultats: DoublonPotentiel[] = []
  for (const item of items) {
    const texteItem = `${item.description || ''} ${item.observation || ''}`
    if (tokensSignificatifs(texteItem).length < 3) continue
    let meilleur: DoublonPotentiel | null = null
    for (const ecart of ecarts) {
      const { score, communs } = recouvrementTextes(texteItem, ecart.libelle)
      // Au moins 3 notions communes : évite les faux positifs sur un mot isolé.
      if (communs < 3 || score < seuil) continue
      if (!meilleur || score > meilleur.score) {
        meilleur = {
          ecartId: ecart.id,
          ecartReference: ecart.reference || '—',
          itemId: item.id,
          itemNumero: item.numero || item.id,
          score,
        }
      }
    }
    if (meilleur) resultats.push(meilleur)
  }
  return resultats.sort((a, b) => b.score - a.score)
}

// ─────────────────────────────────────────────────────────────
// Évolution proposée à partir de la checklist « suivi des écarts »
// ─────────────────────────────────────────────────────────────

export type ActionEvolution = 'inchangé' | 'aggravé' | 'amélioré' | 'résolu' | 'obsolète' | 'fusionné'

export interface PropositionEvolution {
  action: ActionEvolution
  motif: string
  source: 'suivi' | 'pac'
}

/** Évaluation du suivi correspondant à un écart (par id, sinon par référence). */
export function trouverEvaluationSuivi(
  ecart: EcartLike,
  suivi: SuiviEcartLike[],
): SuiviEcartLike | undefined {
  return suivi.find(
    s => s.ecart_id === ecart.id || (!!s.reference && s.reference === ecart.reference),
  )
}

/**
 * Suites cohérentes avec la conclusion de la checklist « suivi des écarts » :
 *   - SA → amélioré ou résolu ;
 *   - NS → inchangé ou aggravé ;
 *   - NV → aucune suite tant que l'évaluation n'est pas SA/NS ;
 *   - null (écart non évalué dans le suivi) → toutes les suites restent possibles.
 */
export function actionsCoherentesSuivi(
  conclusion?: SuiviEcartLike['conclusion'] | null,
): ActionEvolution[] | null {
  if (conclusion === 'SA') return ['amélioré', 'résolu']
  if (conclusion === 'NS') return ['inchangé', 'aggravé']
  if (conclusion === 'NV') return []
  return null
}

export interface DecisionSuivi {
  action: 'inchangé' | 'aggravé' | 'amélioré' | 'résolu'
  nouveauNiveau?: string
}

/**
 * Décision initiale déduite du suivi des écarts, utilisée pour pré-remplir la
 * réconciliation. Retourne null quand la proposition n'est pas encore
 * exploitable telle quelle (ex. amélioré/aggravé sans niveau résiduel cible) :
 * l'inspecteur doit alors préciser le niveau.
 */
export function decisionInitialeDepuisSuivi(
  ecart: EcartLike,
  suivi: SuiviEcartLike[],
): DecisionSuivi | null {
  const prop = propositionDepuisSuivi(ecart, suivi)
  if (!prop || prop.source !== 'suivi') return null
  if (prop.action === 'inchangé' || prop.action === 'résolu') {
    return { action: prop.action }
  }
  if (prop.action !== 'amélioré' && prop.action !== 'aggravé') return null
  const evaluation = trouverEvaluationSuivi(ecart, suivi)
  if ((ecart.domaine || '').toUpperCase() === 'SGS') {
    const cible = evaluation?.niveau_maturite_residuel
    const courante = evaluation?.niveau_maturite || ecart.niveau_maturite
    if (!cible || !ORDRE_MATURITE.includes(cible as (typeof ORDRE_MATURITE)[number])) return null
    if (cible === courante) return null
    const avant = rangMaturite(courante)
    const apres = rangMaturite(cible)
    if (avant < 0 || apres < 0) return null
    if (prop.action === 'aggravé' && apres >= avant) return null
    if (prop.action === 'amélioré' && apres <= avant) return null
    return { action: prop.action, nouveauNiveau: cible }
  }
  const cible = evaluation?.risque_residuel
  if (!cible || cible === ecart.niveau_risque) return null
  const avant = rangNiveau(ecart.niveau_risque)
  const apres = rangNiveau(cible)
  if (prop.action === 'aggravé' && apres <= avant) return null
  if (prop.action === 'amélioré' && apres >= avant) return null
  return { action: prop.action, nouveauNiveau: cible }
}

/**
 * Déduit l'évolution d'un écart ancien des résultats saisis dans la checklist
 * « suivi des écarts » (ou, à défaut, de l'avancement du PAC).
 * Retourne null tant que l'inspecteur n'a rien évalué : aucune décision inventée.
 */
export function propositionDepuisSuivi(
  ecart: EcartLike,
  suivi: SuiviEcartLike[],
): PropositionEvolution | null {
  const evaluation = suivi.find(
    s => s.ecart_id === ecart.id || (!!s.reference && s.reference === ecart.reference),
  )

  if (evaluation?.conclusion) {
    const mesure = evaluation.statut_mesure || 'aucune'
    if (evaluation.conclusion === 'SA') {
      if (mesure === 'realisee') {
        return {
          action: 'résolu',
          motif: 'Mesure réalisée et conclusion satisfaisante',
          source: 'suivi',
        }
      }
      return {
        action: 'amélioré',
        motif: `Conclusion satisfaisante (mesure ${mesure === 'en_cours' ? 'en cours' : 'prévue'})`,
        source: 'suivi',
      }
    }
    if (evaluation.conclusion === 'NS') {
      if ((ecart.domaine || '').toUpperCase() === 'SGS') {
        const avant = rangMaturite(evaluation.niveau_maturite || ecart.niveau_maturite)
        const apres = rangMaturite(evaluation.niveau_maturite_residuel || evaluation.niveau_maturite || ecart.niveau_maturite)
        if (apres >= 0 && avant >= 0 && apres < avant) {
          return {
            action: 'aggravé',
            motif: 'Conclusion non satisfaisante et maturité SGS dégradée',
            source: 'suivi',
          }
        }
        return {
          action: 'inchangé',
          motif: 'Conclusion non satisfaisante — maturité SGS inchangée',
          source: 'suivi',
        }
      }
      const avant = rangNiveau(evaluation.risque_initial || ecart.niveau_risque)
      const apres = rangNiveau(evaluation.risque_residuel || ecart.niveau_risque)
      if (apres > avant) {
        return {
          action: 'aggravé',
          motif: 'Conclusion non satisfaisante et risque résiduel aggravé',
          source: 'suivi',
        }
      }
      return {
        action: 'inchangé',
        motif: 'Conclusion non satisfaisante — situation inchangée',
        source: 'suivi',
      }
    }
    return null // NV : à vérifier, aucune proposition
  }

  // Repli PAC : preuves évaluées favorablement = mesure réputée effective.
  if (ecart.statut === 'preuves_evaluees') {
    return {
      action: 'amélioré',
      motif: 'Preuves évaluées — vérifier l’effectivité avant clôture',
      source: 'pac',
    }
  }
  return null
}

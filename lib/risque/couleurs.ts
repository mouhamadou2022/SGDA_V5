// lib/risque/couleurs.ts
// ─────────────────────────────────────────────────────────────────────────────
// SOURCE UNIQUE des couleurs et libellés de niveau de risque.
//
// Règle : aucune autre fonction/composant ne doit réimplémenter ce mapping
// (switch sur 'faible' | 'moyen' | 'eleve' | 'critique'). Les badges, pastilles,
// barres de progression, cartes et cellules de la matrice OACI lisent tous ce
// module. Les couleurs elles-mêmes vivent dans app/styles/design-system.css (--risk-*).
//
// Palette retenue :
//   faible   → vert
//   moyen    → jaune   (texte foncé : le blanc sur jaune est illisible)
//   eleve    → orange tiré vers le rouge
//   critique → rouge
// ─────────────────────────────────────────────────────────────────────────────

export type NiveauRisqueCouleur = 'faible' | 'moyen' | 'eleve' | 'critique'

export interface StyleNiveauRisque {
  /** Libellé affichable. */
  label: string
  /** Suffixe de `.badge` (badge compact). */
  variant: string
  /** Suffixe de `.risk-badge` (pastille). */
  pastille: string
  /** Classe du composant `.progress` (barre). */
  progression: string
  /** Classe de texte coloré. */
  texte: string
  /** Fond plein + couleur de texte (badges de tableau, cellules). */
  fond: string
  /** Fond tokenisé (cartes). */
  bg: string
  /** Fond pastel (cellules, encarts). */
  bgSoft: string
  /** Bordure tokenisée (cartes). */
  border: string
  /** Couleur de référence - doit rester alignée sur `--risk-*` dans app/styles/design-system.css. */
  hex: string
}

export const COULEURS_RISQUE: Record<NiveauRisqueCouleur, StyleNiveauRisque> = {
  faible: {
    label: 'Faible',
    variant: 'success',
    pastille: 'faible',
    progression: 'progress-faible',
    texte: 'text-success',
    // Cellule / badge OACI : palette risque dédiée (jamais bg-success/bg-warning
    // qui sont les couleurs d'état de l'interface et écrasent moyen/élevé).
    fond: 'bg-faible text-white',
    bg: 'bg-success',
    bgSoft: 'bg-success-soft',
    border: 'border-success',
    hex: '#10b981',
  },
  moyen: {
    label: 'Moyen',
    variant: 'moyen',
    pastille: 'moyen',
    progression: 'progress-moyen',
    texte: 'text-moyen',
    fond: 'bg-moyen text-moyen-ink',
    bg: 'bg-moyen',
    bgSoft: 'bg-moyen-soft',
    border: 'border-moyen',
    hex: '#eab308',
  },
  eleve: {
    label: 'Élevé',
    variant: 'eleve',
    pastille: 'eleve',
    progression: 'progress-eleve',
    texte: 'text-eleve',
    fond: 'bg-eleve text-white',
    bg: 'bg-eleve',
    bgSoft: 'bg-eleve-soft',
    border: 'border-eleve',
    hex: '#c2410c',
  },
  critique: {
    label: 'Critique',
    variant: 'danger',
    pastille: 'critique',
    progression: 'progress-critique',
    texte: 'text-danger',
    fond: 'bg-critique text-white',
    bg: 'bg-danger',
    bgSoft: 'bg-danger-soft',
    border: 'border-danger',
    hex: '#ef4444',
  },
}

/**
 * Alias tolérés → niveau canonique.
 * `tres_faible` vient de la matrice OACI 5×5 : il se lit comme « faible ».
 * `modere` est l'ancien vocabulaire (badge « Modéré ») encore présent en base.
 */
const ALIAS_NIVEAU: Record<string, NiveauRisqueCouleur> = {
  faible: 'faible',
  tres_faible: 'faible',
  'très faible': 'faible',
  moyen: 'moyen',
  modere: 'moyen',
  'modéré': 'moyen',
  eleve: 'eleve',
  'élevé': 'eleve',
  critique: 'critique',
}

export function normaliserNiveauRisque(niveau?: string | null): NiveauRisqueCouleur | null {
  if (!niveau) return null
  return ALIAS_NIVEAU[niveau.trim().toLowerCase()] ?? null
}

export function styleNiveauRisque(niveau?: string | null): StyleNiveauRisque | null {
  const n = normaliserNiveauRisque(niveau)
  return n ? COULEURS_RISQUE[n] : null
}

export function libelleNiveauRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.label ?? '—'
}

/** Badge compact : `badge moyen`. */
export function classeBadgeRisque(niveau?: string | null): string {
  return `badge ${styleNiveauRisque(niveau)?.variant ?? 'neutral'}`
}

/** Badge compact avec pulsation pour le niveau critique. */
export function classeBadgeRisqueAnimee(niveau?: string | null): string {
  return classeBadgeRisque(niveau) + (normaliserNiveauRisque(niveau) === 'critique' ? ' animate-pulse' : '')
}

/** Pastille : `risk-badge moyen`. */
export function classePastilleRisque(niveau?: string | null): string {
  const n = normaliserNiveauRisque(niveau)
  return n ? `risk-badge ${n}` : 'badge neutral'
}

/** Barre de progression : `progress-moyen`. */
export function classeProgressionRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.progression ?? ''
}

/** Texte coloré : `text-moyen`. */
export function classeTexteRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.texte ?? 'text-muted-foreground'
}

/** Fond plein + texte : `bg-warning text-white`. */
export function classeFondRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.fond ?? 'bg-gray-200 text-gray-500'
}

/** Fond tokenisé : `bg-moyen`. */
export function classeBgRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.bg ?? 'bg-neutral'
}

/** Fond pastel : `bg-moyen-soft`. */
export function classeFondSoftRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.bgSoft ?? 'bg-brand-soft'
}

/** Bordure tokenisée : `border-moyen`. */
export function classeBordureRisque(niveau?: string | null): string {
  return styleNiveauRisque(niveau)?.border ?? 'border-border'
}

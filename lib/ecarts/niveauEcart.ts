// lib/ecarts/niveauEcart.ts
// Source unique d'affichage du « niveau » d'un écart :
//   - domaines classiques → niveau de risque OACI (Critique / Élevé / Moyen / Faible) ;
//   - domaine SGS → maturité PAOE (Absent / Présent / Approprié / Opérationnel / Efficace).
// Le SGS n'utilise pas la matrice de risque OACI : afficher « Moyen » pour un
// écart SGS est trompeur. On lit la maturité de la composante évaluée dans la
// surveillance (sgs_evaluation_prepa), sinon la maturité globale, sinon le
// repli historique niveau_risque → maturité.

import type { PAOELevel } from '@/types/checklist'
import { getPAOENiveauFromScore } from '@/types/checklist'
import {
  classeBadgeRisque,
  libelleNiveauRisque,
  normaliserNiveauRisque,
} from '@/lib/risque/couleurs'

export interface EcartNiveauLike {
  domaine?: string | null
  niveau_risque?: string | null
  /** Certains brouillons (écarts en rédaction) portent `niveau`. */
  niveau?: string | null
  ref_reglementaire?: string | null
  libelle?: string | null
  surveillance_id?: string | null
  aerodrome_id?: string | null
  niveau_maturite?: string | null
}

interface EvaluationSgsLike {
  scoreGlobal?: number | null
  composantes?: Array<{
    id?: number | string
    label?: string
    niveauGlobal?: string
    score?: number
  }>
}

export interface SurveillanceSgsLike {
  id?: string
  aerodrome_id?: string
  date_fin?: string | null
  created_at?: string | null
  statut?: string | null
  sgs_evaluation_prepa?: EvaluationSgsLike | null
}

export const LIBELLES_MATURITE_ECART: Record<PAOELevel, string> = {
  absent: 'Absent',
  present: 'Présent',
  approprie: 'Approprié',
  operationnel: 'Opérationnel',
  efficace: 'Efficace',
}

/** Niveau de maturité SGS court (N1..N5) affiché dans les checklists. */
export const NIVEAUX_MATURITE_N: Record<PAOELevel, string> = {
  absent: 'N1',
  present: 'N2',
  approprie: 'N3',
  operationnel: 'N4',
  efficace: 'N5',
}

/** Classes .badge alignées sur l'évaluation PAOE (SGSEvaluation). */
export const CLASSES_BADGE_MATURITE: Record<PAOELevel, string> = {
  absent: 'badge danger',
  present: 'badge muted',
  approprie: 'badge warning',
  operationnel: 'badge primary',
  efficace: 'badge success',
}

/** Ordre croissant de maturité PAOE (absent → efficace). */
export const ORDRE_MATURITE: PAOELevel[] = ['absent', 'present', 'approprie', 'operationnel', 'efficace']

/** Rang de maturité (0 = absent, 4 = efficace ; -1 si inconnu). */
export function rangMaturite(niveau?: string | null): number {
  const n = normaliserPAOELevel(niveau)
  return n ? ORDRE_MATURITE.indexOf(n) : -1
}

/** Repli historique quand aucune évaluation SGS n'est disponible. */
const RISQUE_VERS_MATURITE: Record<string, PAOELevel> = {
  critique: 'absent',
  eleve: 'present',
  moyen: 'approprie',
  faible: 'operationnel',
  tres_faible: 'operationnel',
}

function normaliserPAOELevel(valeur?: string | null): PAOELevel | null {
  const v = (valeur || '').trim().toLowerCase()
  if (v === 'absent' || v === 'present' || v === 'approprie' || v === 'operationnel' || v === 'efficace') {
    return v
  }
  return null
}

export function estEcartSgs(ecart?: EcartNiveauLike | null): boolean {
  return (ecart?.domaine || '').trim().toUpperCase() === 'SGS'
}

function niveauRisqueEcart(ecart: EcartNiveauLike): string {
  return ecart.niveau_risque || ecart.niveau || 'moyen'
}

/** Évaluation SGS rattachée à l'écart (surveillance d'origine, sinon dernière du site). */
export function evaluationSgsEcart(
  ecart: EcartNiveauLike,
  surveillances?: readonly SurveillanceSgsLike[] | null,
): EvaluationSgsLike | null {
  if (!estEcartSgs(ecart)) return null
  const liste = surveillances || []
  if (ecart.surveillance_id) {
    const s = liste.find(x => x.id === ecart.surveillance_id)
    if (s?.sgs_evaluation_prepa) return s.sgs_evaluation_prepa
  }
  if (ecart.aerodrome_id) {
    const avecEval = liste
      .filter(x => x.aerodrome_id === ecart.aerodrome_id && x.sgs_evaluation_prepa)
      .sort((a, b) =>
        new Date(b.date_fin || b.created_at || 0).getTime() -
        new Date(a.date_fin || a.created_at || 0).getTime(),
      )
    if (avecEval[0]?.sgs_evaluation_prepa) return avecEval[0].sgs_evaluation_prepa
  }
  return null
}

/** Maturité PAOE d'un écart SGS (ou null si l'écart n'est pas SGS). */
export function maturiteEcart(
  ecart: EcartNiveauLike,
  evaluation?: EvaluationSgsLike | null,
): PAOELevel | null {
  if (!estEcartSgs(ecart)) return null

  const explicite = normaliserPAOELevel(ecart.niveau_maturite)
  if (explicite) return explicite

  if (evaluation?.composantes?.length) {
    const ref = ecart.ref_reglementaire || ''
    const m = ref.match(/Composante\s+(\d)/i)
    if (m) {
      const id = Number(m[1])
      const comp = evaluation.composantes.find(c => Number(c.id) === id)
      const niveau = normaliserPAOELevel(comp?.niveauGlobal)
      if (niveau) return niveau
    }
    for (const comp of evaluation.composantes) {
      if (comp.label && ref.toLowerCase().includes(comp.label.toLowerCase())) {
        const niveau = normaliserPAOELevel(comp.niveauGlobal)
        if (niveau) return niveau
      }
    }
  }

  if (typeof evaluation?.scoreGlobal === 'number' && Number.isFinite(evaluation.scoreGlobal) && evaluation.scoreGlobal > 0) {
    return getPAOENiveauFromScore(evaluation.scoreGlobal)
  }

  return RISQUE_VERS_MATURITE[niveauRisqueEcart(ecart)] || 'present'
}

export interface InfosNiveauEcart {
  kind: 'risque' | 'maturite'
  /** Niveau brut (risque OACI ou PAOELevel). */
  level: string
  label: string
  badgeClass: string
  titre: string
}

/** Libellé, classe badge et infobulle cohérents pour n'importe quel écart. */
export function infosNiveauEcart(
  ecart: EcartNiveauLike,
  options?: { evaluation?: EvaluationSgsLike | null; surveillances?: readonly SurveillanceSgsLike[] | null },
): InfosNiveauEcart {
  if (estEcartSgs(ecart)) {
    const evaluation = options?.evaluation ?? evaluationSgsEcart(ecart, options?.surveillances)
    const niveau = maturiteEcart(ecart, evaluation) || 'present'
    return {
      kind: 'maturite',
      level: niveau,
      label: LIBELLES_MATURITE_ECART[niveau],
      badgeClass: CLASSES_BADGE_MATURITE[niveau],
      titre: `Maturité SGS : ${NIVEAUX_MATURITE_N[niveau]} — ${LIBELLES_MATURITE_ECART[niveau]}`,
    }
  }
  const brut = niveauRisqueEcart(ecart)
  const normalise = normaliserNiveauRisque(brut)
  return {
    kind: 'risque',
    level: normalise || brut,
    label: normalise ? libelleNiveauRisque(normalise) : brut,
    badgeClass: classeBadgeRisque(normalise || brut),
    titre: `Niveau de risque : ${normalise ? libelleNiveauRisque(normalise) : brut}`,
  }
}

/** Libellé texte seul (rapports, exports, notifications). */
export function libelleNiveauEcart(
  ecart: EcartNiveauLike,
  options?: { evaluation?: EvaluationSgsLike | null; surveillances?: readonly SurveillanceSgsLike[] | null },
): string {
  return infosNiveauEcart(ecart, options).label
}

/** Libellé d'un niveau de risque isolé (sans contexte SGS), clé inconnue conservée. */
export function libelleNiveauRisqueEcart(niveau?: string | null): string {
  const brut = String(niveau ?? '').trim()
  if (!brut) return '—'
  const normalise = normaliserNiveauRisque(brut)
  return normalise ? libelleNiveauRisque(normalise) : brut
}

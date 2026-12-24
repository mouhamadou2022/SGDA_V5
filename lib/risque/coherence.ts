// lib/risque/coherence.ts
// Cohérence entre le niveau de risque stocké et l'indice OACI (cellule 5×5).
// Source canonique de la matrice : getRiskLevelFromCell (lib/risque/matrix.ts).
// Si l'indice OACI stocké contredit le niveau de risque, on conserve le niveau
// de risque (utilisé par le moteur et les statistiques) et on dérive un indice
// OACI du même niveau, afin que badge, indice et couleurs soient toujours
// cohérents dans les checklists.

import { getRiskLevelFromCell, type HasOACI } from './matrix'
import { normaliserNiveauRisque, type NiveauRisqueCouleur } from './couleurs'

/** Cellule OACI représentative de chaque niveau (matrice 5×5). */
export const OACI_PAR_NIVEAU: Record<NiveauRisqueCouleur, string> = {
  faible: '2D',
  moyen: '3C',
  eleve: '4C',
  critique: '5A',
}

export interface CoherenceNiveauOaci {
  /** Niveau de risque normalisé (4 niveaux) ; null si SGS (pas de matrice OACI). */
  niveau: NiveauRisqueCouleur | null
  /** Indice OACI cohérent avec le niveau ; null si SGS ou niveau inconnu. */
  cellule: string | null
  /** false si la donnée stockée était incohérente et a été recalée à l'affichage. */
  coherent: boolean
}

function extraireCelluleValide(valeur: unknown): string | null {
  if (typeof valeur !== 'string') return null
  const code = valeur.trim().toUpperCase()
  return /^[1-5][A-E]$/.test(code) ? code : null
}

export function getOACICellForLevel(niveau?: string | null): string | null {
  const n = normaliserNiveauRisque(niveau)
  return n ? OACI_PAR_NIVEAU[n] : null
}

export function getOACICoherent(
  ecart?: (HasOACI & { domaine?: string | null }) | null,
): CoherenceNiveauOaci {
  if (!ecart) return { niveau: null, cellule: null, coherent: true }
  if (String(ecart.domaine || '').trim().toUpperCase() === 'SGS') {
    return { niveau: null, cellule: null, coherent: true }
  }

  const niveauStocke = normaliserNiveauRisque(ecart.niveau_risque)
  const celluleStockee = extraireCelluleValide(ecart.cellule_risque_oaci)

  if (celluleStockee) {
    const niveauCellule = normaliserNiveauRisque(getRiskLevelFromCell(celluleStockee))
    if (!niveauStocke || !niveauCellule || niveauStocke === niveauCellule) {
      return {
        niveau: niveauStocke || niveauCellule,
        cellule: celluleStockee,
        coherent: true,
      }
    }
    // Incohérence : on garde le niveau de risque et on dérive un indice cohérent.
    return {
      niveau: niveauStocke,
      cellule: OACI_PAR_NIVEAU[niveauStocke],
      coherent: false,
    }
  }

  return {
    niveau: niveauStocke,
    cellule: niveauStocke ? OACI_PAR_NIVEAU[niveauStocke] : null,
    coherent: true,
  }
}

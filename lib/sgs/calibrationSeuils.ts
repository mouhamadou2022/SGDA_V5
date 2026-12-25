// lib/sgs/calibrationSeuils.ts
// Calibration bornée des seuils SGS à partir de l'historique des maturités.
//
// Principe : on ne touche jamais aux seuils PAOE de niveau (N1→N5) ; seuls
// les seuils de déclenchement/allègement sont ajustés, par petits pas et
// toujours dans les bornes de `BORNES_SEUILS_SGS`.
//  - beaucoup de « faux crédits » (crédit accordé puis baisse ≥ seuil) →
//    on durcit le seuil de crédit et on réduit le crédit maximal ;
//  - crédits confirmés et aucun faux crédit → on peut remonter le crédit
//    maximal jusqu'à la valeur par défaut (jamais au-delà en auto).

import {
  BORNES_SEUILS_SGS,
  SEUILS_SGS_DEFAUT,
  qualifierSeuilsSgs,
  type SeuilsSgs,
} from './ciblage'
import type { MaturiteSGSDetaillee, SnapshotMaturiteSgs } from '@/types/checklist'

export interface StatsCalibrationSgs {
  sequences: number
  creditsAccordes: number
  fauxCredits: number
  creditsConfirmes: number
  tauxFauxCredits: number
}

export interface ResultatCalibrationSgs {
  seuils: SeuilsSgs
  ajustements: string[]
  stats: StatsCalibrationSgs
  modifie: boolean
}

function bornerCle(cle: keyof SeuilsSgs, valeur: number): number {
  const [min, max] = BORNES_SEUILS_SGS[cle]
  return Math.max(min, Math.min(max, valeur))
}

function arrondiCle(cle: keyof SeuilsSgs, valeur: number): number {
  return cle === 'creditMax' || cle === 'seuilCouvertureMin'
    ? Number(valeur.toFixed(2))
    : Math.round(valeur)
}

function snapshotsTries(historique: SnapshotMaturiteSgs[]): SnapshotMaturiteSgs[] {
  return [...historique]
    .filter(s => s && Number.isFinite(Number(s.scoreGlobal)))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
}

export function analyserCreditsSgs(
  maturites: Array<MaturiteSGSDetaillee | null | undefined>,
  seuils: SeuilsSgs,
): StatsCalibrationSgs {
  let sequences = 0
  let creditsAccordes = 0
  let fauxCredits = 0
  let creditsConfirmes = 0

  for (const maturite of maturites || []) {
    const historique = snapshotsTries(maturite?.historique || [])
    if (historique.length < 2) continue
    sequences++
    for (let i = 0; i < historique.length - 1; i++) {
      const courant = historique[i]
      const suivant = historique[i + 1]
      const couverture = typeof courant.couverture === 'number' ? courant.couverture : 1
      const etaitMature = courant.scoreGlobal >= seuils.seuilCreditGlobal
        && couverture >= seuils.seuilCouvertureMin
      if (!etaitMature) continue
      creditsAccordes++
      const baisse = courant.scoreGlobal - suivant.scoreGlobal
      if (baisse >= seuils.seuilBaisseComposante) {
        fauxCredits++
      } else if (suivant.scoreGlobal >= seuils.seuilCreditGlobal - 5) {
        creditsConfirmes++
      }
    }
  }

  return {
    sequences,
    creditsAccordes,
    fauxCredits,
    creditsConfirmes,
    tauxFauxCredits: creditsAccordes > 0 ? fauxCredits / creditsAccordes : 0,
  }
}

/**
 * Calibre les seuils SGS de façon déterministe et bornée.
 * Minimum de données : 3 crédits observés et 2 séquences.
 */
export function calibrerSeuilsSgs(
  maturites: Array<MaturiteSGSDetaillee | null | undefined>,
  seuilsActuels?: Partial<SeuilsSgs> | null,
): ResultatCalibrationSgs {
  const seuils = qualifierSeuilsSgs(seuilsActuels)
  const stats = analyserCreditsSgs(maturites, seuils)
  const ajustements: string[] = []
  const suivant: SeuilsSgs = { ...seuils }

  if (stats.sequences >= 2 && stats.creditsAccordes >= 3) {
    if (stats.tauxFauxCredits > 0.25) {
      const avantSeuil = suivant.seuilCreditGlobal
      suivant.seuilCreditGlobal = arrondiCle('seuilCreditGlobal', bornerCle('seuilCreditGlobal', suivant.seuilCreditGlobal + 2))
      if (suivant.seuilCreditGlobal !== avantSeuil) {
        ajustements.push(`Seuil de crédit SGS ${avantSeuil}→${suivant.seuilCreditGlobal} (taux de faux crédits ${Math.round(stats.tauxFauxCredits * 100)} %).`)
      }
      const avantCredit = suivant.creditMax
      suivant.creditMax = arrondiCle('creditMax', bornerCle('creditMax', suivant.creditMax - 0.03))
      if (suivant.creditMax !== avantCredit) {
        ajustements.push(`Crédit SGS max ${Math.round(avantCredit * 100)}→${Math.round(suivant.creditMax * 100)} %.`)
      }
      const avantElem = suivant.seuilElementFaible
      suivant.seuilElementFaible = arrondiCle('seuilElementFaible', bornerCle('seuilElementFaible', suivant.seuilElementFaible + 2))
      if (suivant.seuilElementFaible !== avantElem) {
        ajustements.push(`Seuil élément faible ${avantElem}→${suivant.seuilElementFaible}.`)
      }
    } else if (stats.tauxFauxCredits <= 0.1 && stats.creditsConfirmes >= 4) {
      const plafondAuto = SEUILS_SGS_DEFAUT.creditMax
      if (suivant.creditMax < plafondAuto) {
        const avant = suivant.creditMax
        suivant.creditMax = arrondiCle('creditMax', Math.min(plafondAuto, bornerCle('creditMax', suivant.creditMax + 0.02)))
        ajustements.push(`Crédit SGS max ${Math.round(avant * 100)}→${Math.round(suivant.creditMax * 100)} % (crédits confirmés, aucun faux crédit).`)
      }
    }
  }

  const calibre = qualifierSeuilsSgs(suivant)
  const modifie = (Object.keys(calibre) as Array<keyof SeuilsSgs>).some(k => calibre[k] !== seuils[k])
  if (!modifie && stats.creditsAccordes < 3 && stats.sequences < 2) {
    ajustements.push('Données insuffisantes : conserver les seuils actuels.')
  }
  return { seuils: calibre, ajustements, stats, modifie }
}

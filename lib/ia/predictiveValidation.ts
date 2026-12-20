// lib/ia/predictiveValidation.ts
// Backtest honnête des prédictions existantes (Lot 4 — Prédictif & Digital Twin).
// Ne définit AUCUN nouveau modèle : réutilise le moteur de prédiction existant
// `computeProfilPredictions` (régression linéaire + EWMA) et les utilitaires
// de vérification de `predictionLearning` (vérité terrain, MAE, biais).
// Principe : pour chaque point historique, on prédit 3m/6m avec uniquement
// l'information disponible à cette date, puis on compare à la réalisation.

import { canonicaliserHistoriqueQuotidien, computeProfilPredictions } from '@/lib/risque'
import {
  agregerMetriques,
  verifierPredictions,
  type PredictionEnregistree,
} from './predictionLearning'

export interface MetriquesBacktestHorizon {
  horizon: '3m' | '6m'
  n: number
  mae: number
  biais: number
  /** % d'observations réelles dans l'intervalle de confiance 95 % prédit. */
  couverture: number | null
}

export interface ResultatBacktestPredictif {
  nReleves: number
  horizons: {
    '3m': MetriquesBacktestHorizon
    '6m': MetriquesBacktestHorizon
  }
  avertissement?: string
  /** Moteur existant évalué (aucun nouveau modèle créé). */
  source: string
}

const MAX_POINTS_BACKTEST = 180

function vide(horizon: '3m' | '6m'): MetriquesBacktestHorizon {
  return { horizon, n: 0, mae: 0, biais: 0, couverture: null }
}

/**
 * Backtest walk-forward de `computeProfilPredictions` sur l'historique de score.
 * Retourne MAE, biais et couverture IC95 par horizon, ou un avertissement si
 * l'historique est trop court pour évaluer honnêtement le modèle.
 */
export function construireValidationPredictive(
  historique: Array<{ date: string; score: number }>,
  options: { maxPoints?: number; toleranceJours?: number; maintenant?: number } = {},
): ResultatBacktestPredictif {
  const canon = canonicaliserHistoriqueQuotidien(historique || [])
    .filter(h => Number.isFinite(h.score))
  const nReleves = canon.length
  const faireVide = (avertissement?: string): ResultatBacktestPredictif => ({
    nReleves,
    horizons: { '3m': vide('3m'), '6m': vide('6m') },
    avertissement,
    source: 'computeProfilPredictions (régression linéaire + EWMA existants)',
  })

  if (nReleves < 4) {
    return faireVide(
      'Historique insuffisant pour un backtest : au moins 4 relevés quotidiens sont nécessaires.',
    )
  }

  // Walk-forward : on limite aux derniers points pour garder l'UI réactive.
  const maxPoints = Math.max(4, Math.min(MAX_POINTS_BACKTEST, options.maxPoints ?? MAX_POINTS_BACKTEST))
  const serie = canon.length > maxPoints ? canon.slice(-maxPoints) : canon

  const predictions: PredictionEnregistree[] = []
  const intervalles = new Map<string, { lower: number; upper: number }>()

  // Au moins 2 points pour que le moteur de prédiction soit dans son régime normal.
  for (let i = 1; i < serie.length - 1; i++) {
    const passe = serie.slice(0, i + 1)
    const dernier = passe[passe.length - 1]
    const pred = computeProfilPredictions(passe, dernier.score)
    const id = `bt-${i}`
    predictions.push({
      id,
      aerodrome_id: 'backtest',
      predicted_at: dernier.date,
      pred_3m: pred.prediction_3m,
      pred_6m: pred.prediction_6m,
    })
    // Les intervalles 3m/6m sont globalement proportionnels ; on conserve
    // ceux du modèle existant pour vérifier la couverture empirique.
    intervalles.set(id, pred.prediction_interval_3m)
    intervalles.set(`${id}:6m`, pred.prediction_interval_6m)
  }

  if (predictions.length === 0) {
    return faireVide('Historique insuffisant pour générer des prédictions de backtest.')
  }

  // Réutilise la logique existante de vérification (horizon 3m/6m, tolérance).
  const maintenant = options.maintenant ?? Number.POSITIVE_INFINITY
  const verifications = verifierPredictions(
    predictions,
    serie.map(h => ({ date: h.date, score: h.score })),
    maintenant,
  )
  const agrege = agregerMetriques(verifications)

  const calculerHorizon = (horizon: '3m' | '6m'): MetriquesBacktestHorizon => {
    const m = agrege.find(x => x.horizon === horizon) ?? { horizon, n: 0, mae: 0, biais: 0 }
    const verifs = verifications.filter(v => v.horizon === horizon)
    if (verifs.length === 0) return { horizon, n: 0, mae: 0, biais: 0, couverture: null }

    let couverts = 0
    for (const v of verifs) {
      const ic = intervalles.get(horizon === '3m' ? v.id : `${v.id}:6m`)
      if (ic && v.reel >= ic.lower && v.reel <= ic.upper) couverts++
    }
    return {
      horizon,
      n: m.n,
      mae: m.mae,
      biais: m.biais,
      couverture: Math.round((couverts / verifs.length) * 100),
    }
  }

  const h3 = calculerHorizon('3m')
  const h6 = calculerHorizon('6m')
  const avertissement = h3.n === 0 && h6.n === 0
    ? 'Aucun horizon 3/6 mois atteint dans l’historique : impossible de comparer prédictions et réalisations.'
    : h3.n === 0
      ? 'Horizon 3 mois non atteint dans l’historique ; seul le backtest 6 mois est disponible.'
      : h6.n === 0
        ? 'Horizon 6 mois non atteint dans l’historique ; seul le backtest 3 mois est disponible.'
        : undefined

  return {
    nReleves,
    horizons: { '3m': h3, '6m': h6 },
    avertissement,
    source: 'computeProfilPredictions (régression linéaire + EWMA existants)',
  }
}

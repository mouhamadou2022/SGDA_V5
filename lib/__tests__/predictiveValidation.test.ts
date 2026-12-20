// lib/__tests__/predictiveValidation.test.ts
// Tests du backtest prédictif et de l'intégration Digital Twin (Lot 4) :
// - réutilisation de computeProfilPredictions / modelOrchestrator existants ;
// - backtest walk-forward honnête (MAE, biais, couverture IC95) ;
// - aucune création de nouveau modèle.

import type { Ecart, ProfilRisque, ScoreHistoryPoint } from '../store'
import { computeProfilPredictions } from '../risque'
import { modelOrchestrator } from '../ia/engines/modelOrchestrator'
import { construireValidationPredictive } from '../ia/predictiveValidation'
import {
  construireProjectionPredictive,
  leviersParDefaut,
  simulerJumeauNumerique,
} from '../ia/digitalTwin'

function makeProfil(overrides: Partial<ProfilRisque> = {}): ProfilRisque {
  return {
    aerodrome_id: 'LFOB',
    score_global: 70,
    niveau: 'faible',
    c1: 70, c2: 72, c3: 68, c4: 66, c5: 74,
    prediction_3m: 71,
    prediction_6m: 69,
    tendance: 'stable',
    computed_at: new Date().toISOString(),
    ...overrides,
  }
}

function serieMensuelle(n = 12, depart = 60, pente = 1): ScoreHistoryPoint[] {
  const out: ScoreHistoryPoint[] = []
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2025, i, 1, 10, 0, 0))
    out.push({
      date: d.toISOString(),
      score: depart + i * pente,
      c1: 60, c2: 60, c3: 60, c4: 60, c5: 60,
    })
  }
  return out
}

describe('construireValidationPredictive', () => {
  test('historique court : aucun chiffre inventé, avertissement explicite', () => {
    const r = construireValidationPredictive(serieMensuelle(3))
    expect(r.nReleves).toBe(3)
    expect(r.horizons['3m'].n).toBe(0)
    expect(r.horizons['6m'].n).toBe(0)
    expect(r.avertissement).toContain('insuffisant')
  })

  test('backtest walk-forward : produits des métriques réelles comparées aux réalisations', () => {
    const r = construireValidationPredictive(serieMensuelle(14, 60, -1))
    expect(r.nReleves).toBe(14)
    expect(r.horizons['3m'].n).toBeGreaterThan(0)
    expect(r.horizons['6m'].n).toBeGreaterThan(0)
    for (const h of ['3m', '6m'] as const) {
      const m = r.horizons[h]
      expect(Number.isFinite(m.mae)).toBe(true)
      expect(m.mae).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(m.biais)).toBe(true)
      expect(m.couverture).not.toBeNull()
      expect(m.couverture!).toBeGreaterThanOrEqual(0)
      expect(m.couverture!).toBeLessThanOrEqual(100)
    }
    expect(r.source).toContain('computeProfilPredictions')
  })

  test('la série canonique quotidienne déduplique les points du même jour', () => {
    const base = serieMensuelle(6)
    const doublon = [...base, { date: base[base.length - 1].date, score: 99 }]
    const r1 = construireValidationPredictive(base)
    const r2 = construireValidationPredictive(doublon)
    expect(r2.nReleves).toBe(r1.nReleves)
  })
})

describe('Digital Twin : réutilisation des modèles existants', () => {
  test('expose les projections du moteur existant et la sélection modelOrchestrator', () => {
    const profil = makeProfil()
    const historique = serieMensuelle(10, 62, 0.5)
    const leviers = leviersParDefaut(profil)
    const etat = simulerJumeauNumerique({ profil, ecarts: [], historique, leviers })

    const attenduPhysique = computeProfilPredictions(historique, profil.score_global)
    expect(etat.predictionPhysique).toEqual(attenduPhysique)

    const attenduSelection = modelOrchestrator.selectModel({
      profil,
      historicalLength: historique.length,
      hasEcarts: false,
    })
    expect(etat.selectionModele).toEqual(attenduSelection)

    const lignes = construireProjectionPredictive(etat)
    expect(lignes.map(l => l.horizon)).toEqual([3, 6, 12])
    for (const l of lignes) {
      expect(l.delta).toBe(l.scoreJumeau - l.scorePhysique)
    }
    expect(lignes[0].intervallePhysique).not.toBeNull()
    expect(lignes[0].intervalleJumeau).not.toBeNull()
    expect(lignes[2].intervallePhysique).toBeNull()
  })

  test('les leviers modifient la projection jumeau par rapport au physique', () => {
    const profil = makeProfil({ score_global: 60, c1: 60, c2: 60, c3: 60, c4: 60, c5: 60 })
    const historique = serieMensuelle(10, 55, 0.5)
    const base = simulerJumeauNumerique({
      profil, ecarts: [], historique, leviers: leviersParDefaut(profil),
    })
    const avecLeviers = simulerJumeauNumerique({
      profil,
      ecarts: [],
      historique,
      leviers: { ...leviersParDefaut(profil), c2: 95, renforcerFormation: true },
    })
    expect(avecLeviers.scoreJumeau).toBeGreaterThan(base.scoreJumeau)
    expect(construireProjectionPredictive(avecLeviers)[0].scoreJumeau)
      .toBeGreaterThanOrEqual(construireProjectionPredictive(base)[0].scoreJumeau)
  })

  test('l’historique de scores reste la seule entrée du backtest (pas de réseau)', () => {
    const ecarts: Ecart[] = []
    const profil = makeProfil()
    const etat = simulerJumeauNumerique({
      profil,
      ecarts,
      historique: [],
      leviers: leviersParDefaut(profil),
    })
    expect(etat.predictionJumeau.prediction_3m).toBe(etat.scoreJumeau)
    expect(etat.predictionJumeau.ensemble_confidence).toBe(20)
  })
})

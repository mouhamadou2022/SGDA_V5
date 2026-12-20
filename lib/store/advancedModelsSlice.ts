import { authFetch } from '@/lib/api/authFetch'
// lib/store/advancedModelsSlice.ts
// Zustand slice for AdvancedModelsManager (Random Forest + Graph Network)

import { advancedModels } from './models'
import { profilToFeatures } from '../risque/randomForest'
import type { ModelTrainingConfig, ModelPerformanceMetrics, RandomForestModelStored, RiskGraphStored, TrainingHistoryEntry, TrainingStats } from './models'
import type { AppStore, ProfilRisque } from '../store'
import type { PropagationResult, recommendActionsFromGraph } from '../risque/graphNetwork'
import { runBenchmark, persisterSelection, lireSelection, lireDernierOutcome, toBenchmarkSamples, MODELE_LABELS, isSelectionReliable, selectionBlockedMessage, minBenchmarkDatasetSize } from '../ia/benchmark'
import {
  DEFAULT_BENCHMARK_CONFIG,
  lireBenchmarkConfig,
  persisterBenchmarkConfig,
  validerBenchmarkConfig,
} from '../ia/benchmark'
import type { BenchmarkConfig } from '../ia/benchmark'
import type { BenchmarkOutcome, ModeleBenchmarkId } from '../ia/benchmark'

type RiskPropagationResult = {
  propagation: PropagationResult;
  recommendations: ReturnType<typeof recommendActionsFromGraph>;
} | null

// ============================================================
// Type pour les données de corrélation ML ↔ Profil de Risque
// ============================================================

export interface MLRiskCorrelationData {
  rfAccuracy: number
  avgRiskScore: number
  riskLevelDistribution: Record<string, number>
  aerodromeCount: number
  alignmentScore: number
  featureAlignment: Array<{ feature: string; importance: number; critere: string }>
  topFeatures: Array<{ name: string; importance: number }>
  convergenceScore: number
  latestTrainingDate: string | null
}

// ============================================================
// Slice
// ============================================================

export interface AdvancedModelsSlice {
  // State
  rfModelInfo: RandomForestModelStored | null
  graphModelInfo: RiskGraphStored | null
  modelTrainingConfig: ModelTrainingConfig
  modelMetrics: ModelPerformanceMetrics
  rfSamplesCount: number
  isTraining: boolean

  // Actions - Random Forest
  trainRandomForestModel: (nTrees?: number, maxDepth?: number) => void
  predictRisk: (profil: ProfilRisque) => { prediction: string; confidence: number } | null
  addTrainingSample: (profil: ProfilRisque, actualLevel?: 'critique' | 'eleve' | 'moyen' | 'faible', surveillanceId?: string) => void
  /** Hydrate le cache local IDB depuis ml_samples central (dédup surveillance_id). */
  hydrateMlSamplesFromCentral: () => Promise<number>
  /** Réentraîne les modèles en mémoire puis rafraîchit l'état Zustand. */
  ensureModelsReady: () => Promise<void>
  isHydratingMlSamples: boolean

  // Actions - Graph Network
  updateRiskGraph: (params: {
    aerodromes: Array<{ id: string; score_risque: number; type: string }>
    domaines: Array<{ code: string; score: number }>
    ecarts: Array<{ id: string; niveau_risque: string; domaine?: string; aerodrome_id: string }>
  }) => void
  getRiskPropagation: (aerodromeId: string) => RiskPropagationResult

  // Actions - Configuration
  setAutoTrainEnabled: (enabled: boolean) => void
  setTrainInterval: (hours: number) => void
  resetAdvancedModels: () => void
  refreshModelInfo: () => void

  // Training History
  getTrainingHistory: () => Promise<TrainingHistoryEntry[]>
  getTrainingStats: () => Promise<TrainingStats>
  exportTrainingHistoryCSV: () => Promise<string>

  // Nouveau : Corrélation ML ↔ Profil de Risque
  getMLRiskCorrelation: () => MLRiskCorrelationData

  // Benchmark ML — comparaison RF / XGBoost / LightGBM / CatBoost / MLP
  isBenchmarking: boolean
  benchmarkOutcome: BenchmarkOutcome | null
  activeModelId: ModeleBenchmarkId | null
  activeModelName: string | null
  activeModelTrainedAt: string | null
  /** Hyperparamètres par modèle, modifiables depuis l'interface. */
  benchmarkConfig: BenchmarkConfig
  runBenchmarkModels: () => Promise<BenchmarkOutcome | null>
  selectActiveModel: (modelId: ModeleBenchmarkId) => Promise<void>
  loadBenchmarkState: () => void
  setBenchmarkConfig: (config: BenchmarkConfig) => void

  // Cache interne pour getMLRiskCorrelation (évite infinite loop React)
  _mlCorrelationCache: MLRiskCorrelationData | null
  _mlCorrelationCacheKey: Record<string, ProfilRisque> | null
  _clearMLCorrelationCache: () => void
}

// C1-C5 labels for alignment mapping
const CRITERE_FEATURE_MAP: Record<string, string> = {
  score_global: 'Score Global',
  c1: 'C1 — Maturité SGS',
  c2: 'C2 — Réactivité PAC',
  c3: 'C3 — Conformité Technique',
  c4: 'C4 — Charge Critique',
  c5: 'C5 — Résilience',
  prediction_3m: 'Prédiction 3m',
  prediction_6m: 'Prédiction 6m',
}

export const createAdvancedModelsSlice = (
  set: (partial: AppStore | Partial<AppStore> | ((state: AppStore) => Partial<AppStore>)) => void,
  get: () => AppStore
): AdvancedModelsSlice => ({
  rfModelInfo: advancedModels.getRFModelInfo(),
  graphModelInfo: advancedModels.getGraphModelInfo(),
  modelTrainingConfig: advancedModels.getConfig(),
  modelMetrics: advancedModels.getMetrics(),
  rfSamplesCount: advancedModels.getSamplesCount(),
  isTraining: false,
  _mlCorrelationCache: null,
  _mlCorrelationCacheKey: null,
  _clearMLCorrelationCache: () => set({ _mlCorrelationCache: null, _mlCorrelationCacheKey: null }),

  isBenchmarking: false,
  benchmarkOutcome: null,
  activeModelId: lireSelection(),
  activeModelName: lireSelection() ? MODELE_LABELS[lireSelection()!] : null,
  activeModelTrainedAt: null,
  benchmarkConfig: lireBenchmarkConfig() ?? DEFAULT_BENCHMARK_CONFIG,
  isHydratingMlSamples: false,

  hydrateMlSamplesFromCentral: async () => {
    // Best-effort, jamais bloquant : un poste sans réseau garde son cache local.
    if (typeof window === 'undefined') return 0
    if (get().isHydratingMlSamples) return 0
    set({ isHydratingMlSamples: true })
    try {
      const res = await authFetch('/api/ia/ml-samples?select=samples&limit=1000')
      if (!res.ok) return 0
      const data = await res.json()
      const samples = Array.isArray(data?.samples) ? data.samples : []
      const added = await advancedModels.hydrateFromCentral(samples)
      // Le compteur Zustand est initialisé AVANT le chargement asynchrone des
      // échantillons déjà présents en IndexedDB. Si le poste possède déjà ses
      // échantillons, `hydrateFromCentral` n'ajoute rien (dédoublonnage par
      // surveillance_id) et le compteur restait figé à 0 : le module affichait
      // « Benchmark ML indisponible (0 disponibles) » alors que les échantillons
      // existaient. On resynchronise donc systématiquement sur la source réelle.
      const count = advancedModels.getSamplesCount()
      if (count !== get().rfSamplesCount) set({ rfSamplesCount: count })
      // Garantit que les modèles sont entraînés en mémoire AVANT le rafraîchissement
      // des métadonnées par le module (sinon rfModelInfo restait null → tuiles à 0
      // et « Dernier entraînement : jamais »).
      await advancedModels.rehydrateModels()
      return added
    } catch {
      return 0
    } finally {
      set({ isHydratingMlSamples: false })
    }
  },

  ensureModelsReady: async () => {
    await advancedModels.rehydrateModels()
    get().refreshModelInfo()
  },

  runBenchmarkModels: async () => {
    const samples = advancedModels.getSamples()
    // Le holdout (25 % en test) doit laisser MIN_TRAIN_SAMPLES à
    // l'entraînement : 10 échantillons ne suffisent pas (7 en train → échec RF).
    if (samples.length < minBenchmarkDatasetSize()) return null
    const config = get().benchmarkConfig
    set({ isBenchmarking: true })
    try {
      // Ordre canonique des features (identique au RF et à modelActive) :
      // les échantillons hydratés depuis Supabase jsonb n'ont pas forcément
      // le même ordre de clés que profilToFeatures. Sans cet ordre explicite,
      // le benchmark et le modèle actif pouvaient recevoir des colonnes permutées.
      const ordreFeatures = Object.keys(profilToFeatures({
        score_global: 0, c1: 0, c2: 0, c3: 0, c4: 0, c5: 0,
        tendance: 'stable', prediction_3m: 0, prediction_6m: 0,
      }))
      const rawOutcome = await runBenchmark(toBenchmarkSamples(samples, ordreFeatures), { config })
      // Garde statistique (M2) : test microscopique → pas de sélection auto.
      // Le benchmark s'affiche (transparence) mais ne pilote pas les prédictions.
      if (!isSelectionReliable(rawOutcome.datasetSize, rawOutcome.testSize)) {
        const outcome: BenchmarkOutcome = {
          ...rawOutcome,
          autoSelected: false,
          selectionBlockedReason: selectionBlockedMessage(rawOutcome.datasetSize, rawOutcome.testSize),
        }
        set({ benchmarkOutcome: outcome, isBenchmarking: false })
        return outcome
      }
      const outcome: BenchmarkOutcome = { ...rawOutcome, autoSelected: true, selectionBlockedReason: null }
      set({ benchmarkOutcome: outcome, isBenchmarking: false })
      // Sélection automatique du meilleur modèle + entraînement sur tout le dataset
      // (métriques affichées restent celles du holdout — cf. outcome.testSize).
      if (outcome.bestModelId) {
        await advancedModels.trainActiveModel(outcome.bestModelId, config)
        persisterSelection(outcome.bestModelId)
        const active = advancedModels.getActiveModelInfo()
        set({
          activeModelId: outcome.bestModelId,
          activeModelName: MODELE_LABELS[outcome.bestModelId],
          activeModelTrainedAt: active?.trainedAt ?? null,
        })
      }
      return outcome
    } catch (error) {
      console.error('[AdvancedModels] Benchmark error:', error)
      set({ isBenchmarking: false })
      return null
    }
  },

  selectActiveModel: async (modelId) => {
    set({ isBenchmarking: true })
    try {
      const config = get().benchmarkConfig
      await advancedModels.trainActiveModel(modelId, config)
      persisterSelection(modelId)
      const active = advancedModels.getActiveModelInfo()
      set({
        activeModelId: modelId,
        activeModelName: MODELE_LABELS[modelId],
        activeModelTrainedAt: active?.trainedAt ?? null,
        isBenchmarking: false,
      })
    } catch (error) {
      console.error('[AdvancedModels] selectActiveModel error:', error)
      set({ isBenchmarking: false })
    }
  },

  loadBenchmarkState: () => {
    const selected = lireSelection()
    set({
      activeModelId: selected,
      activeModelName: selected ? MODELE_LABELS[selected] : null,
      activeModelTrainedAt: advancedModels.getActiveModelInfo()?.trainedAt ?? null,
      benchmarkConfig: lireBenchmarkConfig() ?? get().benchmarkConfig,
      // Le dernier benchmark est persisté (localStorage) mais n'était jamais
      // restauré : après chaque rechargement le module affichait « Aucun
      // benchmark effectué » et les métriques calculées disparaissaient.
      benchmarkOutcome: lireDernierOutcome(),
    })
  },

  setBenchmarkConfig: (config) => {
    const valid = validerBenchmarkConfig(config)
    persisterBenchmarkConfig(valid)
    set({ benchmarkConfig: valid })
  },

  trainRandomForestModel: async (nTrees = 10, maxDepth = 4) => {
    set({ isTraining: true })
    try {
      await advancedModels.trainRandomForest(nTrees, maxDepth)
      const info = advancedModels.getRFModelInfo()
      set({
        rfModelInfo: info,
        modelMetrics: advancedModels.getMetrics(),
        rfSamplesCount: advancedModels.getSamplesCount(),
        isTraining: false,
      })
    } catch (error) {
      console.error('[AdvancedModels] Training error:', error)
      set({ isTraining: false })
    }
  },

  predictRisk: (profil) => {
    return advancedModels.predict(profil)
  },

  addTrainingSample: (profil, actualLevel, surveillanceId) => {
    advancedModels.addTrainingSample(profil, actualLevel, surveillanceId)
    set({ rfSamplesCount: advancedModels.getSamplesCount() })
  },

  updateRiskGraph: (params) => {
    advancedModels.updateRiskGraph(params)
    const info = advancedModels.getGraphModelInfo()
    set({ graphModelInfo: info })
  },

  getRiskPropagation: (aerodromeId) => {
    return advancedModels.getRiskPropagation(aerodromeId)
  },

  setAutoTrainEnabled: (enabled) => {
    advancedModels.setAutoTrainEnabled(enabled)
    set({ modelTrainingConfig: advancedModels.getConfig() })
  },

  setTrainInterval: (hours) => {
    advancedModels.setTrainInterval(hours)
    set({ modelTrainingConfig: advancedModels.getConfig() })
  },

  resetAdvancedModels: () => {
    advancedModels.resetModels()
    set({
      rfModelInfo: null,
      graphModelInfo: null,
      modelMetrics: advancedModels.getMetrics(),
      rfSamplesCount: 0,
    })
  },

  refreshModelInfo: () => {
    const active = advancedModels.getActiveModelInfo()
    set({
      rfModelInfo: advancedModels.getRFModelInfo(),
      graphModelInfo: advancedModels.getGraphModelInfo(),
      modelTrainingConfig: advancedModels.getConfig(),
      modelMetrics: advancedModels.getMetrics(),
      rfSamplesCount: advancedModels.getSamplesCount(),
      // Le modèle sélectionné est ré-entraîné en mémoire à l'hydratation :
      // on reflète son état réel (« dernier entraînement actif ») au lieu de
      // laisser une pastille « actif » sans instance derrière.
      ...(active
        ? {
            activeModelId: active.modelId,
            activeModelName: active.nom,
            activeModelTrainedAt: active.trainedAt,
          }
        : {}),
    })
  },

  getTrainingHistory: async () => {
    return advancedModels.getTrainingHistory()
  },

  getTrainingStats: async () => {
    return advancedModels.getTrainingStats()
  },

  exportTrainingHistoryCSV: async () => {
    return advancedModels.exportTrainingHistoryCSV()
  },

  getMLRiskCorrelation: () => {
    const state = get()
    const profils = state.profilsRisque as Record<string, ProfilRisque> | undefined
    // Retourner le cache si les entrées n'ont pas changé (même référence profilsRisque)
    if (profils === get()._mlCorrelationCacheKey && get()._mlCorrelationCache) {
      return get()._mlCorrelationCache!
    }
    const rfInfo = advancedModels.getRFModelInfo()
    const metrics = advancedModels.getMetrics()
    const samplesCount = advancedModels.getSamplesCount()

    const rfAccuracy = metrics?.random_forest?.accuracy ?? (rfInfo?.accuracy ?? 0)
    const aerodromeCount = profils ? Object.keys(profils).length : 0

    // Niveau de risque moyen
    const scores = profils ? Object.values(profils).map(p => p.score_global) : []
    const avgRiskScore = scores.length > 0
      ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
      : 0

    // Distribution par niveau
    const riskLevelDistribution: Record<string, number> = { critique: 0, eleve: 0, moyen: 0, faible: 0 }
    if (profils) {
      Object.values(profils).forEach(p => {
        if (p.niveau in riskLevelDistribution) riskLevelDistribution[p.niveau]++
      })
    }

    // Alignment entre feature importance et C1-C5
    const featureImportance = rfInfo?.feature_importance ?? {}
    const featureAlignment: Array<{ feature: string; importance: number; critere: string }> = []
    // Les importances du Random Forest sont des baisses d'impureté brutes : leur
    // somme n'est pas 1. Sans normalisation, les barres pouvaient dépasser 100 %
    // et l'« Alignement C1-C5 » affichait 145 %.
    const importanceTotal = Object.values(featureImportance).reduce((a, b) => a + b, 0)
    let alignmentSum = 0
    let criteresWeightSum = 0

    Object.entries(featureImportance).forEach(([feature, importance]) => {
      const critere = CRITERE_FEATURE_MAP[feature] || feature.replace(/_/g, ' ')
      const weight = importanceTotal > 0 ? importance / importanceTotal : 0
      if (feature in CRITERE_FEATURE_MAP && ['c1','c2','c3','c4','c5'].includes(feature)) {
        // Higher alignment when feature importance matches actual risk contribution
        const riskValue = profils
          ? Object.values(profils).reduce((sum, p) => sum + ((p as unknown as Record<string, number>)[feature] ?? 0), 0) /
            Math.max(1, Object.keys(profils).length)
          : 50
        alignmentSum += weight * (riskValue / 100)
        criteresWeightSum += weight
      }
      featureAlignment.push({ feature, importance: weight * 100, critere })
    })

    // Moyenne pondérée des niveaux C1-C5, pondérée par l'importance que le RF
    // leur accorde réellement (et non divisée par 5 dimensions arbitraires).
    const alignmentScore = criteresWeightSum > 0
      ? Math.round(Math.max(0, Math.min(1, alignmentSum / criteresWeightSum)) * 100)
      : 0

    // Convergence score: correlation entre confiance ML et niveau de risque
    const convergenceScore = (rfAccuracy > 0 && scores.length > 0)
      ? Math.round((rfAccuracy * 100 + (scores.length > 0 ? 100 - Math.abs(avgRiskScore - 50) / 50 * 100 : 0)) / 2)
      : 0

    // Top features (importance normalisée en % du total)
    const topFeatures = Object.entries(featureImportance)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([name, importance]) => ({
        name,
        importance: importanceTotal > 0 ? (importance / importanceTotal) * 100 : 0,
      }))

    const result: MLRiskCorrelationData = {
      rfAccuracy: rfInfo ? rfInfo.accuracy : 0,
      avgRiskScore,
      riskLevelDistribution,
      aerodromeCount,
      alignmentScore,
      featureAlignment,
      topFeatures,
      convergenceScore,
      latestTrainingDate: rfInfo?.trained_at ?? null,
    }
    // Mettre en cache
    get()._mlCorrelationCache = result
    get()._mlCorrelationCacheKey = profils ?? null
    return result
  },
})

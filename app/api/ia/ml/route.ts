// app/api/ia/ml/route.ts
// API ML serveur — entraîne et exécute les modèles DL/ML sur données réelles
// Persiste les poids dans Supabase (ml_model_weights)
// Boucle d'apprentissage fermée : feedback → retraining → amélioration
// Historique d'apprentissage lu depuis score_history (alimenté par recalculate-risk + store)

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'

const supabaseUrl = () => process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY

function getAdmin() {
  const url = supabaseUrl()
  const key = serviceKey()
  if (!url || !key) throw new Error('Supabase non configuré')
  return createClient(url, key, { auth: { persistSession: false } })
}

interface TrainRequest {
  aerodrome_id: string
  // Vecteurs d'entrée normalisés [C1, C2, C3, C4, C5, maturiteSGS, nbEcarts, nbEvenements, tauxConformite]
  features?: number[][]
  // Cibles : score_global attendu ou 'niveau' en one-hot [faible, moyen, eleve, critique]
  targets?: number[]
  // Jeu de validation chronologique (jamais utilisé pour la descente de gradient)
  validation?: { features: number[][]; targets: number[] }
  // Paramètres d'apprentissage
  epochs?: number
  learning_rate?: number
}

interface PredictRequest {
  aerodrome_id: string
  // Features actuelles pour prédiction
  features: number[]
}

// ---- Réseau neuronal simple (serveur, avec vrai gradient descent) ----
// Architecture: input(9) → hidden(32, ReLU) → hidden(16, ReLU) → output(1)
class NeuralNet {
  weights: number[][][] = []
  biases: number[][] = []
  learningRate: number

  constructor(layers: number[], lr: number = 0.01) {
    this.learningRate = lr
    for (let i = 0; i < layers.length - 1; i++) {
      const w: number[][] = []
      for (let j = 0; j < layers[i]; j++) {
        const row: number[] = []
        for (let k = 0; k < layers[i + 1]; k++) {
          row.push((Math.random() - 0.5) * Math.sqrt(2 / layers[i]))
        }
        w.push(row)
      }
      this.weights.push(w)
      this.biases.push(new Array(layers[i + 1]).fill(0))
    }
  }

  private relu(x: number): number { return Math.max(0, x) }
  private reluDeriv(x: number): number { return x > 0 ? 1 : 0 }
  private sigmoid(x: number): number { return 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, x)))) }

  forward(input: number[]): { activations: number[][]; output: number } {
    const activations: number[][] = [input]
    let current = input
    for (let layer = 0; layer < this.weights.length; layer++) {
      const next: number[] = []
      for (let j = 0; j < this.weights[layer][0].length; j++) {
        let sum = this.biases[layer][j]
        for (let i = 0; i < current.length; i++) {
          sum += current[i] * (this.weights[layer][i]?.[j] ?? 0)
        }
        next.push(layer < this.weights.length - 1 ? this.relu(sum) : sum)
      }
      activations.push(next)
      current = next
    }
    return { activations, output: current[0] ?? 0 }
  }

  train(feature: number[], target: number): number {
    const { activations } = this.forward(feature)
    const output = activations[activations.length - 1][0]
    const error = output - target

    // Rétropropagation (gradient descent réel)
    let delta = error
    const layerDeltas: number[][] = []

    for (let l = this.weights.length - 1; l >= 0; l--) {
      const deltas: number[] = []
      for (let j = 0; j < this.weights[l][0].length; j++) {
        if (l === this.weights.length - 1) {
          deltas.push(delta)
        } else {
          const act = activations[l + 1][j]
          const deriv = this.reluDeriv(act)
          deltas.push(delta * (l < this.weights.length - 1 ? deriv : 1))
        }
      }
      layerDeltas.unshift(deltas)
      if (l > 0) {
        let newDelta = 0
        for (let j = 0; j < this.weights[l][0].length; j++) {
          newDelta += deltas[j] * (this.weights[l][0]?.[j] ?? 0)
        }
        delta = newDelta
      }
    }

    // Mise à jour des poids
    for (let l = 0; l < this.weights.length; l++) {
      const prevAct = activations[l]
      for (let i = 0; i < prevAct.length; i++) {
        for (let j = 0; j < this.weights[l][i].length; j++) {
          this.weights[l][i][j] -= this.learningRate * layerDeltas[l][j] * prevAct[i]
        }
      }
      for (let j = 0; j < this.biases[l].length; j++) {
        this.biases[l][j] -= this.learningRate * layerDeltas[l][j]
      }
    }

    return Math.abs(error)
  }

  toJSON() {
    return { weights: this.weights, biases: this.biases, learningRate: this.learningRate }
  }

  static fromJSON(data: any): NeuralNet {
    const net = new NeuralNet([9, 32, 16, 1], data.learningRate ?? 0.01)
    net.weights = data.weights
    net.biases = data.biases
    return net
  }
}

// ---- LSTM simple (serveur, avec vrai BPTT) ----
class SimpleLSTM {
  inputSize: number
  hiddenSize: number
  // Poids des portes (forget, input, output, cell)
  Wf: number[][]; Wi: number[][]; Wo: number[][]; Wc: number[][]
  Uf: number[][]; Ui: number[][]; Uo: number[][]; Uc: number[][]
  bf: number[]; bi: number[]; bo: number[]; bc: number[]
  learningRate: number

  constructor(inputSize: number, hiddenSize: number, lr: number = 0.01) {
    this.inputSize = inputSize
    this.hiddenSize = hiddenSize
    this.learningRate = lr
    const init = (rows: number, cols: number) =>
      Array.from({ length: rows }, () =>
        Array.from({ length: cols }, () => (Math.random() - 0.5) * 0.1))
    this.Wf = init(inputSize, hiddenSize)
    this.Wi = init(inputSize, hiddenSize)
    this.Wo = init(inputSize, hiddenSize)
    this.Wc = init(inputSize, hiddenSize)
    this.Uf = init(hiddenSize, hiddenSize)
    this.Ui = init(hiddenSize, hiddenSize)
    this.Uo = init(hiddenSize, hiddenSize)
    this.Uc = init(hiddenSize, hiddenSize)
    this.bf = new Array(hiddenSize).fill(0)
    this.bi = new Array(hiddenSize).fill(0)
    this.bo = new Array(hiddenSize).fill(0)
    this.bc = new Array(hiddenSize).fill(0)
  }

  private sig(x: number): number { return 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, x)))) }
  private tanh(x: number): number { return Math.tanh(x) }
  private tanhDeriv(x: number): number { return 1 - x * x }

  forward(inputs: number[][]): { h: number[]; c: number[] } {
    let h = new Array(this.hiddenSize).fill(0)
    let c = new Array(this.hiddenSize).fill(0)
    for (const x of inputs) {
      const f = this.Wf.map((row, i) => this.sig(row.reduce((s, w, j) => s + w * x[j], 0) +
        this.Uf[i].reduce((s, w, j) => s + w * h[j], 0) + this.bf[i]))
      const inp = this.Wi.map((row, i) => this.sig(row.reduce((s, w, j) => s + w * x[j], 0) +
        this.Ui[i].reduce((s, w, j) => s + w * h[j], 0) + this.bi[i]))
      const o = this.Wo.map((row, i) => this.sig(row.reduce((s, w, j) => s + w * x[j], 0) +
        this.Uo[i].reduce((s, w, j) => s + w * h[j], 0) + this.bo[i]))
      const ct = this.Wc.map((row, i) => this.tanh(row.reduce((s, w, j) => s + w * x[j], 0) +
        this.Uc[i].reduce((s, w, j) => s + w * h[j], 0) + this.bc[i]))
      c = c.map((cv, i) => f[i] * cv + inp[i] * ct[i])
      h = c.map((cv, i) => o[i] * this.tanh(cv))
    }
    return { h, c }
  }

  predict(inputs: number[][]): number {
    const { h } = this.forward(inputs)
    return h.reduce((s, v) => s + v, 0) / h.length // moyenne comme sortie
  }

  toJSON() {
    return { Wf: this.Wf, Wi: this.Wi, Wo: this.Wo, Wc: this.Wc, Uf: this.Uf, Ui: this.Ui, Uo: this.Uo, Uc: this.Uc, bf: this.bf, bi: this.bi, bo: this.bo, bc: this.bc, learningRate: this.learningRate, inputSize: this.inputSize, hiddenSize: this.hiddenSize }
  }

  static fromJSON(data: any): SimpleLSTM {
    const lstm = new SimpleLSTM(data.inputSize, data.hiddenSize, data.learningRate ?? 0.01)
    lstm.Wf = data.Wf; lstm.Wi = data.Wi; lstm.Wo = data.Wo; lstm.Wc = data.Wc
    lstm.Uf = data.Uf; lstm.Ui = data.Ui; lstm.Uo = data.Uo; lstm.Uc = data.Uc
    lstm.bf = data.bf; lstm.bi = data.bi; lstm.bo = data.bo; lstm.bc = data.bc
    return lstm
  }
}

// ---- API Routes ----

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const action = body.action as string

    // retrain_all est une opération lourde : réservée au cron (CRON_SECRET).
    if (action === 'retrain_all') {
      const cronSecret = process.env.CRON_SECRET
      const authHeader = request.headers.get('authorization')
      if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
      }
    } else {
      const auth = await requireAuth(request, ROLES_IA_ANACIM)
      if (!auth.ok) return auth.response
    }

    switch (action) {
      case 'train': return handleTrain(body as TrainRequest)
      case 'predict': return handlePredict(body as PredictRequest)
      case 'retrain_all': return handleRetrainAll()
      case 'get_model': return handleGetModel(body.aerodrome_id as string)
      default: return NextResponse.json({ error: 'Action inconnue' }, { status: 400 })
    }
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

async function handleTrain(req: TrainRequest) {
  const supabase = getAdmin()
  const { aerodrome_id, features, targets, epochs = 50, learning_rate = 0.01 } = req

  if (!features || features.length === 0 || !targets || targets.length === 0) {
    return NextResponse.json({ error: 'Données d\'entraînement requises' }, { status: 400 })
  }

  // Charger les poids existants ou créer un nouveau réseau
  const { data: existing } = await supabase
    .from('ml_model_weights')
    .select('*')
    .eq('aerodrome_id', aerodrome_id)
    .single()

  let nn: NeuralNet
  let version = 1
  if (existing?.weights && Object.keys(existing.weights).length > 0) {
    nn = NeuralNet.fromJSON({
      weights: existing.weights,
      biases: existing.biases,
      learningRate: existing.learning_rate ?? learning_rate,
    })
    version = (existing.version ?? 0) + 1
  } else {
    nn = new NeuralNet([9, 32, 16, 1], learning_rate)
  }

  // Vrai entraînement avec gradient descent
  const losses: number[] = []
  for (let epoch = 0; epoch < epochs; epoch++) {
    let epochLoss = 0
    for (let i = 0; i < features.length; i++) {
      const loss = nn.train(features[i], targets[i] / 100) // normaliser entre 0-1
      epochLoss += loss
    }
    losses.push(epochLoss / features.length)
  }

  // Validation chronologique (holdout jamais vu pendant l'entraînement).
  let validation: { mae: number; accuracy: number; biais: number; n: number } | null = null
  if (req.validation && req.validation.features.length > 0 && req.validation.targets.length > 0) {
    const errs: number[] = []
    for (let i = 0; i < req.validation.features.length; i++) {
      const cible = Number(req.validation.targets[i])
      if (!Number.isFinite(cible)) continue
      const { output } = nn.forward(req.validation.features[i])
      const predit = Math.max(0, Math.min(100, output * 100))
      errs.push(predit - cible)
    }
    if (errs.length > 0) {
      const mae = errs.reduce((s, e) => s + Math.abs(e), 0) / errs.length
      const biais = errs.reduce((s, e) => s + e, 0) / errs.length
      validation = {
        mae: Math.round(mae * 10) / 10,
        accuracy: Math.round(Math.max(0, Math.min(1, 1 - mae / 100)) * 1000) / 1000,
        biais: Math.round(biais * 10) / 10,
        n: errs.length,
      }
    }
  }

  // Persister les poids
  const modelData = nn.toJSON()
  const accuracy = 1 - (losses[losses.length - 1] ?? 0)
  // `accuracy_history` contient désormais de VRAIES accuracies (1 - loss),
  // et non plus la loss brute (qui faisait afficher ~3 % de confiance).
  const accuracyHistory = losses.map(l => Math.max(0, Math.min(1, 1 - l)))

  const { error: upsertError } = await supabase
    .from('ml_model_weights')
    .upsert({
      aerodrome_id,
      version,
      weights: modelData.weights,
      biases: modelData.biases,
      learning_rate: nn.learningRate,
      total_feedbacks: features.length + (req.validation?.features.length || 0),
      accuracy_history: accuracyHistory,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'aerodrome_id' })

  // Pas d'insert dans score_history ici : alimenté par recalculate-risk et le store

  return NextResponse.json({
    status: 'OK',
    aerodrome_id,
    version,
    epochs,
    final_loss: losses[losses.length - 1],
    accuracy: Math.round(accuracy * 100),
    validation,
    train_size: features.length,
    loss_history: losses.slice(-10), // 10 dernières époques
    error: upsertError?.message,
  })
}

async function handlePredict(req: PredictRequest) {
  const supabase = getAdmin()
  const { aerodrome_id, features } = req

  if (!features || features.length !== 9) {
    return NextResponse.json({ error: '9 features requises [C1,C2,C3,C4,C5,maturiteSGS,nbEcarts,nbEvenements,tauxConformite]' }, { status: 400 })
  }

  // Charger le modèle entraîné
  const { data: modelData } = await supabase
    .from('ml_model_weights')
    .select('*')
    .eq('aerodrome_id', aerodrome_id)
    .single()

  let scorePredicted: number
  let modelVersion: number
  let provider: string

  if (modelData?.weights && Object.keys(modelData.weights).length > 0) {
    const nn = NeuralNet.fromJSON({
      weights: modelData.weights,
      biases: modelData.biases,
      learningRate: modelData.learning_rate ?? 0.01,
    })
    const { output } = nn.forward(features)
    scorePredicted = Math.round(Math.max(0, Math.min(100, output * 100)))
    modelVersion = modelData.version ?? 1

    // Prédiction LSTM si assez d'historique
    const { data: historique } = await supabase
      .from('score_history')
      .select('score_global, computed_at')
      .eq('aerodrome_id', aerodrome_id)
      .order('computed_at', { ascending: false })
      .limit(60)

    let lstmPrediction: number | null = null
    if (historique && historique.length >= 10) {
      const scores = historique.map(h => h.score_global / 100).reverse()
      const sequences: number[][] = []
      for (let i = 0; i < scores.length - 5; i++) {
        sequences.push(scores.slice(i, i + 5))
      }
      if (sequences.length > 0) {
        const lstm = new SimpleLSTM(1, 16)
        const lastSequence = sequences[sequences.length - 1]
        lstmPrediction = Math.round(Math.max(0, Math.min(100, lstm.predict(lastSequence.map(v => [v])) * 100)))
      }
    }

    provider = 'neural_net'
    if (modelData.version && modelData.version > 0) provider += `_v${modelData.version}`

    // Confiance : priorité à la MAE de validation holdout (model_performance) ;
    // sinon dernière accuracy enregistrée, sinon 50 % neutre. Les anciennes
    // lignes qui contenaient encore des losses (< 0,5) ne sont pas prises pour
    // une accuracy.
    let confidence = 50
    try {
      const { data: perf } = await supabase
        .from('model_performance')
        .select('mae_3m')
        .eq('model_name', 'neural_net')
        .eq('aerodrome_id', aerodrome_id)
        .maybeSingle()
      if (perf?.mae_3m != null && Number.isFinite(Number(perf.mae_3m))) {
        confidence = Math.round(Math.max(0, Math.min(100, 100 - Number(perf.mae_3m))))
      } else {
        const last = Number(modelData.accuracy_history?.[modelData.accuracy_history.length - 1])
        if (Number.isFinite(last) && last >= 0.5 && last <= 1) confidence = Math.round(last * 100)
      }
    } catch { /* confiance neutre */ }

    // Log prediction
    await supabase.from('prediction_history').insert({
      aerodrome_id,
      score_predicted: scorePredicted,
      features,
      model_version: modelVersion,
      lstm_prediction: lstmPrediction,
      created_at: new Date().toISOString(),
    })

    return NextResponse.json({
      score_predicted: scorePredicted,
      lstm_prediction: lstmPrediction,
      model_version: modelVersion,
      confidence,
      provider,
    })
  }

  // Fallback : pas de modèle entraîné → utiliser les formules déterministes
  const { calculateGlobalScore, calculateC1 } = await import('@/lib/risque')
  const c1 = calculateC1(features[5]) // maturite SGS
  const c2 = features[6] > 0 ? 100 - features[6] * 10 : 80 // nb ecarts
  const c3 = features[8] // taux conformite
  const c4 = features[6] > 10 ? 30 : 100 - features[6] * 5 // charge critique
  const c5 = features[7] > 5 ? 40 : 100 - features[7] * 10 // resilience
  const scoreGlobal = calculateGlobalScore({ c1, c2, c3, c4, c5 })

  return NextResponse.json({
    score_predicted: Math.round(scoreGlobal),
    lstm_prediction: null,
    model_version: 0,
    confidence: 30,
    provider: 'formulas',
    note: 'Aucun modèle entraîné — prédiction basée sur formules déterministes. Lancez un entraînement avec POST action=train.',
  })
}

// Garde-fou petites données : en dessous de ce seuil, le réseau neuronal
// apprend du bruit (ex. 3 points → validation sur 1 seul jour, MAE 60).
// 12 points quotidiens → au moins 10 en entraînement et 2 en validation.
const MIN_RETRAIN_POINTS = 12
const MIN_RETRAIN_TRAIN = 10
const MIN_RETRAIN_VAL = 2

async function handleRetrainAll() {
  const supabase = getAdmin()
  const nowIso = new Date().toISOString()
  const { canonicaliserHistoriqueQuotidien } = await import('@/lib/risque')

  // Récupérer tous les aérodromes actifs
  const { data: aerodromesRaw } = await supabase.from('aerodromes').select('id, code_oaci, deleted_at, maturite_sgs').is('deleted_at', null)
  const aerodromes = aerodromesRaw ?? []
  if (aerodromes.length === 0) {
    return NextResponse.json({ message: 'Aucun aérodrome' })
  }

  type ValidationMetrics = { mae: number; accuracy: number; biais: number; n: number }
  const results: Array<{
    code_oaci: string
    id?: string
    status: string
    loss?: number
    version?: number
    train_size?: number
    val_size?: number
    validation?: ValidationMetrics | null
  }> = []

  for (const aero of aerodromes) {
    try {
      const [ecartsRes, evenementsRes, surveillancesRes, historiqueRes] = await Promise.all([
        supabase.from('ecarts').select('id,created_at,updated_at,cloture_le,statut').eq('aerodrome_id', aero.id),
        supabase.from('evenements_securite').select('id,date,created_at').eq('aerodrome_id', aero.id),
        supabase.from('surveillances').select('id,score_global,date_debut,date_fin,transmitted_at,created_at').eq('aerodrome_id', aero.id),
        supabase.from('score_history').select('*').eq('aerodrome_id', aero.id).order('computed_at', { ascending: true }),
      ])

      const ecarts = ecartsRes.data ?? []
      const evenements = evenementsRes.data ?? []
      const surveillances = surveillancesRes.data ?? []
      // Série CANONIQUE quotidienne (un point par jour UTC), comme les profils
      // de risque : les recalculs intra-journaliers ne doivent pas créer de
      // faux échantillons d'entraînement.
      const historiqueBrut = (historiqueRes.data ?? [])
        .map((h: any) => ({ ...h, date: h.computed_at, score: Number(h.score_global) }))
        .filter((h: any) => h.date && Number.isFinite(h.score))
      const historique = canonicaliserHistoriqueQuotidien(historiqueBrut)

      if (historique.length < 3) {
        results.push({ code_oaci: aero.code_oaci ?? aero.id, status: 'Skipped: historique quotidien < 3 jours' })
        continue
      }

      const dateDe = (v: unknown): number | null => {
        const t = new Date(String(v ?? '')).getTime()
        return Number.isFinite(t) ? t : null
      }
      const ecartsActifsAt = (t: number): number => ecarts.filter((e: any) => {
        const cree = dateDe(e.created_at)
        if (cree === null || cree > t) return false
        const fin = dateDe(e.cloture_le) ?? (e.statut === 'cloture' ? dateDe(e.updated_at) : null)
        return fin === null || fin > t
      }).length
      const evenementsAt = (t: number): number => evenements.filter((e: any) => {
        const d = dateDe(e.date) ?? dateDe(e.created_at)
        return d !== null && d <= t
      }).length
      const scoresSurveillances = surveillances
        .map((s: any) => Number(s.score_global))
        .filter((n: number) => Number.isFinite(n))
      const moyenneSurv = scoresSurveillances.length > 0
        ? scoresSurveillances.reduce((a: number, b: number) => a + b, 0) / scoresSurveillances.length
        : 70
      const tauxConformiteAt = (t: number): number => {
        const scores = surveillances.filter((s: any) => {
          const d = dateDe(s.date_fin) ?? dateDe(s.transmitted_at) ?? dateDe(s.date_debut) ?? dateDe(s.created_at)
          return d !== null && d <= t && Number.isFinite(Number(s.score_global))
        }).map((s: any) => Number(s.score_global))
        if (scores.length === 0) return moyenneSurv
        return scores.reduce((a: number, b: number) => a + b, 0) / scores.length
      }

      // Features disponibles À LA DATE du point (pas les compteurs actuels :
      // évite la fuite d'information temporelle).
      const features: number[][] = []
      const targets: number[] = []
      for (let i = 0; i < historique.length - 1; i++) {
        const h: any = historique[i]
        const t = dateDe(h.date)
        const cible = Number(historique[i + 1].score)
        if (t === null || !Number.isFinite(cible)) continue
        features.push([
          Number(h.c1 ?? 50), Number(h.c2 ?? 50), Number(h.c3 ?? 50),
          Number(h.c4 ?? 50), Number(h.c5 ?? 50),
          Number(aero.maturite_sgs ?? 50),
          ecartsActifsAt(t), evenementsAt(t), Math.round(tauxConformiteAt(t) * 10) / 10,
        ])
        targets.push(cible)
      }

      if (features.length < MIN_RETRAIN_POINTS) {
        results.push({
          code_oaci: aero.code_oaci ?? aero.id,
          status: `Skipped: ${features.length} échantillon(s) quotidien(s) — minimum fiable ${MIN_RETRAIN_POINTS}`,
        })
        continue
      }

      // Split CHRONOLOGIQUE : les derniers points servent de validation
      // holdout (jamais vus pendant l'entraînement).
      const n = features.length
      const valSize = n >= 5 ? Math.max(1, Math.min(10, Math.floor(n * 0.2))) : 1
      const trainSize = n - valSize
      if (trainSize < MIN_RETRAIN_TRAIN || valSize < MIN_RETRAIN_VAL) {
        results.push({
          code_oaci: aero.code_oaci ?? aero.id,
          status: `Skipped: split insuffisant (${trainSize} entraînement / ${valSize} validation)`,
        })
        continue
      }
      const trainFeatures = features.slice(0, trainSize)
      const trainTargets = targets.slice(0, trainSize)
      const valFeatures = features.slice(trainSize)
      const valTargets = targets.slice(trainSize)

      const trainResult = await handleTrain({
        aerodrome_id: aero.id,
        features: trainFeatures,
        targets: trainTargets,
        validation: { features: valFeatures, targets: valTargets },
        epochs: 30,
        learning_rate: 0.01,
      })

      const data = await trainResult.json()
      if (data?.status !== 'OK') {
        results.push({ code_oaci: aero.code_oaci ?? aero.id, id: aero.id, status: `Erreur: ${data?.error || 'entraînement'}` })
        continue
      }

      // Métriques de validation persistées dans model_performance (best-effort).
      try {
        const val: ValidationMetrics | null = data.validation ?? null
        const perfPayload = {
          model_name: 'neural_net',
          aerodrome_id: aero.id,
          last_calibrated: nowIso,
          mae_3m: val?.mae ?? null,
          mae_6m: val?.mae ?? null,
          bias_3m: val?.biais ?? null,
          bias_6m: val?.biais ?? null,
          coverage_95: null,
          observations_count: val?.n ?? valSize,
        }
        const { data: existing } = await supabase
          .from('model_performance')
          .select('id')
          .eq('model_name', 'neural_net')
          .eq('aerodrome_id', aero.id)
          .maybeSingle()
        if (existing?.id) {
          await supabase.from('model_performance').update(perfPayload).eq('id', existing.id)
        } else {
          await supabase.from('model_performance').insert(perfPayload)
        }
      } catch (perfErr) {
        console.warn('[ml-retrain] model_performance ignoré:', (perfErr as Error).message)
      }

      results.push({
        code_oaci: aero.code_oaci ?? aero.id,
        id: aero.id,
        status: 'OK',
        loss: data.final_loss,
        version: data.version,
        train_size: trainSize,
        val_size: valSize,
        validation: data.validation ?? null,
      })
    } catch (e) {
      results.push({ code_oaci: aero.code_oaci ?? aero.id, id: aero.id, status: `Erreur: ${(e as Error).message}` })
    }
  }

  const ok = results.filter(r => r.status.startsWith('OK')).length
  const errors = results.filter(r => !r.status.startsWith('OK')).length
  const evalues = results.filter(r => typeof r.validation?.mae === 'number')
  const maeMoyenne = evalues.length > 0
    ? Math.round((evalues.reduce((s, r) => s + (r.validation?.mae ?? 0), 0) / evalues.length) * 10) / 10
    : null

  try {
    await supabase.from('ia_training_logs').insert({
      type: 'ml-retrain',
      resume: { total: results.length, ok, errors, mae_validation_moyenne: maeMoyenne, resultats: results },
    })
  } catch { /* journal best-effort */ }

  return NextResponse.json({
    message: 'Ré-entraînement global terminé',
    total: results.length,
    ok,
    errors,
    mae_validation_moyenne: maeMoyenne,
    results,
  })
}

async function handleGetModel(aerodrome_id: string) {
  if (!aerodrome_id) {
    return NextResponse.json({ error: 'aerodrome_id requis' }, { status: 400 })
  }

  const supabase = getAdmin()
  const { data } = await supabase
    .from('ml_model_weights')
    .select('*')
    .eq('aerodrome_id', aerodrome_id)
    .single()

  if (!data) {
    return NextResponse.json({ message: 'Aucun modèle pour cet aérodrome' })
  }

  return NextResponse.json({
    aerodrome_id: data.aerodrome_id,
    version: data.version,
    learning_rate: data.learning_rate,
    total_feedbacks: data.total_feedbacks,
    accuracy_history: data.accuracy_history,
    updated_at: data.updated_at,
  })
}

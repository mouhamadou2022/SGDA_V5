// lib/parametres/riskParameters.ts — Paramètres de risque administrables
// (poids C1-C5 + seuils d'alerte) avec validation, cache local et historique.
// Les valeurs par défaut restent alignées sur weightController/thresholdController
// et sur AGENTS.md (C1:20, C2:25, C3:20, C4:20, C5:15).

import { DEFAULT_WEIGHTS, qualifierPoids, type WeightMap } from '../ia/weightController'
import {
  BORNES_SEUILS_SGS,
  SEUILS_SGS_DEFAUT,
  extraireSeuilsSgs,
  qualifierSeuilsSgs,
  type SeuilsSgs,
} from '../sgs/ciblage'

export interface RiskWeights {
  c1: number
  c2: number
  c3: number
  c4: number
  c5: number
  [key: string]: number
}

export interface RiskThresholds {
  cSeuils: { C1: number; C2: number; C3: number; C4: number; C5: number }
  scoreAlerteImmediate: number
  scoreAlerteCorrectif: number
}

export interface RiskParameters {
  weights: RiskWeights
  thresholds: RiskThresholds
  /** Seuils dynamiques du crédit SGS (lecture/écriture ia_thresholds sgs_*). */
  sgs: SeuilsSgs
}

export interface RiskParameterHistoryEntry {
  id: string
  date: string
  par: string
  parNom: string
  raison: string
  avant: RiskParameters
  apres: RiskParameters
}

export const RISK_PARAMETERS_SETTING_KEY = 'risk_parameters'
export const RISK_HISTORY_SETTING_KEY = 'risk_parameters_history'
export const RISK_PARAMETERS_STORAGE_KEY = 'sgda-risk-parameters'
export const RISK_HISTORY_STORAGE_KEY = 'sgda-risk-parameters-history'
export const MAX_RISK_HISTORY = 20

export const DEFAULT_RISK_THRESHOLDS: RiskThresholds = {
  cSeuils: { C1: 60, C2: 60, C3: 60, C4: 50, C5: 60 },
  scoreAlerteImmediate: 30,
  scoreAlerteCorrectif: 50,
}

export const DEFAULT_RISK_PARAMETERS: RiskParameters = {
  weights: {
    c1: DEFAULT_WEIGHTS.c1,
    c2: DEFAULT_WEIGHTS.c2,
    c3: DEFAULT_WEIGHTS.c3,
    c4: DEFAULT_WEIGHTS.c4,
    c5: DEFAULT_WEIGHTS.c5,
  },
  thresholds: {
    cSeuils: { ...DEFAULT_RISK_THRESHOLDS.cSeuils },
    scoreAlerteImmediate: DEFAULT_RISK_THRESHOLDS.scoreAlerteImmediate,
    scoreAlerteCorrectif: DEFAULT_RISK_THRESHOLDS.scoreAlerteCorrectif,
  },
  sgs: { ...SEUILS_SGS_DEFAUT },
}

export const CRITERES_POIDS: readonly { key: keyof RiskWeights; code: string; label: string; description: string }[] = [
  { key: 'c1', code: 'C1', label: 'Maturité SGS', description: 'Solidité du Système de Gestion de la Sécurité.' },
  { key: 'c2', code: 'C2', label: 'Efficacité PAC', description: 'Mise en œuvre et efficacité des plans d’actions correctives.' },
  { key: 'c3', code: 'C3', label: 'Conformité technique', description: 'Respect des exigences réglementaires et techniques.' },
  { key: 'c4', code: 'C4', label: 'Charge critique', description: 'Écarts critiques et majeurs non résolus.' },
  { key: 'c5', code: 'C5', label: 'Résilience', description: 'Historique d’incidents et capacité de rebond.' },
]

function nombre(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

function borner(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)))
}

export function normaliserParametresRisque(raw: unknown): RiskParameters {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const w = r.weights && typeof r.weights === 'object' ? r.weights as Record<string, unknown> : {}
  const t = r.thresholds && typeof r.thresholds === 'object' ? r.thresholds as Record<string, unknown> : {}
  const cs = t.cSeuils && typeof t.cSeuils === 'object' ? t.cSeuils as Record<string, unknown> : {}

  const poidsBruts: WeightMap = {
    c1: nombre(w.c1, DEFAULT_RISK_PARAMETERS.weights.c1),
    c2: nombre(w.c2, DEFAULT_RISK_PARAMETERS.weights.c2),
    c3: nombre(w.c3, DEFAULT_RISK_PARAMETERS.weights.c3),
    c4: nombre(w.c4, DEFAULT_RISK_PARAMETERS.weights.c4),
    c5: nombre(w.c5, DEFAULT_RISK_PARAMETERS.weights.c5),
  }
  const poids = qualifierPoids(poidsBruts)

  const cSeuils = {
    C1: borner(nombre(cs.C1, DEFAULT_RISK_THRESHOLDS.cSeuils.C1), 10, 95),
    C2: borner(nombre(cs.C2, DEFAULT_RISK_THRESHOLDS.cSeuils.C2), 10, 95),
    C3: borner(nombre(cs.C3, DEFAULT_RISK_THRESHOLDS.cSeuils.C3), 10, 95),
    C4: borner(nombre(cs.C4, DEFAULT_RISK_THRESHOLDS.cSeuils.C4), 10, 95),
    C5: borner(nombre(cs.C5, DEFAULT_RISK_THRESHOLDS.cSeuils.C5), 10, 95),
  }

  const sgsBrut = r.sgs && typeof r.sgs === 'object' ? r.sgs as Partial<SeuilsSgs> : {}
  return {
    weights: {
      c1: Number(poids.c1) || DEFAULT_RISK_PARAMETERS.weights.c1,
      c2: Number(poids.c2) || DEFAULT_RISK_PARAMETERS.weights.c2,
      c3: Number(poids.c3) || DEFAULT_RISK_PARAMETERS.weights.c3,
      c4: Number(poids.c4) || DEFAULT_RISK_PARAMETERS.weights.c4,
      c5: Number(poids.c5) || DEFAULT_RISK_PARAMETERS.weights.c5,
    },
    thresholds: {
      cSeuils,
      scoreAlerteImmediate: borner(nombre(t.scoreAlerteImmediate, DEFAULT_RISK_THRESHOLDS.scoreAlerteImmediate), 0, 100),
      scoreAlerteCorrectif: borner(nombre(t.scoreAlerteCorrectif, DEFAULT_RISK_THRESHOLDS.scoreAlerteCorrectif), 0, 100),
    },
    sgs: qualifierSeuilsSgs(sgsBrut),
  }
}

export function validerParametresRisque(params: RiskParameters): string[] {
  const erreurs: string[] = []
  const poids = CRITERES_POIDS.map(c => nombre(params.weights[c.key], NaN))
  if (poids.some(n => !Number.isFinite(n) || n < 0 || n > 100)) {
    erreurs.push('Chaque poids C1-C5 doit être un nombre entre 0 et 100.')
  }
  if (poids.every(n => Number.isFinite(n) && n >= 0) && poids.reduce((s, n) => s + n, 0) <= 0) {
    erreurs.push('La somme des poids doit être supérieure à 0.')
  }
  const { cSeuils, scoreAlerteImmediate, scoreAlerteCorrectif } = params.thresholds
  for (const code of ['C1', 'C2', 'C3', 'C4', 'C5'] as const) {
    const v = nombre(cSeuils[code], NaN)
    if (!Number.isFinite(v) || v < 10 || v > 95) {
      erreurs.push(`Le seuil ${code} doit être compris entre 10 et 95.`)
    }
  }
  if (!Number.isFinite(scoreAlerteImmediate) || scoreAlerteImmediate < 0 || scoreAlerteImmediate > 100) {
    erreurs.push('Le score d’alerte immédiate doit être compris entre 0 et 100.')
  }
  if (!Number.isFinite(scoreAlerteCorrectif) || scoreAlerteCorrectif < 0 || scoreAlerteCorrectif > 100) {
    erreurs.push('Le score d’alerte correctif doit être compris entre 0 et 100.')
  }
  if (Number.isFinite(scoreAlerteImmediate) && Number.isFinite(scoreAlerteCorrectif) && scoreAlerteImmediate >= scoreAlerteCorrectif) {
    erreurs.push('Le score d’alerte immédiate doit être strictement inférieur au score d’alerte correctif.')
  }
  if (params.sgs && typeof params.sgs === 'object') {
    for (const cle of Object.keys(SEUILS_SGS_DEFAUT) as Array<keyof SeuilsSgs>) {
      const brut = params.sgs[cle]
      const v = nombre(brut, NaN)
      const [min, max] = BORNES_SEUILS_SGS[cle]
      if (!Number.isFinite(v) || v < min || v > max) {
        erreurs.push(`Le seuil SGS ${cle} doit être compris entre ${min} et ${max}.`)
      }
    }
  }
  return erreurs
}

/** Construit les paramètres de risque depuis les lignes ia_thresholds. */
export function extraireParametresDepuisThresholds(
  rows: Array<{ parametre: string; valeur: number | string; engine?: string | null }> | null | undefined,
): RiskParameters {
  const lignes = rows || []
  const weightRows = lignes.filter(r => typeof r.parametre === 'string' && r.parametre.startsWith('weight_'))
  const partiels: WeightMap = {}
  const reco = weightRows.filter(r => r.engine === 'recommendation')
  const retenues = reco.length > 0 ? reco : weightRows
  for (const r of retenues) {
    const dim = r.parametre.replace('weight_', '')
    if (dim === 'c1' || dim === 'c2' || dim === 'c3' || dim === 'c4' || dim === 'c5') {
      partiels[dim] = Number(r.valeur)
    }
  }
  const seuilsRows = lignes.filter(r => typeof r.parametre === 'string')
  const find = (name: string): number | undefined => {
    const row = seuilsRows.find(r => r.parametre === name)
    return row ? Number(row.valeur) : undefined
  }
  const cSeuils = {
    C1: find('cSeuils.C1') ?? DEFAULT_RISK_THRESHOLDS.cSeuils.C1,
    C2: find('cSeuils.C2') ?? DEFAULT_RISK_THRESHOLDS.cSeuils.C2,
    C3: find('cSeuils.C3') ?? DEFAULT_RISK_THRESHOLDS.cSeuils.C3,
    C4: find('cSeuils.C4') ?? DEFAULT_RISK_THRESHOLDS.cSeuils.C4,
    C5: find('cSeuils.C5') ?? DEFAULT_RISK_THRESHOLDS.cSeuils.C5,
  }
  const sgsRows = lignes.filter(r => typeof r.parametre === 'string' && r.parametre.startsWith('sgs_'))
  return normaliserParametresRisque({
    weights: partiels,
    thresholds: {
      cSeuils,
      scoreAlerteImmediate: find('scoreAlerteImmediate') ?? DEFAULT_RISK_THRESHOLDS.scoreAlerteImmediate,
      scoreAlerteCorrectif: find('scoreAlerteCorrectif') ?? DEFAULT_RISK_THRESHOLDS.scoreAlerteCorrectif,
    },
    sgs: extraireSeuilsSgs(sgsRows),
  })
}

function copieDefautsRisque(): RiskParameters {
  return normaliserParametresRisque(DEFAULT_RISK_PARAMETERS)
}

export function lireParametresRisqueCache(): RiskParameters {
  if (typeof window === 'undefined') return copieDefautsRisque()
  try {
    const raw = window.localStorage.getItem(RISK_PARAMETERS_STORAGE_KEY)
    if (!raw) return copieDefautsRisque()
    return normaliserParametresRisque(JSON.parse(raw))
  } catch {
    return copieDefautsRisque()
  }
}

export function ecrireParametresRisqueCache(params: RiskParameters): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(RISK_PARAMETERS_STORAGE_KEY, JSON.stringify(normaliserParametresRisque(params)))
  } catch { /* stockage indisponible */ }
}

function normaliserHistorique(raw: unknown): RiskParameterHistoryEntry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    .map((e) => ({
      id: typeof e.id === 'string' ? e.id : `rh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: typeof e.date === 'string' ? e.date : new Date().toISOString(),
      par: typeof e.par === 'string' ? e.par : '',
      parNom: typeof e.parNom === 'string' ? e.parNom : '',
      raison: typeof e.raison === 'string' ? e.raison : '',
      avant: normaliserParametresRisque(e.avant),
      apres: normaliserParametresRisque(e.apres),
    }))
    .slice(0, MAX_RISK_HISTORY)
}

export function lireHistoriqueParametresRisqueCache(): RiskParameterHistoryEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(RISK_HISTORY_STORAGE_KEY)
    if (!raw) return []
    return normaliserHistorique(JSON.parse(raw))
  } catch { return [] }
}

export function ecrireHistoriqueParametresRisqueCache(history: RiskParameterHistoryEntry[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(RISK_HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, MAX_RISK_HISTORY)))
  } catch { /* stockage indisponible */ }
}

export function normaliserHistoriqueRisque(raw: unknown): RiskParameterHistoryEntry[] {
  return normaliserHistorique(raw)
}

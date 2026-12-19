// lib/__tests__/parametresApparence.test.ts — Lot 2 Paramètres (pur).
import {
  DEFAULT_RISK_PARAMETERS,
  extraireParametresDepuisThresholds,
  normaliserParametresRisque,
  validerParametresRisque,
} from '../parametres/riskParameters'
import {
  ACCENT_PRESETS,
  DEFAULT_NOTIFICATION_SETTINGS,
  normaliserApparence,
  normaliserParametresNotifications,
} from '../preferences'

describe('Apparence — accents complémentaires', () => {
  test('Bleu aviation et Or sont proposés', () => {
    expect(ACCENT_PRESETS.some(a => a.id === 'bleu-aviation')).toBe(true)
    expect(ACCENT_PRESETS.some(a => a.id === 'or')).toBe(true)
  })
  test('les identifiants inconnus retombent sur Ambre', () => {
    expect(normaliserApparence({ accent: 'inconnu', font: 'x' })).toEqual({ accent: 'ambre', font: 'default' })
  })
})

describe('Paramètres de risque', () => {
  test('valeurs par défaut conformes à AGENTS.md', () => {
    expect(DEFAULT_RISK_PARAMETERS.weights).toMatchObject({ c1: 20, c2: 25, c3: 20, c4: 20, c5: 15 })
  })
  test('les poids sont normalisés à 100', () => {
    const p = normaliserParametresRisque({ weights: { c1: 50, c2: 50, c3: 50, c4: 50, c5: 50 } })
    const somme = Object.values(p.weights).reduce((s, v) => s + v, 0)
    expect(somme).toBe(100)
    expect(p.weights.c1).toBe(20)
  })
  test('validation refuse une alerte immédiate >= correctif', () => {
    const p = normaliserParametresRisque({
      ...DEFAULT_RISK_PARAMETERS,
      thresholds: { ...DEFAULT_RISK_PARAMETERS.thresholds, scoreAlerteImmediate: 50, scoreAlerteCorrectif: 50 },
    })
    expect(validerParametresRisque(p).length).toBeGreaterThan(0)
  })
  test('validation accepte les valeurs par défaut', () => {
    expect(validerParametresRisque(DEFAULT_RISK_PARAMETERS)).toEqual([])
  })
  test('extraction depuis ia_thresholds (poids + seuils)', () => {
    const rows = [
      { parametre: 'weight_c1', valeur: 30, engine: 'recommendation' },
      { parametre: 'weight_c2', valeur: 20, engine: 'recommendation' },
      { parametre: 'weight_c3', valeur: 20, engine: 'recommendation' },
      { parametre: 'weight_c4', valeur: 15, engine: 'recommendation' },
      { parametre: 'weight_c5', valeur: 15, engine: 'recommendation' },
      { parametre: 'cSeuils.C4', valeur: 45, engine: 'riskProfile' },
      { parametre: 'scoreAlerteImmediate', valeur: 25, engine: 'recommendation' },
    ]
    const p = extraireParametresDepuisThresholds(rows)
    expect(p.weights).toMatchObject({ c1: 30, c2: 20, c3: 20, c4: 15, c5: 15 })
    expect(p.thresholds.cSeuils.C4).toBe(45)
    expect(p.thresholds.scoreAlerteImmediate).toBe(25)
  })
})

describe('Notifications — valeurs par défaut neutres', () => {
  test('aucun préfixe ni signature par défaut', () => {
    expect(DEFAULT_NOTIFICATION_SETTINGS).toMatchObject({
      emailActif: true,
      smsActif: true,
      prefixeSujet: '',
      signature: '',
      nomExpediteur: 'SGDA ANACIM',
    })
  })
  test('normalisation borne les textes et retombe sur les défauts', () => {
    const n = normaliserParametresNotifications({ emailActif: false, nomExpediteur: '  ', prefixeSujet: 'X'.repeat(100) })
    expect(n.emailActif).toBe(false)
    expect(n.smsActif).toBe(true)
    expect(n.nomExpediteur).toBe('SGDA ANACIM')
    expect(n.prefixeSujet.length).toBe(60)
  })
})

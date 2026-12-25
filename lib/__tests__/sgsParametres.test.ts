// lib/__tests__/sgsParametres.test.ts
import {
  DEFAULT_RISK_PARAMETERS,
  extraireParametresDepuisThresholds,
  normaliserParametresRisque,
  validerParametresRisque,
} from '../parametres/riskParameters'
import { SEUILS_SGS_DEFAUT } from '../sgs/ciblage'

describe('paramètres SGS administrables', () => {
  test('valeurs par défaut présentes dans DEFAULT_RISK_PARAMETERS', () => {
    expect(DEFAULT_RISK_PARAMETERS.sgs).toEqual(SEUILS_SGS_DEFAUT)
    expect(validerParametresRisque(DEFAULT_RISK_PARAMETERS)).toEqual([])
  })

  test('normalisation borne les seuils SGS hors limites', () => {
    const p = normaliserParametresRisque({
      ...DEFAULT_RISK_PARAMETERS,
      sgs: { ...SEUILS_SGS_DEFAUT, seuilElementFaible: 999, creditMax: 9 },
    })
    expect(p.sgs.seuilElementFaible).toBe(80)
    expect(p.sgs.creditMax).toBe(0.5)
  })

  test('validation refuse un seuil SGS hors bornes', () => {
    const p = normaliserParametresRisque({
      ...DEFAULT_RISK_PARAMETERS,
      sgs: { ...SEUILS_SGS_DEFAUT, seuilCreditGlobal: 95 },
    })
    // normaliser borne à 90 ; on force une valeur hors bornes pour valider le contrôle
    const brut = { ...p, sgs: { ...p.sgs, seuilCreditGlobal: 95 } }
    expect(validerParametresRisque(brut as never).some(e => e.includes('seuil SGS'))).toBe(true)
  })

  test('extraction des seuils sgs_* depuis ia_thresholds', () => {
    const p = extraireParametresDepuisThresholds([
      { parametre: 'sgs_seuil_element_faible', valeur: 70, engine: 'recommendation' },
      { parametre: 'sgs_credit_max', valeur: 0.28, engine: 'recommendation' },
      { parametre: 'weight_c1', valeur: 20, engine: 'recommendation' },
    ])
    expect(p.sgs.seuilElementFaible).toBe(70)
    expect(p.sgs.creditMax).toBe(0.28)
    expect(p.sgs.seuilCreditGlobal).toBe(SEUILS_SGS_DEFAUT.seuilCreditGlobal)
  })
})

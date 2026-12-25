// lib/__tests__/calibrationSeuilsSgs.test.ts
import { SEUILS_SGS_DEFAUT } from '../sgs/ciblage'
import { calibrerSeuilsSgs } from '../sgs/calibrationSeuils'

function maturite(historique: Array<{ score: number; couverture?: number }>): any {
  return {
    composantes: {},
    scoreGlobal: historique[historique.length - 1]?.score ?? 0,
    evalueLe: '2026-01-01',
    evaluePar: 'Test',
    historique: historique.map((h, i) => ({
      date: `2026-0${i + 1}-01`,
      source: 'SGS_CONTINUE',
      scoreGlobal: h.score,
      couverture: h.couverture ?? 1,
    })),
  }
}

describe('calibration des seuils SGS', () => {
  test('données insuffisantes : seuils inchangés', () => {
    const r = calibrerSeuilsSgs([])
    expect(r.modifie).toBe(false)
    expect(r.seuils).toEqual(SEUILS_SGS_DEFAUT)
    expect(r.ajustements[0]).toContain('insuffisantes')
  })

  test('faux crédits répétés : durcit le seuil de crédit et réduit le crédit max', () => {
    const maturites = [
      maturite([{ score: 82 }, { score: 60 }]),
      maturite([{ score: 85 }, { score: 62 }]),
      maturite([{ score: 80 }, { score: 65 }]),
    ]
    const r = calibrerSeuilsSgs(maturites)
    expect(r.stats.fauxCredits).toBe(3)
    expect(r.seuils.seuilCreditGlobal).toBe(SEUILS_SGS_DEFAUT.seuilCreditGlobal + 2)
    expect(r.seuils.creditMax).toBeLessThan(SEUILS_SGS_DEFAUT.creditMax)
    expect(r.seuils.seuilElementFaible).toBe(SEUILS_SGS_DEFAUT.seuilElementFaible + 2)
    expect(r.modifie).toBe(true)
  })

  test('crédits confirmés : remonte le crédit max sans dépasser le défaut', () => {
    const maturites = [
      maturite([{ score: 82 }, { score: 80 }]),
      maturite([{ score: 85 }, { score: 82 }]),
      maturite([{ score: 80 }, { score: 79 }]),
      maturite([{ score: 84 }, { score: 83 }]),
    ]
    const r = calibrerSeuilsSgs(maturites, { ...SEUILS_SGS_DEFAUT, creditMax: 0.25 })
    expect(r.stats.creditsConfirmes).toBe(4)
    expect(r.seuils.creditMax).toBe(0.27)
    // Ne dépasse jamais le défaut en calibration automatique.
    const r2 = calibrerSeuilsSgs(maturites, { ...SEUILS_SGS_DEFAUT, creditMax: 0.35 })
    expect(r2.seuils.creditMax).toBe(SEUILS_SGS_DEFAUT.creditMax)
  })
})

// lib/__tests__/coherenceOaci.test.ts
// Cohérence niveau de risque / indice OACI : l'indice affiché doit toujours
// appartenir à la plage du niveau (et donc avoir la même couleur).

import { getOACICoherent } from '../risque/coherence'
import { getOACIValue, getRiskLevelFromCell } from '../risque/matrix'

describe('cohérence niveau de risque / indice OACI', () => {
  test('faible + 3A (incohérent) est recalé en faible + 2D', () => {
    const c = getOACICoherent({ niveau_risque: 'faible', cellule_risque_oaci: '3A' })
    expect(c).toEqual({ niveau: 'faible', cellule: '2D', coherent: false })
    expect(getRiskLevelFromCell(c.cellule!)).toBe('faible')
  })

  test('moyen + 3B (incohérent) est recalé en moyen + 3C', () => {
    const c = getOACICoherent({ niveau_risque: 'moyen', cellule_risque_oaci: '3B' })
    expect(c).toEqual({ niveau: 'moyen', cellule: '3C', coherent: false })
    expect(getRiskLevelFromCell(c.cellule!)).toBe('moyen')
  })

  test('une paire cohérente est conservée telle quelle', () => {
    const critique = getOACICoherent({ niveau_risque: 'critique', cellule_risque_oaci: '4B' })
    expect(critique).toEqual({ niveau: 'critique', cellule: '4B', coherent: true })
    const faible = getOACICoherent({ niveau_risque: 'faible', cellule_risque_oaci: '2C' })
    expect(faible).toEqual({ niveau: 'faible', cellule: '2C', coherent: true })
  })

  test('dérivation depuis le niveau si aucun indice fourni', () => {
    expect(getOACICoherent({ niveau_risque: 'eleve' })).toEqual({ niveau: 'eleve', cellule: '4C', coherent: true })
    expect(getRiskLevelFromCell('4C')).toBe('eleve')
  })

  test('SGS : pas d’indice OACI', () => {
    expect(getOACICoherent({ domaine: 'SGS', niveau_risque: 'faible', cellule_risque_oaci: '3A' }))
      .toEqual({ niveau: null, cellule: null, coherent: true })
  })

  test('getOACIValue dérive un indice cohérent pour un niveau élevé', () => {
    const code = getOACIValue({ niveau_risque: 'eleve' })
    expect(code).toBe('4C')
    expect(getRiskLevelFromCell(code!)).toBe('eleve')
  })
})

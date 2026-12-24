// lib/__tests__/profilSurveillance.test.ts
// Profils de rapport adaptés au type de surveillance et aux briques de
// checklist (conformité, suivi des écarts, PAC, mixte).

import {
  resoudreProfilRapport,
  resoudreProfilDepuisSurveillance,
  titreRacineNumerote,
  PROFILS_RAPPORT_SURVEILLANCE,
} from '../documents/rapports/profilSurveillance'

describe('profil de rapport de surveillance', () => {
  test('périodique : rapport complet', () => {
    const profil = resoudreProfilRapport({ type: 'periodique' })
    expect(profil.code).toBe('periodique')
    expect(profil.sections).toEqual(expect.arrayContaining([
      'resume', 'introduction', 'methodologie', 'equipe', 'deroulement',
      'resultats', 'preoccupations', 'nonConformites', 'recommandations', 'conclusion', 'annexes',
    ]))
  })

  test('suivi des écarts : méthodologie conservée, sans déroulement ni non-conformités séparées', () => {
    const profil = resoudreProfilRapport({ type: 'suivi_ecarts' })
    expect(profil.code).toBe('suivi_ecarts')
    expect(profil.sections).toContain('methodologie')
    expect(profil.sections).not.toContain('deroulement')
    expect(profil.sections).not.toContain('nonConformites')
    expect(profil.sections).toContain('resultats')
    expect(profil.titresDefaut?.methodologie).toBe('MÉTHODOLOGIE ET DÉMARCHE DU SUIVI DES ÉCARTS')
    expect(profil.titresDefaut?.resultats).toBe('RÉSULTATS DU SUIVI DES ÉCARTS')
  })

  test('surveillance mixte : détectée quand conformité + suivi/PAC sont réunis', () => {
    const mixteParType = resoudreProfilRapport({ type: 'suivi_ecarts', aChecklistStandard: true })
    expect(mixteParType.code).toBe('mixte')

    const mixteParPac = resoudreProfilRapport({ type: 'periodique', aPac: true })
    expect(mixteParPac.code).toBe('mixte')

    const depuisSurveillance = resoudreProfilDepuisSurveillance({
      type: 'periodique',
      checklist_suivi_ecarts: { items: [{ id: '1' }] },
    }, 12)
    expect(depuisSurveillance.code).toBe('mixte')
    expect(depuisSurveillance.sections).toEqual(PROFILS_RAPPORT_SURVEILLANCE.mixte.sections)
  })

  test('inspection inopinée et spéciale : méthodologie adaptée toujours présente', () => {
    const inopine = resoudreProfilRapport({ type: 'inopine' })
    expect(inopine.sections).toContain('methodologie')
    expect(inopine.titresDefaut?.methodologie).toContain('INSPECTION INOPINÉE')
    expect(resoudreProfilRapport({ type: 'inopinee' }).code).toBe('inopine')
    expect(resoudreProfilRapport({ type: 'speciale' }).code).toBe('speciale')
    expect(resoudreProfilRapport({ type: 'urgence' }).code).toBe('speciale')
  })

  test('numérotation dynamique cohérente selon les sections visibles', () => {
    const suivi = resoudreProfilRapport({ type: 'suivi_ecarts' })
    expect(titreRacineNumerote(suivi, 'resume')).toBe('1. RÉSUMÉ EXÉCUTIF DÉCISIONNEL')
    expect(titreRacineNumerote(suivi, 'introduction')).toBe('2. OBJET ET CONTEXTE DU SUIVI DES ÉCARTS')
    expect(titreRacineNumerote(suivi, 'methodologie')).toBe('3. MÉTHODOLOGIE ET DÉMARCHE DU SUIVI DES ÉCARTS')
    expect(titreRacineNumerote(suivi, 'resultats')).toBe('5. RÉSULTATS DU SUIVI DES ÉCARTS')
    expect(titreRacineNumerote(suivi, 'annexes')).toBe('9. ANNEXES')
    expect(titreRacineNumerote(suivi, 'annexes', 2)).toBe('11. ANNEXES')
  })
})

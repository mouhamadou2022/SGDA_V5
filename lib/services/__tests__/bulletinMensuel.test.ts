// lib/services/__tests__/bulletinMensuel.test.ts
// Bulletin mensuel de sécurité : structure normalisée lisible (tableaux
// éclatés pour rester à 12 pt dans la largeur A4) et aucun UUID technique
// exposé comme code aérodrome.

import { codeAerodrome, construireRapportBulletin } from '../bulletinMensuel'
import type { BulletinAerodromeInput } from '../../ia/bulletinIA'

function aerodrome(partial: Partial<BulletinAerodromeInput> = {}): BulletinAerodromeInput {
  return {
    nom: 'Aéroport de Tambacounda',
    code: 'GOTT',
    scoreGlobal: 60,
    tendance: 'stable',
    niveauRisque: 'moyen',
    ecartsCritiques: 3,
    c1: 0, c2: 61, c3: 92, c4: 0, c5: 95,
    ecartsOuverts: 39,
    pacEnRetard: 7,
    evenements90j: 0,
    evenementsGraves90j: 0,
    ...partial,
  }
}

describe('bulletin mensuel — structure du rapport normalisé', () => {
  const data = {
    mois: 11,
    annee: 2026,
    aerodromes: [
      aerodrome(),
      aerodrome({ nom: 'GTA HUB', code: 'GTA HUB', scoreGlobal: 87, ecartsCritiques: 0, ecartsOuverts: 0, pacEnRetard: 0 }),
    ],
    stats: {
      totalAerodromes: 2,
      scoreMoyen: 74,
      ecartsCritiquesTotal: 3,
      risqueCritique: 0,
      risqueEleve: 0,
    },
    recommandationDuMois: 'La priorité du mois est la résorption des écarts critiques en cours.',
    redacteur: 'Administrateur ANACIM',
  }

  test('la situation par aérodrome est éclatée en tableaux lisibles à 12 pt', () => {
    const rapport = construireRapportBulletin(data)
    const sectionSituation = rapport.sections.find(s => s.titre.startsWith('Situation par aérodrome'))
    const sectionDimensions = rapport.sections.find(s => s.titre.startsWith('Dimensions du profil'))
    expect(sectionSituation).toBeDefined()
    expect(sectionDimensions).toBeDefined()
    const tableaux = [...(sectionSituation?.blocs || []), ...(sectionDimensions?.blocs || [])]
      .filter(b => b.type === 'tableau')
    expect(tableaux).toHaveLength(2)
    for (const t of tableaux) {
      if (t.type !== 'tableau') continue
      expect(t.entetes.length).toBeLessThanOrEqual(6)
      expect(t.largeurs).toHaveLength(t.entetes.length)
      expect(t.lignes).toHaveLength(2)
    }
    const premier = (sectionSituation?.blocs || []).find(b => b.type === 'tableau')
    if (premier?.type === 'tableau') {
      expect(premier.entetes).toEqual(['Site', 'Score', 'Niveau', 'Tendance', 'Écarts ouverts', 'PAC retard'])
      expect(premier.lignes[0]).toEqual(['GOTT — Aéroport de Tambacounda', '60', 'Moyen', 'stable', '39', '7'])
    }
    const second = (sectionDimensions?.blocs || []).find(b => b.type === 'tableau')
    if (second?.type === 'tableau') {
      expect(second.entetes).toEqual(['Site', 'C1', 'C2', 'C3', 'C4', 'C5'])
      expect(second.lignes[1][0]).toBe('GTA HUB')
    }
  })

  test('un site sans code OACI n\'affiche jamais un UUID et ne duplique pas son nom', () => {
    expect(codeAerodrome({ code_oaci: '', nom: 'GTA HUB' })).toBe('GTA HUB')
    expect(codeAerodrome({ code_oaci: null, nom: '  ' })).toBe('SANS-CODE')
    expect(codeAerodrome({ code_oaci: 'GOBD', nom: 'AIBD' })).toBe('GOBD')
    const rapport = construireRapportBulletin({
      ...data,
      aerodromes: [aerodrome({ nom: 'GTA HUB', code: 'GTA HUB' })],
    })
    const analyse = rapport.sections.find(s => s.titre === 'Analyse par aérodrome')
    const sousTitres = (analyse?.blocs || [])
      .filter((b): b is { type: 'sousTitre'; texte: string } => b.type === 'sousTitre')
      .map(b => b.texte)
    expect(sousTitres).toEqual(['GTA HUB'])
    expect(JSON.stringify(rapport)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  })
})

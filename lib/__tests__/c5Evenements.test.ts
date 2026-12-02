// lib/__tests__/c5Evenements.test.ts
// Critère C5 du profil de risque : quels événements de sécurité comptent, et
// quel score accorder à l'absence totale de déclaration.
// Deux règles verrouillées ici :
//  1. une déclaration refusée après instruction ne pénalise pas le profil ;
//  2. aucun événement déclaré ne vaut pas 100 (sous-déclaration).

import { calculateC5, C5_SANS_EVENEMENT, STATUTS_C5_EXCLUS } from '../risque'

const jour = 86400000
const dateRecente = new Date().toISOString().slice(0, 10)
const dateAncienne = new Date(Date.now() - 400 * jour).toISOString().slice(0, 10)

describe('calculateC5 — absence de déclaration', () => {
  test('aucun événement → plafond C5_SANS_EVENEMENT, jamais 100', () => {
    expect(calculateC5([])).toBe(C5_SANS_EVENEMENT)
    expect(C5_SANS_EVENEMENT).toBeLessThan(100)
  })

  test('déclarer un événement faible n’est pas pénalisant par rapport au silence', () => {
    // 100 − 5 (faible) = 95 = plafond « aucun événement ».
    expect(calculateC5([{ gravite: 'faible', date: dateRecente, statut: 'cloture' }]))
      .toBe(C5_SANS_EVENEMENT)
  })
})

describe('calculateC5 — statut des événements', () => {
  test('seul « refuse » est exclu', () => {
    expect(STATUTS_C5_EXCLUS).toEqual(['refuse'])
  })

  test('une déclaration refusée est écartée du calcul', () => {
    expect(calculateC5([{ gravite: 'critique', date: dateRecente, statut: 'refuse' }]))
      .toBe(C5_SANS_EVENEMENT)
    expect(calculateC5([{ gravite: 'critique', date: dateRecente, statut: 'REFUSE' }]))
      .toBe(C5_SANS_EVENEMENT)
  })

  test('une déclaration refusée ne pénalise pas un événement valide', () => {
    const seul = calculateC5([{ gravite: 'moyen', date: dateRecente, statut: 'cloture' }])
    const avecRefus = calculateC5([
      { gravite: 'moyen', date: dateRecente, statut: 'cloture' },
      { gravite: 'critique', date: dateRecente, statut: 'refuse' },
    ])
    expect(avecRefus).toBe(seul)
  })

  test('tous les autres statuts du workflow comptent', () => {
    const statuts = [
      'recu', 'assigne', 'accepte', 'attente_operateur', 'en_cours', 'analyse',
      'ecart_cree', 'rapport_redige', 'soumis_validation', 'retourne', 'cloture',
    ]
    for (const statut of statuts) {
      expect(calculateC5([{ gravite: 'moyen', date: dateRecente, statut }])).toBe(90)
    }
  })

  test('un événement sans statut (appel legacy) reste compté', () => {
    expect(calculateC5([{ gravite: 'moyen', date: dateRecente }])).toBe(90)
  })
})

describe('calculateC5 — barème et récence', () => {
  test('poids par gravité (aucun recency)', () => {
    expect(calculateC5([{ gravite: 'faible', date: dateRecente }])).toBe(95)
    expect(calculateC5([{ gravite: 'moyen', date: dateRecente }])).toBe(90)
    expect(calculateC5([{ gravite: 'eleve', date: dateRecente }])).toBe(80)
    expect(calculateC5([{ gravite: 'critique', date: dateRecente }])).toBe(60)
    expect(calculateC5([{ gravite: 'accident', date: dateRecente }])).toBe(60)
    expect(calculateC5([{ gravite: 'incident_grave', date: dateRecente }])).toBe(80)
  })

  test('gravité inconnue → poids 5', () => {
    expect(calculateC5([{ gravite: 'inconnue', date: dateRecente }])).toBe(95)
  })

  test('événement de plus de 12 mois → poids réduit de moitié', () => {
    expect(calculateC5([{ gravite: 'moyen', date: dateAncienne }])).toBe(95)
    expect(calculateC5([{ gravite: 'critique', date: dateAncienne }])).toBe(80)
  })

  test('plancher 0', () => {
    const events = Array.from({ length: 5 }, () => ({
      gravite: 'critique', date: dateRecente, statut: 'cloture',
    }))
    expect(calculateC5(events)).toBe(0)
  })

  test('charge cumulée : deux événements moyens valent un élevé', () => {
    expect(calculateC5([
      { gravite: 'moyen', date: dateRecente },
      { gravite: 'moyen', date: dateRecente },
    ])).toBe(calculateC5([{ gravite: 'eleve', date: dateRecente }]))
  })
})

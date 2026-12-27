// lib/services/__tests__/rapportMensuelInspecteur.test.ts
import {
  construireBilanMensuelInspecteur,
  construireRapportMensuelInspecteur,
  type BilanMensuelInspecteurData,
} from '../rapportMensuelInspecteur'

const UTILISATEUR = {
  id: 'u-insp-1',
  email: 'insp@anacim.sn',
  prenom: 'Oumar',
  nom: 'FALL',
  role: 'inspector',
  statut: 'actif',
  matricule: 'AGAx/2025/001',
  service: 'securite_aerodromes',
  poste: 'inspecteur',
}

const FICHE = {
  id: 'f1',
  user_id: 'u-insp-1',
  prenom: 'Oumar',
  nom: 'FALL',
  email: 'insp@anacim.sn',
  matricule: 'AGAx/2025/001',
  type: 'inspecteur_titulaire',
  service: 'securite_aerodromes',
  domaine_principal: 'exploitation',
  statut: 'en_service',
  competences: [],
  formations: [],
  created_at: '2025-01-01',
}

const AERODROME = { id: 'a1', code_oaci: 'GOBD', nom: 'AIBD' }

describe('construireBilanMensuelInspecteur', () => {
  test('agrège missions, jours, écarts et disponibilité de la fiche inspecteur', () => {
    const data = construireBilanMensuelInspecteur({
      inspecteur: UTILISATEUR as never,
      inspecteurs: [{ ...FICHE, statut: 'en_conge' }] as never,
      aerodromes: [AERODROME] as never,
      plannings: [
        { id: 'p1', date_debut: '2026-03-02T00:00:00.000Z', date_fin: '2026-03-04T00:00:00.000Z', type: 'periodique', aerodrome_id: 'a1', statut: 'planifiee', equipe_ids: ['u-insp-1'], chef_id: 'u-insp-1' },
        { id: 'p2', date_debut: '2026-04-02T00:00:00.000Z', date_fin: '2026-04-04T00:00:00.000Z', type: 'periodique', aerodrome_id: 'a1', statut: 'planifiee', equipe_ids: ['u-insp-1'] },
      ] as never,
      surveillances: [
        { id: 's1', date_debut: '2026-03-02T00:00:00.000Z', date_fin: '2026-03-04T00:00:00.000Z', statut: 'transmise', equipe_ids: ['u-insp-1'], chef_id: 'u-insp-1' },
      ] as never,
      ecarts: [
        { id: 'e1', reference: 'ECA-2026-001', libelle: 'Balise', niveau_risque: 'eleve', statut: 'pac_attendu', inspecteur_ref_id: 'u-insp-1', created_at: '2026-03-10T00:00:00.000Z', delai_regularisation: '2026-04-10' },
      ] as never,
      mois: 3,
      annee: 2026,
      redacteur: 'Admin ANACIM',
    })

    expect(data.inspecteurNom).toBe('Oumar FALL')
    expect(data.disponibilite).toBe('en_conge')
    expect(data.missions).toHaveLength(1)
    expect(data.missions[0].aerodrome).toBe('GOBD')
    expect(data.joursPlanifies).toBe(2)
    expect(data.joursRealises).toBe(2)
    expect(data.taux).toBe(100)
    expect(data.ecarts).toHaveLength(1)
    expect(data.ecarts[0].reference).toBe('ECA-2026-001')
  })
})

describe('construireRapportMensuelInspecteur', () => {
  const data: BilanMensuelInspecteurData = {
    inspecteurId: 'u-insp-1',
    inspecteurNom: 'Oumar FALL',
    matricule: 'AGAx/2025/001',
    disponibilite: 'en_conge',
    mois: 3,
    annee: 2026,
    redacteur: 'Admin ANACIM',
    missions: [],
    ecarts: [],
    joursPlanifies: 0,
    joursRealises: 0,
    taux: 0,
  }

  test('produit un rapport normalisé factuel, non punitif, avec section disponibilité', () => {
    const rapport = construireRapportMensuelInspecteur(data)
    expect(rapport.meta.titre).toContain('BILAN MENSUEL D’ACTIVITÉ')
    expect(rapport.meta.reference).toContain('202603')
    expect(rapport.meta.reference).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i)
    expect(rapport.sections.map(s => s.titre)).toEqual([
      'Synthèse du mois',
      'Analyse approfondie',
      'Missions planifiées',
      'Écarts suivis',
      'Repères et prochaines étapes',
    ])
    const json = JSON.stringify(rapport)
    expect(json).toContain('En congé')
    expect(json).toContain('sans classement ni notation individuelle')
    expect(json).toContain('Aucune mission de surveillance')
    const etapes = rapport.sections.find(s => s.titre === 'Repères et prochaines étapes')
    expect(JSON.stringify(etapes)).toContain('réaffectation')
  })
})

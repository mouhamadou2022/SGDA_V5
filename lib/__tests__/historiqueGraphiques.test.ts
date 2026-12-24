// lib/__tests__/historiqueGraphiques.test.ts
// Historique pluri-surveillances d'un aérodrome et graphiques explicatifs /
// d'évolution (écarts, PAC, conformité, niveau de risque).

import { construireHistoriqueSurveillanceAerodrome } from '../documents/rapports/historiqueSurveillance'
import { construireGraphiquesResultats, graphiquesVersHtml, tonSelonScore } from '../documents/rapports/graphiquesResultats'
import { resoudreProfilRapport } from '../documents/rapports/profilSurveillance'
import { construireIndicateursRapportSurveillance } from '../documents/studio/indicateurs'
import { construireRapportSurveillance } from '../services/rapportSurveillancePdf'

const PROFIL = {
  score_global: 72,
  niveau: 'moyen',
  tendance: 'hausse',
  c1: 60, c2: 65, c3: 75, c4: 80, c5: 70,
  computed_at: '2026-11-15T10:00:00.000Z',
  historical_scores: [
    { date: '2026-03-01T10:00:00.000Z', score: 58 },
    { date: '2026-07-01T10:00:00.000Z', score: 65 },
  ],
}

const SURVEILLANCES = [
  {
    id: 's1', aerodrome_id: 'aero1', type: 'periodique', statut: 'rapport_signe',
    date_debut: '2026-03-01T08:00:00.000Z', date_fin: '2026-03-02T17:00:00.000Z',
  },
  {
    id: 's2', aerodrome_id: 'aero1', type: 'suivi_ecarts', statut: 'en_cours',
    date_debut: '2026-07-01T08:00:00.000Z', date_fin: '2026-07-02T17:00:00.000Z',
  },
  {
    id: 's3', aerodrome_id: 'autre', type: 'periodique', statut: 'en_cours',
    date_debut: '2026-08-01T08:00:00.000Z', date_fin: '2026-08-02T17:00:00.000Z',
  },
]

const ITEMS = {
  s1: [{ resultat: 'SA' }, { resultat: 'SA' }, { resultat: 'SA' }, { resultat: 'NS' }],
  s2: [{ resultat: 'SA' }, { resultat: 'SA' }, { resultat: 'NS' }, { resultat: 'NS' }, { resultat: 'NV' }],
}

const ECARTS = [
  { id: 'e1', surveillance_id: 's1', niveau_risque: 'critique', statut: 'cloture' },
  { id: 'e2', surveillance_id: 's1', niveau_risque: 'eleve', statut: 'en_retard' },
  { id: 'e3', surveillance_id: 's1', niveau_risque: 'moyen', statut: 'pac_accepte' },
  { id: 'e4', surveillance_id: 's2', niveau_risque: 'eleve', statut: 'cloture' },
  { id: 'e5', surveillance_id: 's2', niveau_risque: 'moyen', statut: 'pac_soumis' },
  { id: 'e6', surveillance_id: 's3', niveau_risque: 'critique', statut: 'ouvert' },
]

const HISTORIQUE = construireHistoriqueSurveillanceAerodrome({
  aerodromeId: 'aero1',
  surveillanceCouranteId: 's2',
  surveillanceCourante: SURVEILLANCES[1],
  surveillances: SURVEILLANCES,
  itemsCourants: ITEMS.s2,
  checklistItemsParSurveillance: ITEMS,
  ecarts: ECARTS,
  profil: PROFIL,
})

describe('historique pluri-surveillances d’un aérodrome', () => {
  test('filtre par aérodrome, trie chronologiquement et calcule conformité / écarts / PAC', () => {
    expect(HISTORIQUE.points.map(p => p.surveillanceId)).toEqual(['s1', 's2'])
    expect(HISTORIQUE.aPlusieursSurveillances).toBe(true)
    const [s1, s2] = HISTORIQUE.points
    expect(s1.conformite).toBe(75)
    expect(s1.ecartsTotal).toBe(3)
    expect(s1.ecartsClotures).toBe(1)
    expect(s1.ecartsCritiques).toBe(1)
    expect(s1.ecartsEnRetard).toBe(1)
    expect(s1.pacTotal).toBe(3)
    expect(s1.tauxCloturePac).toBe(33)
    expect(s1.tauxClotureEcarts).toBe(33)
    expect(s2.conformite).toBe(50)
    expect(s2.ecartsTotal).toBe(2)
    expect(s2.ecartsClotures).toBe(1)
    expect(s2.pacTotal).toBe(2)
    expect(s2.tauxCloturePac).toBe(50)
  })

  test('construit l’évolution du score de risque (historique + score courant)', () => {
    expect(HISTORIQUE.evolutionRisque.map(p => p.valeur)).toEqual([58, 65, 72])
    expect(HISTORIQUE.evolutionRisque.every(p => p.libelle.includes('/'))).toBe(true)
  })
})

describe('graphiques explicatifs et de progression', () => {
  test('génère les courbes/barres pertinentes et les ordonne selon le profil', () => {
    const indicateurs = construireIndicateursRapportSurveillance({
      profil: PROFIL,
      items: ITEMS.s2,
      ecarts: ECARTS.filter(e => e.surveillance_id === 's2'),
    })
    const suivi = construireGraphiquesResultats({
      indicateurs,
      historique: HISTORIQUE,
      profil: resoudreProfilRapport({ type: 'suivi_ecarts', aChecklistStandard: true }),
    })
    const ids = suivi.map(g => g.id)
    expect(ids).toContain('evolution-risque')
    expect(ids).toContain('evolution-conformite')
    expect(ids).toContain('evolution-cloture-pac')
    expect(ids).toContain('evolution-cloture-ecarts')
    expect(ids).toContain('ecarts-par-surveillance')
    expect(ids).toContain('repartition-checklist')
    expect(ids.indexOf('evolution-cloture-pac')).toBeLessThan(ids.indexOf('evolution-risque'))
    expect(suivi.find(g => g.id === 'evolution-risque')?.variante).toBe('ligne')
    expect(tonSelonScore(85)).toBe('success')
    expect(tonSelonScore(65)).toBe('primary')
    expect(tonSelonScore(45)).toBe('warning')
    expect(tonSelonScore(20)).toBe('danger')
    const html = graphiquesVersHtml(suivi)
    expect(html).toContain('Graphiques explicatifs et évolution')
    expect(html).toContain('<svg')
    expect(html).toContain('Évolution de la clôture des PAC')
    expect(html).toContain('Évolution du niveau de risque global')
  })

  test('le rapport PDF/Word reçoit les graphiques (dont courbes d’évolution)', () => {
    const rapport = construireRapportSurveillance({
      surveillance: SURVEILLANCES[1],
      aerodrome: { id: 'aero1', nom: 'Aéroport de Ziguinchor', code_oaci: 'GOGG' },
      profil: PROFIL,
      items: ITEMS.s2,
      ecarts: ECARTS.filter(e => e.surveillance_id === 's2'),
      utilisateurs: [],
      sections: { resume: '<p>Suivi.</p>' },
      reference: 'GOGG_2026_07_SURV',
      historique: HISTORIQUE,
    })
    const resultats = rapport.sections.find(s => /RÉSULTATS/.test(s.titre))
    expect(resultats).toBeDefined()
    const graphiques = (resultats?.blocs || []).filter(b => b.type === 'graphique')
    expect(graphiques.length).toBeGreaterThanOrEqual(4)
    expect(graphiques.some(b => b.type === 'graphique' && b.variante === 'ligne' && b.titre === 'Évolution du niveau de risque global')).toBe(true)
    expect(graphiques.some(b => b.type === 'graphique' && b.variante === 'ligne' && b.titre === 'Évolution de la clôture des PAC')).toBe(true)
    expect(graphiques.some(b => b.type === 'graphique' && b.titre === 'Graphiques explicatifs et évolution')).toBe(false)
    const sousTitres = (resultats?.blocs || []).filter(b => b.type === 'sousTitre').map(b => b.type === 'sousTitre' ? b.texte : '')
    expect(sousTitres).toContain('Graphiques explicatifs et évolution')
  })
})

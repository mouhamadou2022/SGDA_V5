// lib/__tests__/rapportMoteur.test.ts
// Moteur unique des rapports : builders de graphiques, dérivation générique,
// sections normalisées, enrichissement multi-modules et rendu CSV.

import {
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  deriverAnalyseDepuisPaquet,
  deriverGraphiquesDepuisPaquet,
  enrichirRapportAvecPaquet,
  genererRapportDeterministeDepuisPaquet,
  graphiqueAnneau,
  graphiqueBarres,
  graphiqueCourbes,
  graphiqueEmpile,
  graphiqueJauge,
  graphiqueLigne,
  graphiqueRadar,
  tonNiveauMoteur,
  tonScoreMoteur,
} from '../documents/rapports/moteurRapport'
import { construireCsvRapport, ENTETES_CSV_RAPPORT, rendreRapportCsv } from '../documents/rapports/renduCsv'
import { collecterPaquetRapport, type EtatDonneesRapport } from '../documents/rapports/donnees'
import { nomFichierRapportIA, normaliserBloc, type RapportIANormalise } from '../documents/rapports/modele'

const ETAT: EtatDonneesRapport = {
  aerodromes: [
    { id: 'a1', code_oaci: 'GOTT', nom: 'Aéroport de Tambacounda', region: 'Tambacounda', type: 'national', type_entite: 'aerodrome', statut: 'actif', categorie_sslia: '5', statut_sgs: 'complet', maturite_sgs: 2, exploitant_nom: 'ANACIM', statut_certification: 'certifie', aides_visuelles: ['PAPI'] },
    { id: 'a2', code_oaci: 'GOBD', nom: 'Aéroport Blaise Diagne', region: 'Dakar', type: 'international', type_entite: 'aerodrome', statut: 'actif', categorie_sslia: '9', statut_sgs: 'complet', maturite_sgs: 4, exploitant_nom: 'LAS SA', statut_certification: 'certifie' },
  ],
  profilsRisque: {
    a1: { score_global: 60, niveau: 'moyen', tendance: 'baisse', c1: 20, c2: 50, c3: 55, c4: 70, c5: 45, prediction_3m: 55, prediction_6m: 50 },
    a2: { score_global: 82, niveau: 'faible', tendance: 'stable', c1: 80, c2: 70, c3: 75, c4: 65, c5: 80, prediction_3m: 80, prediction_6m: 79 },
  },
  ecarts: [
    { id: 'e1', aerodrome_id: 'a1', surveillance_id: 's1', reference: 'ECA-1', domaine: 'SGS', libelle: 'Fissure piste', niveau_risque: 'critique', statut: 'ouvert', delai_pac: '2020-01-01', pac: { actions: [{}, {}] } },
    { id: 'e2', aerodrome_id: 'a1', surveillance_id: 's1', reference: 'ECA-2', domaine: 'PHY', libelle: 'Marquage', niveau_risque: 'eleve', statut: 'preuves_soumises' },
    { id: 'e3', aerodrome_id: 'a2', reference: 'ECA-3', domaine: 'OPS', libelle: 'Clôturé', niveau_risque: 'faible', statut: 'cloture' },
  ],
  surveillances: [
    { id: 's1', aerodrome_id: 'a1', type: 'suivi_ecarts', portee: ['SGS', 'PHY'], chef_id: 'u1', equipe_ids: ['u1', 'u2'], date_debut: '2026-12-14', date_fin: '2026-12-18', statut: 'rapport_signe', score_global: 75 },
    { id: 's2', aerodrome_id: 'a2', type: 'periodique', portee: ['AGA'], chef_id: 'u2', equipe_ids: ['u2'], date_debut: '2026-11-02', date_fin: '2026-11-04', statut: 'transmise' },
  ],
  utilisateurs: [
    { id: 'u1', prenom: 'Alioune', nom: 'THIAM', role: 'inspector', fonction: 'Inspecteur principal', poste: 'chef_ssa' },
    { id: 'u2', prenom: 'Mouhamadou', nom: 'BA', role: 'inspector', fonction: 'Inspecteur AGA', poste: 'inspecteur' },
  ],
  checklistItems: {
    s1: [
      { domaine: 'SGS', resultat: 'SA' },
      { domaine: 'SGS', resultat: 'NS' },
      { domaine: 'PHY', resultat: 'SA' },
      { domaine: 'PHY', resultat: 'NV' },
      { domaine: 'PHY', resultat: 'NA' },
    ],
  },
}

const ETAT_ML: EtatDonneesRapport = {
  ...ETAT,
  activeModelName: 'Random Forest',
  activeModelTrainedAt: '2026-12-15T10:00:00Z',
  rfSamplesCount: 48,
  learningFeedbacks: [{ id: 'f1' }, { id: 'f2' }],
  recalibrationAlerts: [
    { id: 'al1', niveau: 'warning', message: 'Dérive détectée', traitee: false },
    { id: 'al2', message: 'ok', traitee: true },
  ],
  benchmarkOutcome: {
    ranked: [{ nom: 'Random Forest', score: 86.4, accuracy: 0.85, f1Score: 0.84, rocAuc: 0.9 }],
    executedAt: '2026-12-15T10:00:00Z',
    datasetSize: 48,
  },
  calculatePerformance: () => ({ precision_globale: 0.9, precision_par_domaine: {} }),
  getDetailedLearningStats: () => ({ taux_justesse: 84.2, precision_par_domaine: { SGS: 90, OPS: 78.5 } }),
  getMLRiskCorrelation: () => ({ convergenceScore: 73 }),
}

describe('moteur unique — builders de graphiques', () => {
  test('tons sémantiques score et niveau', () => {
    expect(tonScoreMoteur(85)).toBe('success')
    expect(tonScoreMoteur(65)).toBe('primary')
    expect(tonScoreMoteur(40)).toBe('warning')
    expect(tonScoreMoteur(10)).toBe('danger')
    expect(tonNiveauMoteur('critique')).toBe('danger')
    expect(tonNiveauMoteur('élevé')).toBe('warning')
    expect(tonNiveauMoteur('moyen')).toBe('primary')
    expect(tonNiveauMoteur('faible')).toBe('success')
  })

  test('jauge borne les valeurs et renseigne le ton', () => {
    const g = graphiqueJauge('Score', { valeur: 130, max: 100, libelle: 'Score global', affichage: '100/100' })
    expect(g.variante).toBe('jauge')
    expect(g.items[0]).toMatchObject({ valeur: 100, affichage: '100/100', ton: 'success' })
  })

  test('anneau, barres, radar, ligne et empile filtrent les données invalides', () => {
    expect(graphiqueAnneau('Vide', [{ libelle: 'A', valeur: 0 }])).toBeNull()
    const anneau = graphiqueAnneau('Niveaux', [
      { libelle: 'Critique', valeur: 2, ton: 'danger' },
      { libelle: 'Élevé', valeur: 0 },
    ], { centre: { valeur: '2', libelle: 'Écarts' }, max: 2 })
    expect(anneau?.items).toHaveLength(1)
    expect(anneau?.centre).toEqual({ valeur: '2', libelle: 'Écarts' })

    expect(graphiqueBarres('Vide', [])).toBeNull()
    const barres = graphiqueBarres('Domaines', [{ libelle: 'SGS', valeur: 3, ton: 'warning' }])
    expect(barres).toMatchObject({ variante: 'barres', max: 3, items: [{ libelle: 'SGS', valeur: 3, affichage: '3', ton: 'warning' }] })

    expect(graphiqueRadar('Radar', [
      { libelle: 'C1', valeur: 20 },
      { libelle: 'C2', valeur: 50 },
      { libelle: 'C3', valeur: 55 },
    ])?.variante).toBe('radar')
    expect(graphiqueRadar('Deux', [{ libelle: 'C1', valeur: 20 }, { libelle: 'C2', valeur: 50 }])?.variante).toBe('barres')

    const ligne = graphiqueLigne('Trajectoire', [{ libelle: 'Actuel', valeur: 60 }, { libelle: '3 mois', valeur: 55 }])
    expect(ligne).toMatchObject({ variante: 'ligne', max: 60 })

    expect(graphiqueCourbes('Courbes', ['T1', 'T2'], [{ nom: 'Série A', valeurs: [null, null] }])).toBeNull()
    const courbes = graphiqueCourbes('Courbes', ['T1', 'T2'], [
      { nom: 'Série A', valeurs: [10, 20], ton: 'primary' },
      { nom: 'Série B', valeurs: [null, 15] },
    ])
    expect(courbes).toMatchObject({ variante: 'courbes', categories: ['T1', 'T2'], max: 20 })
    expect(courbes?.series).toHaveLength(2)

    const empile = graphiqueEmpile('Empilé', [{
      libelle: 'SGS',
      valeur: 5,
      segments: [
        { libelle: 'SA', valeur: 3, ton: 'success' },
        { libelle: 'NS', valeur: 2, ton: 'danger' },
      ],
    }])
    expect(empile?.items[0].segments).toHaveLength(2)
  })

  test('compactage déduplique et limite le nombre de graphiques', () => {
    const g1 = graphiqueBarres('A', [{ libelle: 'X', valeur: 1 }])!
    const g2 = graphiqueBarres('A', [{ libelle: 'X', valeur: 1 }])!
    const g3 = graphiqueBarres('B', [{ libelle: 'X', valeur: 2 }])!
    expect(compacterGraphiques([g1, g2, g3], 5).map(g => g.titre)).toEqual(['A', 'B'])
  })

  test('sections normalisées : intro ≥ 120 caractères et analyse structurée', () => {
    const g = graphiqueBarres('Test', [{ libelle: 'X', valeur: 1 }])!
    expect(construireSectionGraphiques([], 'intro')).toBeNull()
    const section = construireSectionGraphiques([g], 'court')
    expect(section?.titre).toBe('Graphiques et lecture visuelle')
    const paragraphe = section?.blocs[0]
    expect(paragraphe?.type).toBe('paragraphe')
    if (paragraphe?.type === 'paragraphe') expect(paragraphe.texte.length).toBeGreaterThanOrEqual(120)

    expect(construireSectionAnalyseApprofondie({ tendances: [], vigilances: [], orientations: [] })).toBeNull()
    const analyse = construireSectionAnalyseApprofondie({
      tendances: ['Tendance A'],
      vigilances: ['Vigilance B'],
      orientations: ['Orientation C'],
    })
    expect(analyse?.titre).toBe('Analyse approfondie')
    const textes = analyse?.blocs.map(b => (b.type === 'sousTitre' ? b.texte : '')).filter(Boolean)
    expect(textes).toEqual(['Tendances et dynamique', 'Points de vigilance et précautions', 'Orientations et suite à donner'])
  })
})

describe('dérivation générique et enrichissement', () => {
  test('dérive des graphiques depuis les KPI et tableaux du paquet', () => {
    const paquet = collecterPaquetRapport({ module: 'global' }, ETAT)
    const sansGraphiques = { ...paquet, graphiques: undefined }
    const derives = deriverGraphiquesDepuisPaquet(sansGraphiques)
    expect(derives.length).toBeGreaterThanOrEqual(2)
    expect(derives.every(g => g.items.every(i => Number.isFinite(i.valeur)))).toBe(true)
    // Quand le paquet fournit des graphiques, ils sont repris tels quels.
    expect(deriverGraphiquesDepuisPaquet(paquet)).toEqual(paquet.graphiques)
  })

  test('dérive une analyse déterministe même sans analyse explicite', () => {
    const paquet = collecterPaquetRapport({ module: 'global' }, ETAT)
    const analyse = deriverAnalyseDepuisPaquet({ ...paquet, analyseApprofondie: undefined })
    expect(analyse.tendances.length).toBeGreaterThan(0)
    expect(analyse.vigilances.length).toBeGreaterThan(0)
    expect(analyse.orientations.length).toBeGreaterThan(0)
    expect(deriverAnalyseDepuisPaquet(paquet)).toEqual(paquet.analyseApprofondie)
  })

  test('enrichit un rapport sans écraser ses blocs ni dupliquer les sections', () => {
    const paquet = collecterPaquetRapport({ module: 'aerodrome', aerodromeId: 'a1' }, ETAT)
    const base: RapportIANormalise = {
      meta: { titre: 'RAPPORT TEST', date: '21/12/2026' },
      resume: [{ type: 'paragraphe', texte: 'Résumé de test suffisamment long pour être conservé tel quel.' }],
      sections: [
        { titre: 'Contexte', blocs: [{ type: 'paragraphe', texte: 'Texte rédigé par l’IA à préserver.' }] },
        { titre: 'Conclusion', blocs: [{ type: 'paragraphe', texte: 'Conclusion existante.' }] },
      ],
      annexes: [],
    }
    const enrichi = enrichirRapportAvecPaquet(base, paquet)
    const titres = enrichi.sections.map(s => s.titre)
    expect(titres).toContain('Graphiques et lecture visuelle')
    expect(titres).toContain('Analyse approfondie')
    expect(titres.indexOf('Analyse approfondie')).toBeLessThan(titres.indexOf('Conclusion'))
    expect(JSON.stringify(enrichi)).toContain('Texte rédigé par l’IA à préserver.')
    // Idempotence : un second passage n'ajoute rien.
    const deuxieme = enrichirRapportAvecPaquet(enrichi, paquet)
    expect(deuxieme.sections.filter(s => s.titre === 'Analyse approfondie')).toHaveLength(1)
    expect(deuxieme.sections.filter(s => s.titre === 'Graphiques et lecture visuelle')).toHaveLength(1)
  })

  test('ne casse pas un rapport qui contient déjà au moins 2 graphiques', () => {
    const paquet = collecterPaquetRapport({ module: 'global' }, ETAT)
    const g = graphiqueBarres('Existant', [{ libelle: 'A', valeur: 1 }])!
    const rapport: RapportIANormalise = {
      meta: { titre: 'RAPPORT', date: '21/12/2026' },
      resume: [{ type: 'paragraphe', texte: 'Résumé long existant pour la conservation du rapport fourni.' }],
      sections: [{
        titre: 'Résultats',
        blocs: [
          { type: 'paragraphe', texte: 'Paragraphe explicatif long existant qui doit rester intact dans le rapport final.' },
          g,
          { ...g, titre: 'Existant 2' },
        ],
      }],
      annexes: [],
    }
    const enrichi = enrichirRapportAvecPaquet(rapport, paquet)
    expect(enrichi.sections.some(s => s.titre === 'Graphiques et lecture visuelle')).toBe(false)
    expect(enrichi.sections.some(s => s.titre === 'Analyse approfondie')).toBe(true)
  })
})

describe('moteur multi-modules — graphiques et analyse depuis les données réelles', () => {
  const cas: Array<{ nom: string; demande: Parameters<typeof collecterPaquetRapport>[0]; etat: EtatDonneesRapport }> = [
    { nom: 'aérodrome', demande: { module: 'aerodrome', aerodromeId: 'a1' }, etat: ETAT },
    { nom: 'profil de risque (site)', demande: { module: 'profil_risque', aerodromeId: 'a1' }, etat: ETAT },
    { nom: 'profil de risque (réseau)', demande: { module: 'profil_risque' }, etat: ETAT },
    { nom: 'surveillance', demande: { module: 'surveillance', surveillanceId: 's1' }, etat: ETAT },
    { nom: 'global', demande: { module: 'global' }, etat: ETAT },
    { nom: 'monitoring ML', demande: { module: 'ml_monitoring' }, etat: ETAT_ML },
  ]

  test.each(cas)('$nom : au moins 2 graphiques exacts + analyse approfondie complète', ({ demande, etat }) => {
    const paquet = collecterPaquetRapport(demande, etat)
    expect(Array.isArray(paquet.graphiques)).toBe(true)
    expect(paquet.graphiques!.length).toBeGreaterThanOrEqual(2)
    expect(paquet.graphiques!.every(g => g.type === 'graphique')).toBe(true)
    expect(paquet.graphiques!.every(g => g.items.length > 0 || (g.series?.length || 0) > 0)).toBe(true)
    expect(paquet.analyseApprofondie).toBeDefined()
    expect(paquet.analyseApprofondie!.tendances.length).toBeGreaterThan(0)
    expect(paquet.analyseApprofondie!.vigilances.length).toBeGreaterThan(0)
    expect(paquet.analyseApprofondie!.orientations.length).toBeGreaterThan(0)

    const rapport = genererRapportDeterministeDepuisPaquet(paquet, p => ({
      meta: {
        titre: p.metaSuggeree.titre || 'RAPPORT',
        date: p.dateDonnees,
        module: p.moduleLibelle,
      },
      resume: [{ type: 'paragraphe', texte: `Synthèse réelle de ${p.objet} arrêtée au ${p.dateDonnees} avec les indicateurs du paquet.` }],
      sections: [{ titre: 'Données', blocs: [{ type: 'paragraphe', texte: `Données réelles de ${p.objet} au ${p.dateDonnees} pour le rapport.` }] }],
      annexes: [],
    }))
    const sectionGraphiques = rapport.sections.find(s => s.titre === 'Graphiques et lecture visuelle')
    expect(sectionGraphiques).toBeDefined()
    const nbGraphiques = sectionGraphiques!.blocs.filter(b => b.type === 'graphique').length
    expect(nbGraphiques).toBeGreaterThanOrEqual(2)
    expect(rapport.sections.some(s => s.titre === 'Analyse approfondie')).toBe(true)
  })

  test('les valeurs des graphiques reproduisent exactement les données du paquet', () => {
    const paquet = collecterPaquetRapport({ module: 'aerodrome', aerodromeId: 'a1' }, ETAT)
    const jauge = paquet.graphiques!.find(g => g.variante === 'jauge')
    expect(jauge?.items[0].valeur).toBe(60)
    const radar = paquet.graphiques!.find(g => g.variante === 'radar')
    expect(radar?.items.map(i => i.valeur)).toEqual([20, 50, 55, 70, 45])
    const anneau = paquet.graphiques!.find(g => g.titre === 'Écarts ouverts par niveau de risque')
    expect(anneau?.centre).toMatchObject({ valeur: '2' })
  })
})

describe('modèle et rendu CSV', () => {
  test('normaliserBloc conserve le ton du graphique et des segments', () => {
    const bloc = normaliserBloc({
      type: 'graphique',
      titre: 'Empilé',
      variante: 'empile',
      ton: 'warning',
      items: [{
        libelle: 'SGS',
        valeur: 5,
        ton: 'primary',
        segments: [{ libelle: 'SA', valeur: 3, ton: 'success' }, { libelle: 'NS', valeur: 2, ton: 'danger' }],
      }],
    })
    expect(bloc).toMatchObject({ type: 'graphique', variante: 'empile', ton: 'warning' })
    if (bloc?.type === 'graphique') {
      expect(bloc.items[0].ton).toBe('primary')
      expect(bloc.items[0].segments?.map(s => s.ton)).toEqual(['success', 'danger'])
    }
  })

  test('nom de fichier CSV', () => {
    const csv = nomFichierRapportIA({ titre: 'Rapport éè àé', reference: 'ANACIM/DNAA/RISQUE 2026' }, 'csv')
    expect(csv).toMatch(/^ANACIM_DNAA_RISQUE_2026_\d{8}\.csv$/)
  })

  test('CSV long : en-têtes, BOM, échappement et neutralisation des formules', () => {
    const rapport: RapportIANormalise = {
      meta: { titre: 'RAPPORT; "TEST"', reference: 'REF-1', date: '21/12/2026', module: 'Test' },
      resume: [{ type: 'paragraphe', texte: '=SUM(A1:A2); "citation"' }],
      sections: [{
        titre: 'Résultats',
        blocs: [
          {
            type: 'graphique',
            titre: 'Écarts',
            variante: 'barres',
            max: 5,
            ton: 'warning',
            items: [{ libelle: 'Critique', valeur: 2, affichage: '2 (100 %)', ton: 'danger' }],
            note: 'Source : registre.',
          },
          {
            type: 'tableau',
            titre: 'Détail',
            entetes: ['Réf', 'Statut'],
            lignes: [['ECA-1', 'Ouvert; "à traiter"']],
          },
        ],
      }],
      annexes: [],
    }
    const csv = construireCsvRapport(rapport)
    expect(csv.charCodeAt(0)).toBe(0xFEFF)
    const lignes = csv.slice(1).split('\n')
    expect(lignes[0]).toBe(ENTETES_CSV_RAPPORT.join(';'))
    expect(lignes.some(l => l.startsWith('Métadonnées;meta;Titre;titre;'))).toBe(true)
    // La formule est neutralisée par apostrophe et la cellule contenant « ; » est entre guillemets.
    expect(lignes.some(l => l.includes("'=SUM(A1:A2); \"\"citation\"\""))).toBe(true)
    expect(lignes.some(l => l.includes('Résultats;graphique;Écarts;Critique;2 (100 %);'))).toBe(true)
    expect(lignes.some(l => l.includes('barres | valeur=2 | max=5'))).toBe(true)
    expect(lignes.some(l => l.includes('Résultats;tableau;Détail;ECA-1;"Ouvert; ""à traiter""";'))).toBe(true)
    expect(lignes.some(l => l.includes('Réf: ECA-1 | Statut: Ouvert; ""à traiter""'))).toBe(true)
    expect(construireCsvRapport(rapport, { bom: false }).charCodeAt(0)).not.toBe(0xFEFF)
  })

  test('rendreRapportCsv produit un Blob UTF-8 typé text/csv', async () => {
    const rapport: RapportIANormalise = {
      meta: { titre: 'RAPPORT CSV', date: '21/12/2026' },
      resume: [{ type: 'paragraphe', texte: 'Résumé du rapport exporté en CSV.' }],
      sections: [{ titre: 'Section', blocs: [{ type: 'paragraphe', texte: 'Contenu de la section.' }] }],
      annexes: [],
    }
    const blob = await rendreRapportCsv(rapport)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toContain('text/csv')
    const texte = await new Promise<string>((resolve, reject) => {
      const lecteur = new FileReader()
      lecteur.onload = () => resolve(String(lecteur.result))
      lecteur.onerror = () => reject(lecteur.error)
      lecteur.readAsText(blob)
    })
    expect(texte).toContain('Section;Type;Titre;Libellé;Valeur;Détail;Source')
    expect(texte).toContain('RAPPORT CSV')
    expect(texte).toContain('Contenu de la section.')
  })
})

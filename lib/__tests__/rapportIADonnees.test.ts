// lib/__tests__/rapportIADonnees.test.ts
// Collecte déterministe des données réelles pour le rédacteur de rapports IA.

import { collecterPaquetRapport, type EtatDonneesRapport } from '../documents/rapportIA/donnees'
import { construireMessageRedactionRapport } from '../documents/rapportIA/prompt'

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

describe('collecte des données de rapport IA', () => {
  test('module aérodrome : fiche, profil C1-C5, écarts, faits et KPIs exacts', () => {
    const paquet = collecterPaquetRapport({ module: 'aerodrome', aerodromeId: 'a1' }, ETAT)
    expect(paquet.metaSuggeree.titre).toContain('GOTT')
    expect(paquet.objet).toContain('Tambacounda')
    expect(paquet.indicateursCles).toEqual(expect.arrayContaining([
      { libelle: 'Score global de risque', valeur: '60/100' },
      { libelle: 'Niveau de risque', valeur: 'Moyen' },
      { libelle: 'Écarts ouverts', valeur: '2' },
      { libelle: 'Écarts critiques ouverts', valeur: '1' },
    ]))
    const titres = paquet.tableaux.map(t => t.titre)
    expect(titres).toEqual(expect.arrayContaining(['Fiche signalétique de l’aérodrome', 'Profil de risque C1–C5', 'Écarts ouverts (2)']))
    const fiche = paquet.tableaux[0]
    expect(fiche.lignes.find(l => l[0] === 'Code OACI')?.[1]).toBe('GOTT')
    expect(paquet.faits.join(' ')).toContain('2 écart(s) ouvert(s)')
    expect(paquet.sources).toEqual(expect.arrayContaining(['Aérodromes (SGDA)', 'Profils de risque (SGDA)', 'Écarts (SGDA)']))
    expect(paquet.glossaire.find(g => g.sigle === 'SGS')?.signification).toContain('Système de Gestion de la Sécurité')
    expect(paquet.analyses.join(' ')).toContain('Le critère le plus faible du profil est C1')
    expect(paquet.analyses.join(' ')).toContain('dégradation attendue')
  })

  test('module aérodrome inconnu : repli réseau avec limite explicite', () => {
    const paquet = collecterPaquetRapport({ module: 'aerodrome', aerodromeId: 'inconnu' }, ETAT)
    expect(paquet.objet).toBe('Réseau des aérodromes ANACIM')
    expect(paquet.limites.join(' ')).toContain('introuvable')
  })

  test('module profil de risque : critères, dimension la plus faible et prédictions', () => {
    const paquet = collecterPaquetRapport({ module: 'profil_risque', aerodromeId: 'a1' }, ETAT)
    expect(paquet.indicateursCles).toEqual(expect.arrayContaining([
      { libelle: 'Score global', valeur: '60/100' },
      { libelle: 'Tendance', valeur: 'baisse' },
      { libelle: 'Prédiction 3 mois', valeur: '55/100' },
    ]))
    expect(paquet.faits.join(' ')).toContain('Dimension la plus faible : C1')
    expect(paquet.faits.join(' ')).toContain('2 écart(s) ouvert(s)')
  })

  test('module profil de risque sans site : vue d’ensemble du réseau', () => {
    const paquet = collecterPaquetRapport({ module: 'profil_risque' }, ETAT)
    expect(paquet.indicateursCles).toEqual(expect.arrayContaining([
      { libelle: 'Profils calculés', valeur: '2' },
      { libelle: 'Score moyen', valeur: '71/100' },
      { libelle: 'En dégradation', valeur: '1' },
    ]))
    const tableau = paquet.tableaux.find(t => t.titre === 'Profils de risque par aérodrome')
    expect(tableau?.lignes[0][0]).toBe('GOTT') // tri du plus risqué au moins risqué
  })

  test('module surveillance : checklist, équipe, écarts et PAC', () => {
    const paquet = collecterPaquetRapport({ module: 'surveillance', surveillanceId: 's1' }, ETAT)
    expect(paquet.objet).toContain('GOTT')
    expect(paquet.indicateursCles).toEqual(expect.arrayContaining([
      { libelle: 'Taux de conformité checklist', valeur: '67 %' },
      { libelle: 'Écarts relevés', valeur: '2' },
      { libelle: 'Écarts critiques', valeur: '1' },
    ]))
    const equipe = paquet.tableaux.find(t => t.titre === 'Équipe d’inspection')
    expect(equipe?.lignes).toHaveLength(2)
    expect(equipe?.lignes[0][2]).toBe("Chef d'équipe")
    const checklist = paquet.tableaux.find(t => t.titre === 'Synthèse de la checklist')
    expect(checklist?.lignes.some(l => l[0] === 'SGS' && l[2] === '1' && l[3] === '1')).toBe(true)
    expect(paquet.tableaux.some(t => t.titre === 'Écarts (2)')).toBe(true)
    expect(paquet.faits.join(' ')).toContain('2 action(s) PAC déclarée(s)')
    expect(paquet.metaSuggeree.reference).toMatch(/^ANACIM\/DNAA\/GOTT\/SC\/2026\//)
    expect(paquet.analyses.join(' ')).toContain('taux de conformité s\'établit à 67 %')
    expect(paquet.analyses.join(' ')).toContain('Domaines les plus fragiles')
    expect(paquet.glossaire.some(g => g.sigle === 'PAC')).toBe(true)
  })

  test('module surveillance inconnue : synthèse des surveillances du réseau', () => {
    const paquet = collecterPaquetRapport({ module: 'surveillance', surveillanceId: 'absent' }, ETAT)
    expect(paquet.metaSuggeree.titre).toContain('SYNTHÈSE DES SURVEILLANCES')
    expect(paquet.tableaux[0].titre).toBe('Surveillances récentes')
    expect(paquet.tableaux[0].lignes[0][0]).toBe('14/12/2026')
    expect(paquet.tableaux[0].lignes[0][3]).toBe('Rapport signé')
    expect(paquet.limites.join(' ')).toContain('introuvable')
  })

  test('module monitoring ML : KPIs et tables calculés, sans plantage si données absentes', () => {
    const etatMl: EtatDonneesRapport = {
      ...ETAT,
      activeModelName: 'Random Forest',
      activeModelTrainedAt: '2026-12-15T10:00:00Z',
      rfSamplesCount: 48,
      learningFeedbacks: [{ id: 'f1' }, { id: 'f2' }],
      recalibrationAlerts: [{ id: 'al1', niveau: 'warning', message: 'Dérive détectée', traitee: false }, { id: 'al2', message: 'ok', traitee: true }],
      benchmarkOutcome: { ranked: [{ nom: 'Random Forest', score: 86.4, accuracy: 0.85, f1Score: 0.84, rocAuc: 0.9 }], executedAt: '2026-12-15T10:00:00Z', datasetSize: 48 },
      calculatePerformance: () => ({ precision_globale: 0.9, precision_par_domaine: {} }),
      getDetailedLearningStats: () => ({ taux_justesse: 84.2, precision_par_domaine: { SGS: 90, OPS: 78.5 } }),
      getMLRiskCorrelation: () => ({ convergenceScore: 73 }),
    }
    const paquet = collecterPaquetRapport({ module: 'ml_monitoring', instruction: 'Mettre en avant les alertes' }, etatMl)
    expect(paquet.instruction).toBe('Mettre en avant les alertes')
    expect(paquet.indicateursCles).toEqual(expect.arrayContaining([
      { libelle: 'Précision apprentissage', valeur: '84.2 %' },
      { libelle: 'Modèle actif', valeur: 'Random Forest' },
      { libelle: 'Corrélation ML / risque', valeur: '73 %' },
      { libelle: 'Alertes de recalibrage', valeur: '1' },
      { libelle: 'Échantillons d’entraînement', valeur: '48' },
    ]))
    expect(paquet.tableaux.map(t => t.titre)).toEqual(expect.arrayContaining([
      'Benchmark des modèles ML', 'Précision par domaine', 'Alertes de recalibrage en attente',
    ]))
    expect(paquet.faits.join(' ')).toContain('Meilleur modèle au benchmark : Random Forest')
    expect(paquet.analyses.join(' ')).toContain('Le modèle actif (Random Forest) est aussi le mieux classé au benchmark')
    expect(paquet.analyses.join(' ')).toContain('volume de feedbacks d’apprentissage est limité (2)')

    const vide = collecterPaquetRapport({ module: 'ml_monitoring' }, {})
    expect(vide.faits.length).toBeGreaterThan(0)
    expect(vide.limites.join(' ')).toContain('Aucun feedback')
  })

  test('module global : un aérodrome cité dans la consigne est confirmé comme référencé', () => {
    const paquet = collecterPaquetRapport({ module: 'global', instruction: 'Focus sur GOTT' }, ETAT)
    expect(paquet.faits.join(' ')).toContain('Aérodrome mentionné dans la consigne : GOTT')
    expect(paquet.faits.join(' ')).toContain('bien référencé dans le réseau')
  })

  test('module global : synthèse réseau cohérente', () => {
    const paquet = collecterPaquetRapport({ module: 'global' }, ETAT)
    expect(paquet.metaSuggeree.titre).toContain('SYNTHÈSE')
    expect(paquet.indicateursCles).toEqual(expect.arrayContaining([
      { libelle: 'Aérodromes suivis', valeur: '2' },
      { libelle: 'Score moyen', valeur: '71/100' },
      { libelle: 'Écarts ouverts', valeur: '2' },
    ]))
    const situation = paquet.tableaux.find(t => t.titre === 'Situation par aérodrome')
    expect(situation?.lignes[0][0]).toBe('GOTT')
    expect(situation?.lignes[1][0]).toBe('GOBD')
  })

  test('message de rédaction transmet le paquet complet et la consigne au modèle', () => {
    const paquet = collecterPaquetRapport({ module: 'aerodrome', aerodromeId: 'a1', instruction: 'Insister sur les écarts critiques' }, ETAT)
    const message = construireMessageRedactionRapport(paquet, { format: 'word', redacteur: 'Mouhamadou BA' })
    expect(message).toContain('PAQUET DE DONNÉES RÉELLES')
    expect(message).toContain('Insister sur les écarts critiques')
    expect(message).toContain('Format de sortie demandé : Word')
    expect(message).toContain('"module": "aerodrome"')
    expect(message).toContain('GOTT')
    const erreur = construireMessageRedactionRapport(paquet, { erreurPrecedente: 'Résumé manquant' })
    expect(erreur).toContain('Résumé manquant')
  })
})

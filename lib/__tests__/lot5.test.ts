// lib/__tests__/lot5.test.ts
// Tests des lots 5 : Regulatory Gap Analyzer et Safety Radar.
// Vérifie la réutilisation des référentiels/moteurs existants et l'absence
// de nouvelle définition de modèle.

import type { Ecart, KitDocument, ProfilRisque, Surveillance } from '../store'
import { analyserGapsReglementaires } from '../ia/regulatoryGapAnalyzer'
import { evaluerRadarSecurite } from '../ia/safetyRadar'

function makeDoc(overrides: Partial<KitDocument> = {}): KitDocument {
  return {
    id: `doc_${Math.random().toString(36).slice(2, 8)}`,
    nom: 'RAS 14 Vol I',
    type_document: 'reglementation',
    type_document_oaci: 'RAS-14',
    version: '2023.1',
    date_revision: '2023-06-01',
    etat: 'a_jour',
    domaines: ['PHY'],
    fichier_url: '',
    fichier_nom: 'ras14.pdf',
    fichier_taille: 0,
    mots_cles: [],
    accessible_exploitant: false,
    telechargements: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    created_by: 'test',
    ...overrides,
  }
}

function makeEcart(overrides: Partial<Ecart> = {}): Ecart {
  return {
    id: `ec_${Math.random().toString(36).slice(2, 8)}`,
    aerodrome_id: 'aero-1',
    domaine: 'SLI',
    reference: 'ECA-1',
    ref_reglementaire: '',
    libelle: 'Écart sans référence',
    niveau_risque: 'critique',
    statut: 'ouvert',
    delai_pac: '2026-12-31',
    delai_regularisation: '2026-12-31',
    inspecteur_ref_id: 'u1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Ecart
}

function makeSurveillance(overrides: Partial<Surveillance> = {}): Surveillance {
  return {
    id: `surv_${Math.random().toString(36).slice(2, 8)}`,
    aerodrome_id: 'aero-1',
    type: 'programmee',
    portee: ['PHY'],
    equipe_ids: [],
    chef_id: 'u1',
    date_debut: '2026-11-01',
    date_fin: '2026-11-02',
    statut: 'transmise',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-02T00:00:00.000Z',
    ...overrides,
  } as Surveillance
}

function makeProfil(overrides: Partial<ProfilRisque> = {}): ProfilRisque {
  return {
    aerodrome_id: 'aero-1',
    score_global: 85,
    niveau: 'faible',
    c1: 85, c2: 85, c3: 85, c4: 85, c5: 85,
    prediction_3m: 85,
    prediction_6m: 84,
    prediction_12m: 83,
    tendance: 'stable',
    computed_at: '2026-12-20T00:00:00.000Z',
    qualityScore: 90,
    qualite: 'excellente',
    ensemble_confidence: 80,
    ...overrides,
  }
}

describe('Regulatory Gap Analyzer', () => {
  test('détecte documents manquants, obsolètes, sans texte et chapitres manquants', () => {
    const docs = [
      makeDoc({ id: 'd-phy', reference_base: 'RAS 14 Vol I', nom: 'RAS 14 Vol I', type_document_oaci: 'RAS-14',
        extraits: [{
          reference: 'RAS 14 I §3.1.2', titre: 'Chapitre 3 — Pistes', contenu_resume: 'Exigence piste.',
          statut: 'ACTIF', domaines: ['PHY'], type_entite_cible: 'tous', source_document_id: 'd-phy', detecte_le: '2024-01-01',
        }],
      }),
      makeDoc({ id: 'd-old', reference_base: 'RAS 19', nom: 'RAS 19 ancien', etat: 'obsolete', domaines: ['SGS'] }),
      makeDoc({ id: 'd-notext', reference_base: 'Doc 9137 Part 7', nom: 'Guide SSLIA sans texte', type_document_oaci: 'Guides', domaines: ['SLI'] }),
    ]
    const r = analyserGapsReglementaires({
      documents: docs,
      ecarts: [
        makeEcart(),
        makeEcart({ id: 'ec_ok', ref_reglementaire: 'RAS 14 §3.1.2' }),
      ],
      surveillances: [makeSurveillance({ aerodrome_id: 'aero-1', portee: ['PHY'] })],
      aerodromeId: 'aero-1',
      dateReference: '2026-12-20T00:00:00.000Z',
    })
    expect(r.domaines).toHaveLength(9)
    expect(r.domaines.find(d => d.code === 'PHY')?.documentsActifs).toBe(1)
    expect(r.domaines.find(d => d.code === 'PHY')?.surveillanceRecente).toBe(true)
    // SGS n'a qu'un document obsolète (RAS 19) → aucun document actif.
    expect(r.domaines.find(d => d.code === 'SGS')?.documentsActifs).toBe(0)
    expect(r.documentsObsoletes.map(d => d.id)).toContain('d-old')
    expect(r.documentsSansTexte.map(d => d.id)).toContain('d-notext')
    expect(r.ecartsSansReference).toHaveLength(1)
    expect(r.recommandations.some(x => x.domaine === 'SGS')).toBe(true)
    expect(r.scoreGlobal).toBeGreaterThanOrEqual(0)
    expect(r.scoreGlobal).toBeLessThanOrEqual(100)
    expect(r.pointsBloquantsConformite).toContain('SLI: 2 ecarts critiques')
  })

  test('signale les extrats pauvres et les documents en révision', () => {
    const docs = [
      makeDoc({
        id: 'd-pauvre',
        nom: 'RAS 14 Vol I',
        etat: 'en_revision',
        contenu_complet: 'Texte long '.repeat(100),
        extraits: [],
      }),
    ]
    const r = analyserGapsReglementaires({ documents: docs, dateReference: '2026-12-20T00:00:00.000Z' })
    expect(r.documentsEnRevision.map(d => d.id)).toContain('d-pauvre')
    expect(r.documentsExtraitsPauvres.map(d => d.id)).toContain('d-pauvre')
    expect(r.recommandations.some(x => x.titre.includes('extraits pauvres'))).toBe(true)
  })

  test('sans documents : recommandations documentaires prioritaires', () => {
    const r = analyserGapsReglementaires({ documents: [], dateReference: '2026-12-20T00:00:00.000Z' })
    expect(r.scoreCouvertureDocumentaire).toBe(0)
    expect(r.recommandations.filter(x => x.titre.startsWith('Document réglementaire manquant')).length).toBe(9)
  })
})

describe('Safety Radar', () => {
  test('agrège les signaux existants et priorise les alertes critiques', () => {
    const profil = makeProfil({
      score_global: 22,
      niveau: 'critique',
      prediction_3m: 20,
      prediction_interval_3m: { lower: 10, upper: 30 },
      tendance: 'baisse',
      qualityScore: 25,
      qualite: 'faible',
      ensemble_confidence: 35,
      velocity_metrics: { vitesse: -3.5, acceleration: -1, volatilite: 8, temps_avant_seuil_critique: 15, niveau_vigilance: 'critique' },
      proactive_alert: {
        niveau_urgence: 'critique',
        probabilite_degradation_3m: 90,
        probabilite_seuil30_3m: 80,
        probabilite_seuil30_6m: 85,
        message_court: 'Score critique — action immédiate requise',
        message_long: 'Surveillance inopinée requise sous 7 jours.',
        action_suggerer: 'Déclencher mission inopinée immédiate',
        delai_estime_jours: 7,
      },
      incident_prediction_3m: 70,
      incident_prediction_6m: 80,
      hmm_state: { currentStateName: 'dégradation', isTransitioning: true, transitionRisk: 80, daysToCritical: 20 },
      bayesian_black_swan: true,
    })
    const ecarts = [
      makeEcart({ id: 'e1', niveau_risque: 'critique', statut: 'ouvert' }),
      makeEcart({ id: 'e2', niveau_risque: 'critique', statut: 'en_retard' }),
    ]
    const radar = evaluerRadarSecurite({
      profil,
      ecarts,
      surveillances: [],
      evenements: [],
      dateReference: '2026-12-20T00:00:00.000Z',
    })
    expect(radar.indiceVigilance).toBeGreaterThanOrEqual(70)
    expect(['critique', 'eleve']).toContain(radar.niveauGlobal)
    const familles = new Set(radar.alertes.map(a => a.famille))
    expect(familles.has('risque')).toBe(true)
    expect(familles.has('conformite')).toBe(true)
    expect(familles.has('predictif')).toBe(true)
    expect(familles.has('donnees')).toBe(true)
    for (const a of radar.alertes) {
      expect(a.score).toBeGreaterThanOrEqual(0)
      expect(a.score).toBeLessThanOrEqual(100)
      expect(a.validationHumaineRequise).toBe(true)
      expect(a.sourceModele.length).toBeGreaterThan(0)
      expect(a.preuve.length).toBeGreaterThan(0)
    }
    // Tri par priorité décroissante
    for (let i = 1; i < radar.alertes.length; i++) {
      expect(radar.alertes[i - 1].score).toBeGreaterThanOrEqual(radar.alertes[i].score)
    }
  })

  test('profil sain : pas d’alerte critique et vigilance basse', () => {
    const radar = evaluerRadarSecurite({
      profil: makeProfil(),
      ecarts: [],
      surveillances: [],
      evenements: [],
      dateReference: '2026-12-20T00:00:00.000Z',
    })
    expect(radar.alertes.some(a => a.niveau === 'critique')).toBe(false)
    expect(radar.indiceVigilance).toBeLessThan(50)
    expect(radar.healthIndex.score).toBe(85)
    expect(radar.diagnosticModeles.votes.length).toBeGreaterThan(0)
  })

  test('répartition cohérente avec la liste d’alertes', () => {
    const radar = evaluerRadarSecurite({
      profil: makeProfil({ score_global: 35, prediction_3m: 30 }),
      ecarts: [makeEcart({ niveau_risque: 'critique' })],
      surveillances: [],
      evenements: [],
    })
    const total = Object.values(radar.repartition).reduce((s, n) => s + n, 0)
    expect(total).toBe(radar.alertes.length)
  })
})

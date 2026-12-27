// lib/__tests__/documentsStudio.test.ts
// Phase 1 — correctifs du moteur documentaire : hygiène texte, libellés FR,
// préflight de cohérence, noms de fichiers et champs du modèle Word.

import fs from 'fs';
import path from 'path';
import { TextEncoder, TextDecoder } from 'util';
Object.assign(globalThis, { TextEncoder, TextDecoder });
import PizZip from 'pizzip';
import JSZip from 'jszip';
import { textePdf } from '../pdfText';
import { libelleStatutEcart, LIBELLES_STATUT_ECART } from '../ecarts/statutEcart';
import { libelleNiveauRisqueEcart } from '../ecarts/niveauEcart';
import { nomAerodromeAvecCode, nomSiteSansDoublePrefixe } from '../nomAerodrome';
import { preflightRapportSurveillance } from '../documents/qualite/preflight';
import { sanitiserNomFichier } from '../documents/socle/nomFichier';

describe('textePdf — ligatures et pictos', () => {
  it('translittère œ/Œ sans les supprimer', () => {
    expect(textePdf("mise en œuvre d'un œuvre")).toBe("mise en oeuvre d'un oeuvre");
    expect(textePdf('Œuvre')).toBe('OEuvre');
  });
  it('supprime les pictos et garde le texte utile', () => {
    expect(textePdf('⚠ Attention : vérifier')).toBe(' Attention : vérifier');
  });
});

describe('libellés français des statuts et niveaux', () => {
  it('traduit les clés techniques sans les altérer en base', () => {
    expect(libelleStatutEcart('pac_accepte')).toBe('PAC accepté');
    expect(libelleStatutEcart('preuves_soumises')).toBe('Preuves soumises');
    expect(libelleStatutEcart('pac_refuse')).toBe('PAC refusé');
    expect(LIBELLES_STATUT_ECART.pac_accepte).toBe('PAC accepté');
  });
  it('traduit un niveau de risque isolé', () => {
    expect(libelleNiveauRisqueEcart('critique')).toBe('Critique');
    expect(libelleNiveauRisqueEcart('eleve')).toBe('Élevé');
    expect(libelleNiveauRisqueEcart('inconnu')).toBe('inconnu');
  });
});

describe('noms d’aérodrome sans double préfixe', () => {
  it('évite « Aéroport de Aéroport de Tambacounda »', () => {
    expect(nomSiteSansDoublePrefixe('Aéroport de Tambacounda')).toBe('Aéroport de Tambacounda');
    expect(nomSiteSansDoublePrefixe('Tambacounda')).toBe('Aéroport de Tambacounda');
    expect(nomAerodromeAvecCode('Aéroport de Tambacounda', 'GOTT')).toBe('Aéroport de Tambacounda (GOTT)');
    expect(nomSiteSansDoublePrefixe('Aéroport de Aéroport de Tambacounda')).toBe('Aéroport de Tambacounda');
  });
});

describe('préflight rapport de surveillance', () => {
  it('signale la divergence 56/100 (baisse) vs 60/100 (hausse) sans modifier la source', () => {
    const sections = {
      resume: '<p>Le score global est de 56/100, en baisse.</p>',
      introduction: '<p>Contexte</p>',
      methodologie: '<p>Méthode</p>',
      preoccupations: '<p>Aucune</p>',
      recommandations: '<p>Recommandations</p>',
      conclusion: '<p>Conclusion</p>',
    };
    const avant = JSON.stringify(sections);
    const res = preflightRapportSurveillance({
      sections,
      profil: { score_global: 60, tendance: 'hausse' },
      reference: 'GOTT_2026_02_SURV',
    });
    expect(res.ok).toBe(false);
    const codes = res.alertes.map(a => a.code);
    expect(codes).toContain('COHERENCE_SCORE_RESUME');
    expect(codes).toContain('COHERENCE_TENDANCE_RESUME');
    const score = res.alertes.find(a => a.code === 'COHERENCE_SCORE_RESUME')!;
    expect(score.message).toContain('56/100');
    expect(score.message).toContain('60/100');
    expect(JSON.stringify(sections)).toBe(avant);
  });

  it('signale une clé technique de statut exposée', () => {
    const res = preflightRapportSurveillance({
      sections: { resume: '<p>Statut : pac_accepte</p>' },
      reference: 'REF',
    });
    expect(res.alertes.some(a => a.code === 'STATUT_BRUT')).toBe(true);
  });
});

describe('sanitiserNomFichier', () => {
  it('retire accents et caractères réservés', () => {
    expect(sanitiserNomFichier('Aéroport de Tambacounda / Sud')).toBe('Aeroport_de_Tambacounda_Sud');
    expect(sanitiserNomFichier('')).toBe('document');
  });
});

describe('modèle Word de rapport', () => {
  it('contient les champs PAGE/NUMPAGES et un sommaire automatique', () => {
    const fichier = path.join(process.cwd(), 'public', 'templates', 'rapport-template.docx');
    const zip = new PizZip(fs.readFileSync(fichier));
    const xml = Object.keys(zip.files)
      .filter(n => n.endsWith('.xml'))
      .map(n => zip.files[n].asText())
      .join('\n');
    expect(xml).toContain('PAGE');
    expect(xml).toContain('NUMPAGES');
    expect(xml).toContain('TOC');
  });
});

describe('rapport de surveillance PDF — rendu réel', () => {
  it('numérote toutes les pages de contenu et libelle les statuts/niveaux', async () => {
    const { batirRapportSurveillancePdf } = await import('../services/rapportSurveillancePdf');
    const items = Array.from({ length: 90 }, (_, i) => ({
      domaine: i % 2 ? 'PHY' : 'SLI',
      resultat: i % 4 === 0 ? 'SA' : i % 4 === 1 ? 'NS' : i % 4 === 2 ? 'NA' : 'NV',
    }));
    const ecarts = Array.from({ length: 24 }, (_, i) => ({
      reference: `2026-GOTT-PERIO-SDT-${17 + i}`,
      libelle: i === 0 ? `Mise en œuvre de l'écart numéro ${i + 1} sur la piste` : `Écart constaté numéro ${i + 1} sur la piste`,
      domaine: 'PHY',
      niveau_risque: 'critique',
      statut: 'preuves_soumises',
    }));
    const blob = await batirRapportSurveillancePdf({
      surveillance: { id: 's1', date_debut: '2026-02-02', date_fin: '2026-02-04', equipe_ids: [] },
      aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
      profil: { score_global: 56, tendance: 'baisse', niveau: 'eleve', c1: 60, c2: 50, c3: 55, c4: 70, c5: 45 },
      items,
      ecarts,
      utilisateurs: [],
      sections: {
        resume: '<p>Résumé exécutif.</p>',
        methodologie: '<p>Méthode</p>',
        resultsIntro: '<p>INTRO_RESULTATS_REPERE</p>',
        resultsAnalysis: '<p>ANALYSE_RESULTATS_REPERE</p>',
      },
      pageGardeFields: { titreLigne2: 'Aéroport de Aéroport de Tambacounda (GOTT)' },
      reference: 'GOTT_2026_02_SURV',
      dgNom: 'Directeur général ANACIM',
    });
    expect(blob.size).toBeGreaterThan(5000);
    const pdf = await new Promise<string>((resolve, reject) => {
      const lecteur = new FileReader();
      lecteur.onload = () => resolve(String(lecteur.result || ''));
      lecteur.onerror = () => reject(lecteur.error);
      lecteur.readAsBinaryString(blob);
    });
    const pieds = pdf.match(/Page \d+ \/ \d+/g) || [];
    expect(pieds.length).toBeGreaterThan(1);
    const premierPied = pieds[0] || '';
    const total = Number(premierPied.split('/')[1] || 0);
    // La page de garde possède son propre pied institutionnel : la
    // numérotation commence sur la première page de contenu.
    expect(premierPied).toBe(`Page 2 / ${total}`);
    expect(total).toBeGreaterThan(1);
    expect(pieds.length).toBe(total - 1);
    expect(pdf).not.toMatch(/Aéroport de Aéroport de/);
    expect(pdf).not.toContain('preuves_soumises');
    expect(pdf).toContain('Mise en oeuvre');
    expect(pdf).toContain('INTRO_RESULTATS_REPERE');
    expect(pdf).toContain('ANALYSE_RESULTATS_REPERE');
  });

  it('respecte les titres, sections libres et la page de garde édités dans le document', async () => {
    const { construireRapportSurveillance } = await import('../services/rapportSurveillancePdf');
    const rapport = construireRapportSurveillance({
      surveillance: { id: 's1', date_debut: '2026-02-02', date_fin: '2026-02-04', equipe_ids: [] },
      aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
      profil: { score_global: 56, tendance: 'baisse', niveau: 'eleve' },
      items: [],
      ecarts: [],
      utilisateurs: [],
      sections: {
        resume: '<p>Synthèse libre.</p>',
        introduction: '<p>Contexte personnalisé.</p>',
        _titresSections: {
          resume: '1. Synthèse du contrôle',
          introduction: '2. Contexte du site',
          conclusion: '10. Clôture et suites',
        },
        _sectionsPersonnalisees: [
          { id: 'perso1', titre: '11. Plan de sécurité', contenu: '<p>Contenu libre ajouté.</p>' },
        ],
      },
      pageGardeFields: {
        titreLigne1: 'Rapport de contrôle personnalisé',
        ministere: 'MINISTÈRE TEST',
        direction: 'DIRECTION TEST',
        mandataire: 'Jean TEST',
        fonctionMandataire: 'Directeur des essais',
        dateInspection: 'du 01/02/2026 au 04/02/2026',
      },
      reference: 'GOTT_2026_02_SURV',
    });

    expect(rapport.meta.titreResume).toBe('Synthèse du contrôle');
    expect(rapport.sections[0].titre).toBe('Contexte du site');
    expect(rapport.sections.map(s => s.titre)).toContain('Plan de sécurité');
    expect(rapport.sections.map(s => s.titre)).toContain('Clôture et suites');
    expect(rapport.sections[rapport.sections.length - 1].titre).toBe('Plan de sécurité');
    expect(rapport.meta.titre).toBe('Rapport de contrôle personnalisé');
    expect(rapport.meta.date).toBe('du 01/02/2026 au 04/02/2026');
    expect(rapport.meta.ministere).toBe('MINISTÈRE TEST');
    expect(rapport.meta.direction).toBe('DIRECTION TEST');
    expect(rapport.meta.mandataire).toBe('Jean TEST');
    expect(rapport.meta.fonctionMandataire).toBe('Directeur des essais');
    // Le contenu libre est bien converti en blocs exportables.
    const perso = rapport.sections[rapport.sections.length - 1];
    expect(JSON.stringify(perso.blocs)).toContain('Contenu libre ajouté');

    // Rapport de suivi des écarts : structure allégée et annexe retirée respectée.
    const suivi = construireRapportSurveillance({
      surveillance: { id: 's2', type: 'suivi_ecarts', date_debut: '2026-03-02', date_fin: '2026-03-03', equipe_ids: [] },
      aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
      profil: { score_global: 56, tendance: 'baisse', niveau: 'eleve' },
      items: [],
      ecarts: [{ reference: 'ECA-1', libelle: 'Écart suivi', domaine: 'PHY', niveau_risque: 'eleve', statut: 'pac_accepte' }],
      utilisateurs: [],
      sections: {
        resume: '<p>Suivi en cours.</p>',
        methodologie: '<p>Démarche de suivi détaillée.</p>',
        deroulement: { preparation: '<p>DÉROULEMENT_CACHE</p>' },
        _annexesMasquees: ['A2'],
      },
      reference: 'GOTT_2026_03_SURV',
    });
    expect(suivi.sections.map(s => s.titre)).toContain('RÉSULTATS DU SUIVI DES ÉCARTS');
    expect(suivi.sections.map(s => s.titre)).toContain('MÉTHODOLOGIE ET DÉMARCHE DU SUIVI DES ÉCARTS');
    expect(JSON.stringify(suivi.sections)).toContain('Démarche de suivi détaillée');
    expect(JSON.stringify(suivi.sections)).not.toContain('DÉROULEMENT_CACHE');
    expect(suivi.annexes.some(a => /Écarts constatés/i.test(a.titre))).toBe(false);
    // Aide à la décision toujours présente dans le résumé.
    expect(JSON.stringify(suivi.resume)).toContain('Aide à la décision');

    const fetchOriginal = global.fetch;
    global.fetch = jest.fn(async (url: string) => {
      const nom = String(url).includes('icon-192') ? 'icon-192.png' : 'logo-anacim.png';
      const buf = fs.readFileSync(path.join(process.cwd(), 'public', nom));
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      };
    }) as unknown as typeof fetch;
    try {
      const { batirRapportSurveillanceWord } = await import('../services/rapportSurveillancePdf');
      const blob = await batirRapportSurveillanceWord({
        surveillance: { id: 's1', date_debut: '2026-02-02', date_fin: '2026-02-04', equipe_ids: [] },
        aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
        profil: { score_global: 56, tendance: 'baisse', niveau: 'eleve' },
        items: [],
        ecarts: [],
        utilisateurs: [],
        sections: {
          resume: '<p>Synthèse libre.</p>',
          introduction: '<p>Contexte personnalisé.</p>',
          _titresSections: { introduction: '2. Contexte du site' },
          _sectionsPersonnalisees: [
            { id: 'perso1', titre: '11. Plan de sécurité', contenu: '<p>Contenu libre ajouté.</p>' },
          ],
        },
        pageGardeFields: {
          ministere: 'MINISTÈRE TEST',
          direction: 'DIRECTION TEST',
          mandataire: 'Jean TEST',
          fonctionMandataire: 'Directeur des essais',
        },
        reference: 'GOTT_2026_02_SURV',
      });
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        const lecteur = new FileReader();
        lecteur.onload = () => resolve(lecteur.result as ArrayBuffer);
        lecteur.onerror = () => reject(lecteur.error);
        lecteur.readAsArrayBuffer(blob);
      });
      const zip = await JSZip.loadAsync(buffer);
      const xml = await zip.file('word/document.xml')!.async('string');
      expect(xml).toContain('MINISTÈRE TEST');
      expect(xml).toContain('DIRECTION TEST');
      expect(xml).toContain('Jean TEST');
      expect(xml).toContain('Directeur des essais');
      expect(xml).toContain('1. Contexte du site');
      expect(xml).not.toContain('1. 2. Contexte du site');
      expect(xml).toContain('7. Plan de sécurité');
      expect(xml).toContain('Contenu libre ajouté');
    } finally {
      global.fetch = fetchOriginal;
    }
  });
});

describe('rapport Word via le moteur partagé', () => {
  it('génère un DOCX valide avec les sections rédigées', async () => {
    const { batirRapportSurveillanceWord } = await import('../services/rapportSurveillancePdf');
    const fetchOriginal = global.fetch;
    global.fetch = jest.fn(async (url: string) => {
      const nom = String(url).includes('icon-192') ? 'icon-192.png' : 'logo-anacim.png'
      const buf = fs.readFileSync(path.join(process.cwd(), 'public', nom))
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      }
    }) as unknown as typeof fetch;
    try {
      const blob = await batirRapportSurveillanceWord({
        surveillance: { id: 's1', date_debut: '2026-02-02', date_fin: '2026-02-04', equipe_ids: [] },
        aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
        profil: { score_global: 56, tendance: 'baisse', niveau: 'eleve', c1: 60, c2: 50, c3: 55, c4: 70, c5: 45 },
        items: [],
        ecarts: [],
        utilisateurs: [],
        sections: { resume: '<p>Résumé <strong>exécutif</strong>.</p>' },
        reference: 'GOTT_2026_02_SURV',
      });
      expect(blob.size).toBeGreaterThan(1000);
    } finally {
      global.fetch = fetchOriginal;
    }
  });
});

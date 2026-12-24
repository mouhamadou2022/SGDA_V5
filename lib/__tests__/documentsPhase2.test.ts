// lib/__tests__/documentsPhase2.test.ts
// Phase 2 — socle documentaire normalisé (métadonnées, sections canoniques,
// persistance rétrocompatible) et préflight complet.

import {
  construireMetadonneesRapportSurveillance,
  construireReferenceRapport,
  DEFAUT_SECTIONS_RAPPORT,
  lireRapportSectionsPersistees,
  normaliserRapportSurveillance,
  normaliserSectionsRapport,
  serialiserRapportSections,
  SECTIONS_RAPPORT_SURVEILLANCE,
} from '../documents/socle/documentNormalise';
import { grouperAlertesPreflight, preflightRapportSurveillance } from '../documents/qualite/preflight';

describe('socle documentaire — référentiel et normalisation', () => {
  it('expose des sections canoniques ordonnées et marque les sections obligatoires', () => {
    const ids = SECTIONS_RAPPORT_SURVEILLANCE.map(s => s.id);
    expect(ids[0]).toBe('resume');
    expect(ids).toContain('resultsAnalysis');
    expect(ids).toContain('annexes');
    const obligatoires = SECTIONS_RAPPORT_SURVEILLANCE.filter(s => s.obligatoire).map(s => s.id);
    expect(obligatoires).toEqual([
      'resume', 'introduction', 'methodologie', 'preoccupations', 'recommandations', 'conclusion',
    ]);
  });

  it('construit une référence stable depuis la date de surveillance', () => {
    expect(construireReferenceRapport('GOTT', '2026-02-02T10:00:00.000Z')).toBe('GOTT_2026_02_SURV');
    expect(construireReferenceRapport('', null)).toMatch(/^XXX_\d{4}_\d{2}_SURV$/);
  });

  it('normalise les métadonnées sans double préfixe et avec repli sur les défauts', () => {
    const meta = construireMetadonneesRapportSurveillance({
      surveillance: { date_debut: '2026-02-02', date_fin: '2026-02-04' },
      aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
      pageGardeFields: { titreLigne2: 'Aéroport de Aéroport de Tambacounda (GOTT)' },
      dgNom: 'Mme Direction',
    });
    expect(meta.titre).toBe('Rapport de surveillance');
    expect(meta.sousTitre).toBe('Aéroport de Tambacounda (GOTT)');
    expect(meta.reference).toBe('GOTT_2026_02_SURV');
    expect(meta.dateInspection).toContain('02/02/2026');
    expect(meta.auteur).toBe('Mme Direction');
    expect(meta.referentiel).toContain('RAS 14');
  });

  it('produit un document normalisé avec sections rédigées (texte dérivé du HTML)', () => {
    const doc = normaliserRapportSurveillance({
      sections: {
        resume: '<p>Le score est de <strong>56/100</strong>.</p>',
        deroulement: { preparation: '<p>Préparation effectuée.</p>' },
        resultsAnalysis: '<p>Analyse.</p>',
      },
      reference: 'GOTT_2026_02_SURV',
    });
    expect(doc.type).toBe('rapport_surveillance');
    const resume = doc.sections.find(s => s.id === 'resume')!;
    expect(resume.texte).toContain('56/100');
    expect(resume.obligatoire).toBe(true);
    const prep = doc.sections.find(s => s.id === 'deroulement.preparation')!;
    expect(prep.texte).toBe('Préparation effectuée.');
    expect(doc.sections.find(s => s.id === 'non_conformites')!.generee).toBe(true);
  });

  it('sérialise et relit sections + page de garde (format rétrocompatible)', () => {
    const sections = { ...DEFAUT_SECTIONS_RAPPORT, resume: '<p>Résumé</p>' };
    const pg = { titreLigne1: 'Rapport test', reference: 'GOTT_2026_02_SURV' };
    const json = serialiserRapportSections(sections, pg);
    const relu = lireRapportSectionsPersistees(json);
    expect(relu.sections.resume).toBe('<p>Résumé</p>');
    expect(relu.pageGardeFields).toEqual(pg);
    expect(relu.sections).not.toHaveProperty('_pageGardeFields');

    // Ancien format : uniquement les sections.
    const legacy = JSON.stringify({ resume: '<p>Ancien</p>', deroulement: { preparation: '<p>P</p>' } });
    const reluLegacy = lireRapportSectionsPersistees(legacy);
    expect(reluLegacy.sections.resume).toBe('<p>Ancien</p>');
    expect(reluLegacy.sections.deroulement.preparation).toBe('<p>P</p>');
    expect(reluLegacy.sections.deroulement.verificationSite).toBe('');
    expect(reluLegacy.pageGardeFields).toEqual({});

    expect(lireRapportSectionsPersistees('{invalide').sections).toEqual(DEFAUT_SECTIONS_RAPPORT);
  });

  it('conserve les titres personnalisés et les sections libres de l’éditeur', () => {
    const json = serialiserRapportSections(
      {
        ...DEFAUT_SECTIONS_RAPPORT,
        resume: '<p>Synthèse</p>',
        _titresSections: { resume: '1. Synthèse du contrôle', conclusion: '10. Clôture' },
        _sectionsPersonnalisees: [
          { id: 'perso1', titre: 'Plan de sécurité', contenu: '<p>Mesures complémentaires.</p>' },
        ],
        _annexesMasquees: ['A2'],
      },
      { titreLigne1: 'Rapport personnalisé', mandataire: 'Jean TEST' },
    );
    const relu = lireRapportSectionsPersistees(json);
    expect((relu.sections as any)._titresSections).toEqual({
      resume: '1. Synthèse du contrôle',
      conclusion: '10. Clôture',
    });
    expect((relu.sections as any)._sectionsPersonnalisees).toEqual([
      { id: 'perso1', titre: 'Plan de sécurité', contenu: '<p>Mesures complémentaires.</p>' },
    ]);
    expect((relu.sections as any)._annexesMasquees).toEqual(['A2']);
    expect(relu.pageGardeFields).toEqual({ titreLigne1: 'Rapport personnalisé', mandataire: 'Jean TEST' });
    expect(relu.sections.resume).toBe('<p>Synthèse</p>');
  });

  it('tolère les sections partielles sans perdre les clés connues', () => {
    const norm = normaliserSectionsRapport({ deroulement: { reunionCloture: '<p>Clôture</p>' } });
    expect(norm.deroulement.reunionCloture).toBe('<p>Clôture</p>');
    expect(norm.deroulement.preparation).toBe('');
    expect(norm.resume).toBe('');
  });
});

describe('préflight complet — métadonnées et champs obligatoires', () => {
  it('signale référence absente ou invalide', () => {
    const absent = preflightRapportSurveillance({ sections: {}, reference: '   ' });
    expect(absent.alertes.some(a => a.code === 'REFERENCE_MANQUANTE')).toBe(true);

    const uuid = preflightRapportSurveillance({
      sections: {},
      reference: '87470ba1-11a5-42d0-9883-1f029672c4cd',
    });
    expect(uuid.alertes.some(a => a.code === 'REFERENCE_INVALIDE')).toBe(true);
  });

  it('signale page de garde vide, titres trop longs, aérodrome incomplet', () => {
    const res = preflightRapportSurveillance({
      sections: { resume: '<p>Résumé</p>' },
      reference: 'GOTT_2026_02_SURV',
      pageGardeFields: {
        titreLigne1: 'x'.repeat(130),
        titreLigne2: '',
      },
      aerodrome: { nom: '', code_oaci: '' },
    });
    const codes = res.alertes.map(a => a.code);
    expect(codes).toContain('TITRE_COUVERTURE_LONG');
    expect(codes).toContain('CHAMP_OBLIGATOIRE_MANQUANT');
    expect(codes).toContain('AERODROME_INCOMPLET');
  });

  it('signale dates manquantes/inversées et équipe absente', () => {
    const res = preflightRapportSurveillance({
      sections: {},
      reference: 'REF_OK',
      surveillance: { date_debut: '2026-02-05', date_fin: '2026-02-01', equipe_ids: [] },
    });
    const codes = res.alertes.map(a => a.code);
    expect(codes).toContain('DATES_INCOHERENTES');
    expect(codes).toContain('EQUIPE_MANQUANTE');

    const sansDates = preflightRapportSurveillance({
      sections: {},
      reference: 'REF_OK',
      surveillance: { date_debut: null, date_fin: null },
    });
    expect(sansDates.alertes.filter(a => a.code === 'DATE_MANQUANTE')).toHaveLength(2);
  });
});

describe('préflight complet — cohérence indicateurs / récit', () => {
  const baseSections = {
    resume: '<p>Le score global est de 60/100, stable. Niveau de risque : moyen. Taux de conformité : 50%.</p>',
    introduction: '<p>Contexte</p>',
    methodologie: '<p>Méthode</p>',
    preoccupations: '<p>Aucune</p>',
    recommandations: '<p>Recommandations</p>',
    conclusion: '<p>Conclusion</p>',
  };

  it('détecte un taux de conformité divergent de la checklist', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ resultat: i < 8 ? 'SA' : 'NS' }));
    const res = preflightRapportSurveillance({
      sections: baseSections,
      reference: 'GOTT_2026_02_SURV',
      profil: { score_global: 60, tendance: 'stable', niveau: 'moyen' },
      items,
    });
    const alerte = res.alertes.find(a => a.code === 'COHERENCE_TAUX_CONFORMITE');
    expect(alerte).toBeDefined();
    expect(alerte!.message).toContain('50%');
    expect(alerte!.message).toContain('80%');
  });

  it('détecte un niveau de risque divergent et un score divergent dans l’analyse', () => {
    const sections = {
      ...baseSections,
      resume: '<p>Le score global est de 60/100, stable. Niveau de risque : critique.</p>',
      resultsAnalysis: '<p>Le score global est de 42/100, en baisse.</p>',
    };
    const res = preflightRapportSurveillance({
      sections,
      reference: 'GOTT_2026_02_SURV',
      profil: { score_global: 60, tendance: 'hausse', niveau: 'moyen' },
    });
    const codes = res.alertes.map(a => a.code);
    expect(codes).toContain('COHERENCE_NIVEAU_RESUME');
    expect(codes).toContain('COHERENCE_SCORE_SECTION');
    expect(codes).toContain('COHERENCE_TENDANCE_SECTION');
  });

  it('signale checklists vides / taux indéterminé et profil partiel', () => {
    const vide = preflightRapportSurveillance({
      sections: baseSections,
      reference: 'REF_OK',
      items: [],
      profil: { score_global: 55, c1: 40 },
    });
    expect(vide.alertes.some(a => a.code === 'CHECKLIST_VIDE')).toBe(true);
    expect(vide.alertes.some(a => a.code === 'PROFIL_INCOMPLET')).toBe(true);

    const indetermine = preflightRapportSurveillance({
      sections: { ...baseSections, resume: '<p>Résumé</p>' },
      reference: 'REF_OK',
      items: [{ resultat: 'NV' }, { resultat: undefined }],
    });
    expect(indetermine.alertes.some(a => a.code === 'TAUX_CONFORMITE_INDETERMINE')).toBe(true);
  });
});

describe('préflight complet — références d’écarts', () => {
  it('signale écarts incomplets, références longues et référence citée absente', () => {
    const res = preflightRapportSurveillance({
      sections: {
        resume: '<p>Voir l’écart 2026-GOTT-PERIO-SDT-99 et l’écart 2026-GOTT-PERIO-SDT-17.</p>',
      },
      reference: 'GOTT_2026_02_SURV',
      ecarts: [
        { reference: '', libelle: '', domaine: 'PHY', niveau_risque: 'critique' },
        {
          reference: '2026-GOTT-PERIO-SDT-REFERENCE-TRES-LONGUE-0001',
          libelle: 'Écart long',
          domaine: 'PHY',
          niveau_risque: '',
        },
        { reference: '2026-GOTT-PERIO-SDT-17', libelle: 'Écart normal', domaine: 'PHY', niveau_risque: 'eleve' },
      ],
    });
    const codes = res.alertes.map(a => a.code);
    expect(codes).toContain('ECART_SANS_REFERENCE');
    expect(codes).toContain('ECART_INCOMPLET');
    expect(codes).toContain('ECART_SANS_NIVEAU');
    expect(codes).toContain('ECART_REFERENCE_LONGUE');
    expect(codes).toContain('REFERENCE_ECART_ABSENTE');
    const citee = res.alertes.find(a => a.code === 'REFERENCE_ECART_ABSENTE')!;
    expect(citee.valeurBrute).toBe('2026-GOTT-PERIO-SDT-99');
  });
});

describe('préflight complet — mise en page et synthèse', () => {
  it('détecte tableaux tronqués/trop larges/sans en-tête, débordements et pictogrammes', () => {
    const tableauLarge = `<table><thead><tr>${Array.from({ length: 9 }, (_, i) => `<th>Col ${i}</th>`).join('')}</tr></thead><tbody><tr>${Array.from({ length: 9 }, () => '<td>v</td>').join('')}</tr></tbody></table>`;
    const tableauSansEntete = `<table>${Array.from({ length: 5 }, (_, i) => `<tr><td>Ligne ${i}</td><td>${i === 0 ? 'https://exemple.invalid/une-chaine-tres-longue-sans-espace-000000' : 'ok'}</td></tr>`).join('')}</table>`;
    const sections = {
      resume: `<p>⚠ alerte</p>${tableauLarge}${tableauSansEntete}<table><tr><td>Pas fermé</td></tr>`,
      introduction: '<p>Contexte</p>',
      methodologie: '<p>Méthode</p>',
      preoccupations: '<p>Aucune</p>',
      recommandations: '<p>Reco</p>',
      conclusion: '<p>Conclusion</p>',
    };
    const res = preflightRapportSurveillance({ sections, reference: 'REF_OK' });
    const codes = new Set(res.alertes.map(a => a.code));
    expect(codes.has('PICTOGRAMME_NON_SUPPORTE')).toBe(true);
    expect(codes.has('TABLEAU_TRONQUE')).toBe(true);
    expect(codes.has('TABLEAU_TROP_LARGE')).toBe(true);
    expect(codes.has('TABLEAU_SANS_ENTETE')).toBe(true);
    expect(codes.has('RISQUE_DEBORDEMENT')).toBe(true);

    expect(res.synthese.total).toBe(res.alertes.length);
    expect(res.statistiques.tableaux).toBeGreaterThanOrEqual(2);
    expect(res.statistiques.pagesEstimees).toBeGreaterThanOrEqual(3);
    const groupes = grouperAlertesPreflight(res.alertes);
    expect(groupes.some(g => g.categorie === 'mise_en_page')).toBe(true);
  });
});

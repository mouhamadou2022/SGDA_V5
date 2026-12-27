// lib/__tests__/documentsPhase3.test.ts
// Phase 3 — AERORISQ Document Studio : indicateurs normalisés, thème,
// graphiques vectoriels PDF et fidélité de la pagination.

import { TextEncoder, TextDecoder } from 'util';
Object.assign(globalThis, { TextEncoder, TextDecoder });

import {
  construireIndicateursRapportSurveillance,
} from '../documents/studio/indicateurs';
import { couleurScoreDocument, PALETTE_DOCUMENT } from '../documents/studio/theme';
import { construireHistoriqueSurveillanceAerodrome } from '../documents/rapports/historiqueSurveillance';

describe('Document Studio — indicateurs normalisés', () => {
  it('calcule les critères C1–C5, la maturité SGS et les libellés', () => {
    const ind = construireIndicateursRapportSurveillance({
      profil: {
        score_global: 56,
        tendance: 'baisse',
        niveau: 'eleve',
        c1: 64,
        c2: 45,
        c3: 72,
        c4: 30,
        c5: null,
      },
    });
    expect(ind.scoreGlobal).toBe(56);
    expect(ind.libelleTendance).toBe('en baisse');
    expect(ind.criteres).toHaveLength(5);
    expect(ind.criteres[0]).toMatchObject({
      code: 'C1',
      label: 'Maturité SGS',
      valeur: 64,
      maturiteSgs: 'N4 Opérationnel',
    });
    expect(ind.criteres[0].libelle).toBe('64/100 (N4 Opérationnel)');
    expect(ind.criteres[4].libelle).toBe('N/A');
  });

  it('calcule les statistiques checklist par domaine', () => {
    const items = [
      { domaine: 'PHY', resultat: 'SA' },
      { domaine: 'PHY', resultat: 'NS' },
      { domaine: 'PHY', resultat: 'NV' },
      { domaine: 'SLI', resultat: 'SA' },
      { domaine: 'SLI', resultat: 'NA' },
      { domaine: 'SLI' },
    ];
    const ind = construireIndicateursRapportSurveillance({ items });
    expect(ind.checklist).toEqual({ total: 6, sa: 2, ns: 1, nv: 2, na: 1, taux: 67 });
    const phy = ind.domainesChecklist.find(d => d.domaine === 'PHY')!;
    expect(phy).toMatchObject({ total: 3, sa: 1, ns: 1, nv: 1, na: 0, taux: 50 });
    const sli = ind.domainesChecklist.find(d => d.domaine === 'SLI')!;
    expect(sli).toMatchObject({ total: 3, sa: 1, ns: 0, nv: 1, na: 1 });
  });

  it('agrège les écarts avec libellés français et pourcentages', () => {
    const ecarts = [
      { domaine: 'PHY', niveau_risque: 'critique', statut: 'preuves_soumises' },
      { domaine: 'PHY', niveau_risque: 'eleve', statut: 'pac_accepte' },
      { domaine: 'SLI', niveau_risque: 'critique', statut: 'cloture' },
      { domaine: 'SGS', niveau_risque: 'moyen', statut: 'preuves_soumises', niveau_maturite: 'present' },
    ];
    const ind = construireIndicateursRapportSurveillance({ ecarts });
    expect(ind.ecarts.total).toBe(4);
    expect(ind.ecarts.critiques).toBe(2);
    const statuts = Object.fromEntries(ind.ecarts.parStatut.map(r => [r.label, r.count]));
    expect(statuts['Preuves soumises']).toBe(2);
    expect(statuts['PAC accepté']).toBe(1);
    expect(ind.ecarts.parStatut.find(r => r.label === 'Preuves soumises')!.pourcentage).toBe(50);
    expect(ind.ecarts.parDomaine.find(r => r.label === 'PHY')!.count).toBe(2);
  });
});

describe('Document Studio — thème documentaire', () => {
  it('fournit une palette ANACIM et des couleurs de score sémantiques', () => {
    expect(PALETTE_DOCUMENT.primaire.hex).toBe('#965f10');
    expect(couleurScoreDocument(80)).toEqual(PALETTE_DOCUMENT.vert.rgb);
    expect(couleurScoreDocument(50)).toEqual(PALETTE_DOCUMENT.ambre.rgb);
    expect(couleurScoreDocument(20)).toEqual(PALETTE_DOCUMENT.rouge.rgb);
    expect(couleurScoreDocument(null)).toEqual(PALETTE_DOCUMENT.bleu.rgb);
  });
});

describe('Document Studio — rendu PDF avec graphiques', () => {
  it('génère le rapport avec jauge, barres et barre segmentée sans casser la pagination', async () => {
    const { batirRapportSurveillancePdf } = await import('../services/rapportSurveillancePdf');
    const items = Array.from({ length: 40 }, (_, i) => ({
      domaine: i % 2 ? 'PHY' : 'SLI',
      resultat: i % 4 === 0 ? 'SA' : i % 4 === 1 ? 'NS' : i % 4 === 2 ? 'NA' : 'NV',
    }));
    const ecarts = [
      { reference: '2026-GOTT-PERIO-SDT-17', libelle: 'Fissure piste', domaine: 'PHY', niveau_risque: 'critique', statut: 'preuves_soumises' },
      { reference: '2026-GOTT-PERIO-SDT-18', libelle: 'Marquage', domaine: 'SLI', niveau_risque: 'eleve', statut: 'pac_accepte' },
    ];
    const blob = await batirRapportSurveillancePdf({
      surveillance: { id: 's1', date_debut: '2026-02-02', date_fin: '2026-02-04', equipe_ids: [] },
      aerodrome: { nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
      profil: { score_global: 56, tendance: 'baisse', niveau: 'eleve', c1: 64, c2: 45, c3: 72, c4: 30, c5: 55 },
      items,
      ecarts,
      utilisateurs: [],
      sections: { resume: '<p>Résumé exécutif.</p>', resultsIntro: '<p>Intro.</p>' },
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
    const total = Number((pieds[0] || '').split('/')[1] || 0);
    // Page de garde sans numérotation : une occurrence par page de contenu.
    expect(pieds.length).toBe(total - 1);
    expect(pdf).toContain('Profil de risque');
    expect(pdf).toMatch(/R.partition des points de checklist/);
    expect(pdf).toMatch(/carts par niveau/);
  });

  it('génère les graphiques avancés (courbes multi-séries, barres empilées) et l’analyse approfondie', async () => {
    const { batirRapportSurveillancePdf } = await import('../services/rapportSurveillancePdf');
    const items = [
      { domaine: 'PHY', resultat: 'SA' }, { domaine: 'PHY', resultat: 'NS' },
      { domaine: 'SLI', resultat: 'SA' }, { domaine: 'SLI', resultat: 'NV' },
    ];
    const profil = {
      score_global: 62, niveau: 'moyen', tendance: 'hausse', c1: 55, c2: 60, c3: 70, c4: 50, c5: 65,
      computed_at: '2026-07-02T10:00:00.000Z',
      historical_scores: [{ date: '2026-03-02T10:00:00.000Z', score: 50 }],
    };
    const historique = construireHistoriqueSurveillanceAerodrome({
      aerodromeId: 'aero1',
      surveillanceCouranteId: 's2',
      surveillanceCourante: { id: 's2', aerodrome_id: 'aero1', type: 'periodique', date_debut: '2026-07-01', date_fin: '2026-07-02', sgs_evaluation_prepa: { scoreGlobal: 55 } },
      surveillances: [
        { id: 's1', aerodrome_id: 'aero1', type: 'periodique', date_debut: '2026-03-01', date_fin: '2026-03-02', sgs_evaluation_prepa: { scoreGlobal: 40 } },
        { id: 's2', aerodrome_id: 'aero1', type: 'periodique', date_debut: '2026-07-01', date_fin: '2026-07-02', sgs_evaluation_prepa: { scoreGlobal: 55 } },
      ],
      itemsCourants: items,
      checklistItemsParSurveillance: {
        s1: [{ domaine: 'PHY', resultat: 'SA' }, { domaine: 'SLI', resultat: 'NS' }],
        s2: items,
      },
      ecarts: [
        { id: 'e1', surveillance_id: 's1', niveau_risque: 'critique', statut: 'cloture' },
        { id: 'e2', surveillance_id: 's1', niveau_risque: 'eleve', statut: 'en_retard' },
        { id: 'e3', surveillance_id: 's2', niveau_risque: 'moyen', statut: 'pac_accepte' },
      ],
      profil: {
        score_global: profil.score_global,
        computed_at: profil.computed_at,
        historical_scores: profil.historical_scores,
      },
    });
    const blob = await batirRapportSurveillancePdf({
      surveillance: { id: 's2', date_debut: '2026-07-01', date_fin: '2026-07-02', equipe_ids: [], sgs_evaluation_prepa: { scoreGlobal: 55 } },
      aerodrome: { id: 'aero1', nom: 'Aéroport de Tambacounda', code_oaci: 'GOTT' },
      profil,
      items,
      ecarts: [
        { reference: 'E-1', libelle: 'Marquage', domaine: 'SLI', niveau_risque: 'moyen', statut: 'pac_accepte' },
      ],
      utilisateurs: [],
      sections: { resume: '<p>Résumé.</p>', resultsIntro: '<p>Intro.</p>' },
      reference: 'GOTT_2026_07_SURV',
      historique,
    });
    expect(blob.size).toBeGreaterThan(5000);
    const pdf = await new Promise<string>((resolve, reject) => {
      const lecteur = new FileReader();
      lecteur.onload = () => resolve(String(lecteur.result || ''));
      lecteur.onerror = () => reject(lecteur.error);
      lecteur.readAsBinaryString(blob);
    });
    expect(pdf).toMatch(/volution compar.e des indicateurs/);
    expect(pdf).toMatch(/Composition des r.sultats par domaine/);
    expect(pdf).toMatch(/Dynamique et tendances/);
    expect(pdf).toMatch(/Points de vigilance et pr.cautions/);
  });
});

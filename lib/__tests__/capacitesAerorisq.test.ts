// lib/__tests__/capacitesAerorisq.test.ts
// Plan de mission et visibilité des capacités pour l'inspecteur.

import { construirePlanMission } from '../ia/capacites/planMission';

describe('construirePlanMission', () => {
  test('mode conseil sans pièce jointe', () => {
    expect(construirePlanMission({ mode: 'copilote' })).toEqual([
      'Analyse de la demande',
      'Consultation des référentiels et des sources',
      'Rédaction de la réponse',
    ]);
  });

  test('mode conseil avec document joint', () => {
    const plan = construirePlanMission({ mode: 'copilote', pieces: ['PAC_GOTT_2026.pdf'] });
    expect(plan[1]).toBe('Lecture du document joint : PAC_GOTT_2026.pdf');
    expect(plan).toContain('Rédaction de la réponse');
  });

  test('mode action : outils et validation humaine explicites', () => {
    const plan = construirePlanMission({ mode: 'action', outils: ['lister_ecarts', 'creer_ecart'] });
    expect(plan).toEqual([
      'Analyse de la demande',
      'Sélection des outils autorisés (2)',
      'Exécution des actions avec validation humaine',
      'Synthèse des résultats et des actions',
    ]);
  });

  test('plusieurs pièces jointes sont comptées sans exposer leur contenu', () => {
    const plan = construirePlanMission({
      mode: 'action',
      pieces: ['a.pdf', 'b.pdf'],
      outils: [],
    });
    expect(plan[1]).toBe('Lecture de 2 documents joints');
    expect(plan[2]).toBe('Sélection des outils autorisés');
  });
});

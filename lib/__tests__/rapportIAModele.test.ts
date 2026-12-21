// lib/__tests__/rapportIAModele.test.ts
// Modèle normalisé du rapport IA : validation, nettoyage des blocs, sommaire.

import {
  normaliserRapportIA,
  normaliserBloc,
  nomFichierRapportIA,
  verifierExplicationsRapport,
} from '../documents/rapportIA/modele'
import { construireSommaireRapportWord } from '../documents/rapportIA/renduWord'

const RAPPORT_VALIDE = {
  meta: {
    titre: 'RAPPORT DE SUIVI PAC — GOTT',
    sousTitre: 'Situation au 21 décembre 2026',
    reference: 'ANACIM/DNAA/GOTT/2026/01',
    date: '21/12/2026',
    module: 'Surveillance',
    aerodrome: 'GOTT — Aéroport de Tambacounda',
    redacteur: 'Mouhamadou BA',
  },
  resume: [
    { type: 'paragraphe', texte: 'Le **suivi** montre une progression globale de 42,7 %.' },
    { type: 'kpis', items: [{ valeur: '48', libelle: 'PAC examinés', ton: 'primary' }] },
  ],
  sections: [
    {
      titre: 'Contexte et objectifs',
      blocs: [
        { type: 'paragraphe', texte: 'La mission vise à vérifier la mise en œuvre des PAC.' },
        { type: 'puces', items: ['Vérifier les preuves', 'Évaluer l’efficacité'] },
      ],
    },
    {
      titre: 'Résultats',
      blocs: [
        {
          type: 'tableau',
          titre: 'Suivi des PAC',
          entetes: ['Référence', 'Statut', 'Progression'],
          lignes: [['2025-11/GOTT/CERT/IT01', 'Réalisée', 100], ['2025-11/GOTT/CERT/IT02']],
          note: 'Source : checklist SGDA.',
        },
        {
          type: 'graphique',
          titre: 'Par domaine',
          items: [{ libelle: 'SGS', valeur: 23, affichage: '23,5 %', ton: 'danger' }],
        },
      ],
    },
  ],
  annexes: [
    { titre: 'Détail des actions', blocs: [{ type: 'note', texte: 'Annexe issue des fiches.' }] },
  ],
}

describe('modèle de rapport IA', () => {
  test('normalise un rapport complet et nettoie le contenu (markdown, types de cellules)', () => {
    const res = normaliserRapportIA(RAPPORT_VALIDE, { titre: 'Repli' })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const r = res.rapport
    expect(r.meta.titre).toBe('RAPPORT DE SUIVI PAC — GOTT')
    expect(r.meta.reference).toBe('ANACIM/DNAA/GOTT/2026/01')
    expect(r.resume[0]).toMatchObject({ type: 'paragraphe', texte: 'Le suivi montre une progression globale de 42,7 %.' })
    expect(r.sections).toHaveLength(2)
    const tableau = r.sections[1].blocs[0]
    expect(tableau.type).toBe('tableau')
    if (tableau.type === 'tableau') {
      expect(tableau.entetes).toEqual(['Référence', 'Statut', 'Progression'])
      // Cellule numérique convertie en texte ; ligne incomplète complétée par une cellule vide.
      expect(tableau.lignes[0]).toEqual(['2025-11/GOTT/CERT/IT01', 'Réalisée', '100'])
      expect(tableau.lignes[1]).toEqual(['2025-11/GOTT/CERT/IT02', '', ''])
      expect(tableau.note).toBe('Source : checklist SGDA.')
    }
    expect(r.annexes).toHaveLength(1)
    expect(r.annexes[0].titre).toBe('Détail des actions')
  })

  test('exige le résumé exécutif et au moins une section', () => {
    const sansResume = normaliserRapportIA({ ...RAPPORT_VALIDE, resume: [] })
    expect(sansResume).toMatchObject({ ok: false, code: 'RESUME_MANQUANT' })

    const sansSections = normaliserRapportIA({ ...RAPPORT_VALIDE, sections: [] })
    expect(sansSections).toMatchObject({ ok: false, code: 'SECTIONS_MANQUANTES' })

    expect(normaliserRapportIA('pas un objet')).toMatchObject({ ok: false, code: 'RAPPORT_INVALIDE' })
  })

  test('accepte un résumé sous forme de texte ou de liste de chaînes', () => {
    const texte = normaliserRapportIA({ ...RAPPORT_VALIDE, resume: 'Résumé en une phrase.' })
    expect(texte.ok).toBe(true)
    if (texte.ok) expect(texte.rapport.resume[0]).toEqual({ type: 'paragraphe', texte: 'Résumé en une phrase.' })
    const liste = normaliserRapportIA({ ...RAPPORT_VALIDE, resume: ['Premier constat.', 'Second constat.'] })
    expect(liste.ok).toBe(true)
    if (liste.ok) expect(liste.rapport.resume).toHaveLength(2)
  })

  test('formate les dates ISO des métadonnées en français', () => {
    const res = normaliserRapportIA({
      ...RAPPORT_VALIDE,
      meta: { ...RAPPORT_VALIDE.meta, date: '2026-12-21' },
    })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.rapport.meta.date).toBe('21/12/2026')
  })

  test('utilise les métadonnées de repli quand le modèle les omet', () => {
    const res = normaliserRapportIA(
      { resume: ['ok'], sections: [{ titre: 'Section', blocs: [{ type: 'paragraphe', texte: 'Contenu.' }] }] },
      { titre: 'TITRE REPLI', sousTitre: 'Sous-titre repli', reference: 'REF-1', aerodrome: 'GOTT' },
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.rapport.meta.titre).toBe('TITRE REPLI')
    expect(res.rapport.meta.reference).toBe('REF-1')
    expect(res.rapport.meta.aerodrome).toBe('GOTT')
  })

  test('normalise chaque type de bloc et ignore les blocs invalides', () => {
    expect(normaliserBloc({ type: 'paragraphe', text: 'Texte' })).toEqual({ type: 'paragraphe', texte: 'Texte' })
    expect(normaliserBloc({ type: 'kpis', items: [{ value: '12', label: 'Sites', ton: 'green' }, { value: '', label: 'X' }] }))
      .toEqual({ type: 'kpis', items: [{ valeur: '12', libelle: 'Sites', ton: 'success' }] })
    expect(normaliserBloc({ type: 'graphique', items: [{ label: 'SGS', value: 'x' }] })).toBeNull()
    expect(normaliserBloc({ type: 'tableau', entetes: [], lignes: [] })).toBeNull()
    expect(normaliserBloc({ type: 'encadre', texte: 'Alerte', ton: 'danger' })).toEqual({
      type: 'encadre', texte: 'Alerte', ton: 'danger',
    })
    expect(normaliserBloc({ type: 'signatures', items: ['Alioune THIAM', { nom: 'Mouhamadou BA', fonction: 'Inspecteur' }] }))
      .toEqual({ type: 'signatures', items: [{ nom: 'Alioune THIAM' }, { nom: 'Mouhamadou BA', fonction: 'Inspecteur' }] })
  })

  test('sommaire : résumé exécutif, sections numérotées et annexes', () => {
    const res = normaliserRapportIA(RAPPORT_VALIDE)
    if (!res.ok) throw new Error('rapport attendu valide')
    expect(construireSommaireRapportWord(res.rapport)).toEqual([
      'Résumé exécutif',
      '1. Contexte et objectifs',
      '2. Résultats',
      'Annexe A — Détail des actions',
    ])
  })

  test('contrôle de qualité : un tableau/KPI doit être expliqué par un paragraphe', () => {
    const sansExplication = normaliserRapportIA({
      ...RAPPORT_VALIDE,
      sections: [
        {
          titre: 'Résultats',
          blocs: [
            { type: 'tableau', entetes: ['A', 'B'], lignes: [['1', '2']] },
            { type: 'kpis', items: [{ valeur: '3', libelle: 'Écarts' }] },
          ],
        },
      ],
    })
    expect(sansExplication.ok).toBe(true)
    if (!sansExplication.ok) return
    const alerte = verifierExplicationsRapport(sansExplication.rapport)
    expect(alerte).toMatch(/sans véritable texte d'explication/)

    const avecExplication = normaliserRapportIA({
      ...RAPPORT_VALIDE,
      resume: [
        {
          type: 'paragraphe',
          texte: 'La synthèse met en évidence une concentration des écarts sur les procédures opérationnelles et une progression encore partielle des plans d’actions correctifs. Les priorités portent sur les écarts critiques et les retards de traitement.',
        },
      ],
      sections: [
        {
          titre: 'Résultats',
          blocs: [
            {
              type: 'paragraphe',
              texte: 'Le tableau met en évidence une concentration des écarts sur le domaine OPS : 25 des 43 écarts ouverts y sont recensés, soit plus de la moitié du total. Cette situation traduit une faiblesse des procédures opérationnelles et justifie un plan d’actions prioritaire.',
            },
            { type: 'tableau', entetes: ['Domaine', 'Nombre'], lignes: [['OPS — Procédures Opérationnelles', '25']] },
          ],
        },
      ],
    })
    expect(avecExplication.ok).toBe(true)
    if (avecExplication.ok) expect(verifierExplicationsRapport(avecExplication.rapport)).toBeNull()
  })

  test('nom de fichier assaini et format', () => {
    const pdf = nomFichierRapportIA({ titre: 'Rapport éè àé', reference: 'ANACIM/DNAA/RISQUE 2026' }, 'pdf')
    expect(pdf).toMatch(/^ANACIM_DNAA_RISQUE_2026_\d{8}\.pdf$/)
    const word = nomFichierRapportIA({ titre: 'Synthèse réseau' }, 'word')
    expect(word).toMatch(/^Synthese_reseau_\d{8}\.docx$/)
  })
})

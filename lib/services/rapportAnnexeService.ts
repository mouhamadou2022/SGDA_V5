// lib/services/rapportAnnexeService.ts
// Annexes du rapport de surveillance (Word) — construites comme document
// normalisé et rendues par le MOTEUR PARTAGÉ des rapports ANACIM.

'use client'

import {
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  graphiqueAnneau,
  graphiqueBarres,
  graphiqueJauge,
  graphiqueRadar,
  rendreRapportWord,
  tonNiveauMoteur,
  tonScoreMoteur,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

function nombreDepuisTexte(v: string | undefined | null): number | null {
  if (v == null) return null
  const n = Number(String(v).replace(',', '.').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : null
}

export interface AnnexeData {
  aerodrome_nom: string
  aerodrome_code: string
  reference: string
  date_debut: string
  date_fin: string
  date_profil: string
  presences: {
    nom_presence: string
    structure_presence: string
    fonction_presence: string
    tel_presence: string
    signature_presence: string
  }[]
  nb_ecarts: number
  ecarts_liste: {
    ref_ecart: string
    domaine_ecart: string
    constat_ecart: string
    niveau_ecart: string
    statut_ecart: string
  }[]
  score_global: string
  tendance: string
  prediction_3m: string
  prediction_6m: string
  c1_score: string
  c1_niveau: string
  c2_score: string
  c2_niveau: string
  c3_score: string
  c3_niveau: string
  c4_score: string
  c4_niveau: string
  c5_score: string
  c5_niveau: string
  analyse_profil: string
  domaines_checklist: {
    nom_domaine: string
    sa_domaine: number
    ns_domaine: number
    nv_domaine: number
    taux_domaine: string
  }[]
  taux_global: string
  sa_total: number
  ns_total: number
  nv_total: number
  total_items: number
}

export function construireRapportAnnexes(data: AnnexeData): RapportIANormalise {
  const sections: RapportIANormalise['sections'] = []

  const presBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `L'annexe A-1 recense les ${data.presences.length} participant(s) enregistrés pour la surveillance ${data.reference} de l'aérodrome ${data.aerodrome_code}${data.aerodrome_nom ? ` (${data.aerodrome_nom})` : ''}, avec leurs coordonnées et l'état de leur signature.`,
    },
    {
      type: 'tableau',
      entetes: ['Nom', 'Structure', 'Fonction', 'Téléphone', 'Signature'],
      lignes: data.presences.map(p => [
        p.nom_presence || '—', p.structure_presence || '—', p.fonction_presence || '—', p.tel_presence || '—', p.signature_presence || '—',
      ]),
    },
  ]
  sections.push({ titre: 'A-1. Fiches de présence', blocs: presBlocs })

  const ecartsAnnexe = data.ecarts_liste || []
  const repartir = (valeurs: string[]) => {
    const map = new Map<string, number>()
    for (const v of valeurs) map.set(v || '—', (map.get(v || '—') || 0) + 1)
    return [...map.entries()].map(([libelle, valeur]) => ({ libelle, valeur })).sort((a, b) => b.valeur - a.valeur)
  }
  const ecartsParNiveauAnnexe = repartir(ecartsAnnexe.map(e => e.niveau_ecart || '—'))
  const ecartsParDomaineAnnexe = repartir(ecartsAnnexe.map(e => e.domaine_ecart || '—'))
  const graphiquesEcartsAnnexe = compacterGraphiques([
    ecartsAnnexe.length > 0
      ? graphiqueAnneau(
          'Écarts constatés par niveau de risque',
          ecartsParNiveauAnnexe.map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} (${Math.round((x.valeur / Math.max(1, ecartsAnnexe.length)) * 100)} %)`,
            ton: tonNiveauMoteur(x.libelle),
          })),
          {
            centre: { valeur: String(ecartsAnnexe.length), libelle: 'Écarts' },
            max: ecartsAnnexe.length,
            note: 'Source : écarts constatés lors de la surveillance.',
          },
        )
      : null,
    ecartsAnnexe.length > 0
      ? graphiqueBarres(
          'Écarts constatés par domaine',
          ecartsParDomaineAnnexe.slice(0, 8).map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} écart(s)`,
            ton: 'warning' as const,
          })),
          { note: 'Source : écarts constatés lors de la surveillance.' },
        )
      : null,
  ], 2)
  sections.push({
    titre: 'A-2. Écarts constatés',
    blocs: [
      {
        type: 'paragraphe',
        texte: `L'annexe A-2 récapitule les ${data.nb_ecarts} écart(s) constaté(s) lors de la surveillance, avec leur domaine, leur niveau de risque et leur statut de traitement.`,
      },
      {
        type: 'tableau',
        entetes: ['Référence', 'Domaine', 'Constat', 'Niveau', 'Statut'],
        lignes: ecartsAnnexe.map(e => [
          e.ref_ecart || '—', e.domaine_ecart || '—', e.constat_ecart || '—', e.niveau_ecart || '—', e.statut_ecart || '—',
        ]),
      },
      ...(graphiquesEcartsAnnexe.length > 0
        ? [{
            type: 'paragraphe' as const,
            texte: `Les graphiques ci-dessous répartissent les ${ecartsAnnexe.length} écart(s) constaté(s) selon leur niveau de risque et leur domaine. Ils permettaient d’identifier les zones les plus sensibles de la surveillance.`,
          }, ...graphiquesEcartsAnnexe]
        : []),
    ],
  })

  const criteresProfilAnnexe: Array<[string, string | undefined]> = [
    ['C1 — Maturité SGS', data.c1_score],
    ['C2 — Efficacité PAC', data.c2_score],
    ['C3 — Conformité', data.c3_score],
    ['C4 — Charge critique', data.c4_score],
    ['C5 — Résilience', data.c5_score],
  ]
  const criteresProfilValides = criteresProfilAnnexe
    .map(([libelle, score]) => ({ libelle, valeur: nombreDepuisTexte(score) }))
    .filter((c): c is { libelle: string; valeur: number } => c.valeur != null)
  const scoreGlobalAnnexe = nombreDepuisTexte(data.score_global)
  const pred3Annexe = nombreDepuisTexte(data.prediction_3m)
  const pred6Annexe = nombreDepuisTexte(data.prediction_6m)
  const pointsPredAnnexe = [
    ...(scoreGlobalAnnexe != null ? [{ libelle: 'Actuel', valeur: scoreGlobalAnnexe }] : []),
    ...(pred3Annexe != null ? [{ libelle: '3 mois', valeur: pred3Annexe }] : []),
    ...(pred6Annexe != null ? [{ libelle: '6 mois', valeur: pred6Annexe }] : []),
  ]
  const graphiquesProfilAnnexe = compacterGraphiques([
    scoreGlobalAnnexe != null
      ? graphiqueJauge('Score global de risque', {
          valeur: scoreGlobalAnnexe,
          max: 100,
          libelle: `Tendance ${data.tendance || 'stable'}`,
          affichage: `${data.score_global}/100`,
          ton: tonScoreMoteur(scoreGlobalAnnexe),
          note: 'Source : profil de risque SGDA.',
        })
      : null,
    criteresProfilValides.length >= 3
      ? graphiqueRadar(
          'Profil multicritère C1–C5',
          criteresProfilValides.map(c => ({
            libelle: c.libelle,
            valeur: c.valeur,
            affichage: `${c.valeur}/100`,
            ton: tonScoreMoteur(c.valeur),
          })),
          { max: 100, note: 'Source : profil de risque SGDA (plus élevé = plus favorable).' },
        )
      : null,
    pointsPredAnnexe.length >= 2
      ? graphiqueBarres(
          'Trajectoire du score (actuel et prédictions)',
          pointsPredAnnexe.map(p => ({
            libelle: p.libelle,
            valeur: p.valeur,
            affichage: `${p.valeur}/100`,
            ton: tonScoreMoteur(p.valeur),
          })),
          { max: 100, note: 'Source : profil de risque SGDA — prédictions à 3 et 6 mois.' },
        )
      : null,
  ], 3)
  const profilBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `L'annexe A-3 présente le profil de risque de l'aérodrome au ${data.date_profil} : score global ${data.score_global}, tendance ${data.tendance}, prédictions à 3 mois (${data.prediction_3m}) et à 6 mois (${data.prediction_6m}). ${
        data.analyse_profil ? data.analyse_profil : 'Les composantes C1 à C5 sont détaillées ci-dessous.'
      }`,
    },
    {
      type: 'tableau',
      entetes: ['Critère', 'Score', 'Niveau'],
      lignes: [
        ['C1 — Maturité SGS', data.c1_score || '—', data.c1_niveau || '—'],
        ['C2 — Efficacité PAC', data.c2_score || '—', data.c2_niveau || '—'],
        ['C3 — Conformité', data.c3_score || '—', data.c3_niveau || '—'],
        ['C4 — Charge critique', data.c4_score || '—', data.c4_niveau || '—'],
        ['C5 — Résilience', data.c5_score || '—', data.c5_niveau || '—'],
      ],
    },
    ...graphiquesProfilAnnexe,
  ]
  sections.push({ titre: 'A-3. Profil de risque', blocs: profilBlocs })

  const domainesAnnexe = data.domaines_checklist || []
  const domainesEvaluesAnnexe = domainesAnnexe
    .map(d => ({ ...d, taux: nombreDepuisTexte(d.taux_domaine) }))
    .filter((d): d is typeof d & { taux: number } => d.taux != null)
  const graphiquesChecklistAnnexe = compacterGraphiques([
    domainesEvaluesAnnexe.length > 0
      ? graphiqueBarres(
          'Taux de conformité par domaine',
          domainesEvaluesAnnexe
            .slice()
            .sort((a, b) => a.taux - b.taux)
            .map(d => ({
              libelle: d.nom_domaine || '—',
              valeur: d.taux,
              affichage: d.taux_domaine || `${d.taux} %`,
              ton: tonScoreMoteur(d.taux),
            })),
          { max: 100, note: 'Source : checklist de surveillance — domaines les plus sensibles en premier.' },
        )
      : null,
    domainesAnnexe.length > 0
      ? graphiqueAnneau(
          'Répartition des points de checklist',
          [
            { libelle: 'Satisfaisants (SA)', valeur: data.sa_total, ton: 'success' as const },
            { libelle: 'Non satisfaisants (NS)', valeur: data.ns_total, ton: 'danger' as const },
            { libelle: 'Non vérifiés (NV)', valeur: data.nv_total, ton: 'warning' as const },
          ].filter(x => x.valeur > 0).map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} (${Math.round((x.valeur / Math.max(1, data.total_items)) * 100)} %)`,
            ton: x.ton,
          })),
          {
            centre: { valeur: data.taux_global || '—', libelle: 'Taux global' },
            max: Math.max(1, data.total_items),
            note: 'Source : checklist de surveillance.',
          },
        )
      : null,
  ], 2)
  sections.push({
    titre: 'A-4. Checklist',
    blocs: [
      {
        type: 'paragraphe',
        texte: `L'annexe A-4 synthétise la checklist : ${data.total_items} point(s) de vérification, dont ${data.sa_total} satisfaisant(s), ${data.ns_total} non satisfaisant(s) et ${data.nv_total} non vérifié(s), pour un taux global de ${data.taux_global}.`,
      },
      {
        type: 'kpis',
        items: [
          { valeur: String(data.total_items), libelle: 'Points vérifiés', ton: 'primary' },
          { valeur: String(data.sa_total), libelle: 'Satisfaisants', ton: 'success' },
          { valeur: String(data.ns_total), libelle: 'Non satisfaisants', ton: 'danger' },
          { valeur: data.taux_global || '—', libelle: 'Taux global', ton: 'info' },
        ],
      },
      {
        type: 'tableau',
        titre: 'Détail par domaine',
        entetes: ['Domaine', 'SA', 'NS', 'NV', 'Taux'],
        lignes: domainesAnnexe.map(d => [
          d.nom_domaine || '—', String(d.sa_domaine), String(d.ns_domaine), String(d.nv_domaine), d.taux_domaine || '—',
        ]),
      },
      ...graphiquesChecklistAnnexe,
    ],
  })

  const domainesFaiblesAnnexe = domainesEvaluesAnnexe.filter(d => d.taux < 70).sort((a, b) => a.taux - b.taux)
  const sectionAnalyseAnnexes = construireSectionAnalyseApprofondie({
    tendances: [
      `Les annexes du rapport de surveillance ${data.reference} de ${data.aerodrome_code}${data.aerodrome_nom ? ` (${data.aerodrome_nom})` : ''} couvrent la période du ${data.date_debut || '—'} au ${data.date_fin || '—'} : ${data.presences?.length || 0} participant(s), ${ecartsAnnexe.length} écart(s) constaté(s), un profil de risque de ${data.score_global || '—'}/100 (tendance ${data.tendance || '—'}) et ${data.total_items} point(s) de checklist pour un taux global de ${data.taux_global || '—'}.`,
      ...(ecartsParNiveauAnnexe[0]
        ? [`Le niveau de risque dominant parmi les écarts constatés est « ${ecartsParNiveauAnnexe[0].libelle} » (${ecartsParNiveauAnnexe[0].valeur} écart(s))${ecartsParDomaineAnnexe[0] ? ` et le domaine le plus touché est ${ecartsParDomaineAnnexe[0].libelle} (${ecartsParDomaineAnnexe[0].valeur} écart(s))` : ''}.`]
        : ['Aucun écart n’est constaté dans cette annexe.']),
      ...(domainesFaiblesAnnexe.length > 0
        ? [`${domainesFaiblesAnnexe.length} domaine(s) de checklist sont sous 70 % de conformité : ${domainesFaiblesAnnexe.slice(0, 4).map(d => `${d.nom_domaine} (${d.taux_domaine})`).join(', ')}.`]
        : []),
    ],
    vigilances: [
      ...(ecartsAnnexe.some(e => String(e.niveau_ecart || '').toLowerCase().includes('critique')) ? ['Au moins un écart critique est constaté : des mesures conservatoires et un suivi rapproché sont requis.'] : []),
      ...(data.ns_total > 0 ? [`${data.ns_total} point(s) non satisfaisant(s) appellent des actions correctives tracées et une vérification d’efficacité.`] : []),
      ...(data.nv_total > 0 ? [`${data.nv_total} point(s) non vérifié(s) limitent la portée de l’évaluation : compléter les vérifications.`] : []),
      ...(domainesFaiblesAnnexe.length > 0 ? [`Domaines sous 70 % : ${domainesFaiblesAnnexe.slice(0, 3).map(d => d.nom_domaine).join(', ')}.`] : []),
      'Les annexes reprennent les données de la surveillance à la date d’édition ; elles ne remplacent pas le rapport principal.',
    ],
    orientations: [
      ...(ecartsAnnexe.some(e => String(e.niveau_ecart || '').toLowerCase().includes('critique')) ? ['Traiter en priorité les écarts critiques et vérifier les preuves de clôture.'] : []),
      ...(domainesFaiblesAnnexe.length > 0 ? [`Cibler les prochaines vérifications sur les domaines faibles (${domainesFaiblesAnnexe.slice(0, 3).map(d => d.nom_domaine).join(', ')}).`] : []),
      'Consolider les preuves et actualiser le profil de risque du site avant la prochaine échéance.',
    ],
  })
  if (sectionAnalyseAnnexes) sections.push(sectionAnalyseAnnexes)

  return {
    meta: {
      titre: `ANNEXES DU RAPPORT DE SURVEILLANCE — ${data.aerodrome_code || 'SITE'}`,
      sousTitre: `${data.aerodrome_nom || ''} • ${data.date_debut || '—'} au ${data.date_fin || '—'}`.trim(),
      reference: data.reference || `ANACIM/DNAA/${data.aerodrome_code || 'SITE'}/ANNEXES`,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Surveillance',
      aerodrome: `${data.aerodrome_code}${data.aerodrome_nom ? ` — ${data.aerodrome_nom}` : ''}`,
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume: [
      {
        type: 'paragraphe',
        texte: `Ces annexes complètent le rapport de surveillance ${data.reference} de l'aérodrome ${data.aerodrome_code}. Elles regroupent les présences, les écarts constatés, le profil de risque et la synthèse de la checklist.`,
      },
    ],
    sections,
    annexes: [],
  }
}

export async function generateAnnexeDOCX(data: AnnexeData): Promise<Blob> {
  return rendreRapportWord(construireRapportAnnexes(data))
}

export async function exportAnnexeDOCX(data: AnnexeData, filename?: string): Promise<void> {
  const blob = await generateAnnexeDOCX(data)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || `Annexes_${data.aerodrome_code || 'rapport'}.docx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

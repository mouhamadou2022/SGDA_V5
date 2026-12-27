// lib/services/exportRegistres.ts
// Exports PDF des fiches de registre (surveillance, écart, événement, formation)
// via le MOTEUR PARTAGÉ des rapports ANACIM (même charte, garde, sommaire,
// en-tête, logo et pagination que tous les rapports).

'use client'

import { downloadBlob } from '@/lib/pdfGenerator'
import { normaliserGravite } from '@/lib/evenementUtils'
import { idCourtPdf } from '@/lib/pdfText'
import {
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  graphiqueBarres,
  graphiqueJauge,
  rendreRapportPdf,
  tonScoreMoteur,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

export interface RegistreTimelineStep {
  etape: string
  date: string
  details?: string
}

export interface RegistreFichier {
  nom: string
  url: string
}

function fmtDate(d?: string): string {
  if (!d) return '—'
  const dt = new Date(d)
  return isNaN(dt.getTime()) ? d.slice(0, 10) : dt.toLocaleDateString('fr-FR')
}

function blocsChronologie(timeline: RegistreTimelineStep[], fichiers: RegistreFichier[]): BlocRapportIA[] {
  const blocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: timeline?.length
        ? `La chronologie retrace les ${timeline.length} étape(s) enregistrées pour ce dossier, de la création aux dernières actions documentées.`
        : 'Aucune étape n’est enregistrée dans la chronologie de ce dossier.',
    },
  ]
  if (timeline?.length) {
    blocs.push({ type: 'puces', items: timeline.map(s => `${s.etape} — ${fmtDate(s.date)}${s.details ? ` : ${s.details}` : ''}`) })
  }
  if (fichiers?.length) {
    blocs.push({ type: 'sousTitre', texte: 'Documents joints' })
    blocs.push({ type: 'puces', items: fichiers.map(f => f.nom) })
  }
  return blocs
}

function rapportRegistre(params: {
  titre: string
  sousTitre?: string
  reference?: string
  module: string
  resume: string
  sections: RapportIANormalise['sections']
}): RapportIANormalise {
  return {
    meta: {
      titre: params.titre,
      ...(params.sousTitre ? { sousTitre: params.sousTitre } : {}),
      ...(params.reference ? { reference: params.reference } : {}),
      date: new Date().toLocaleDateString('fr-FR'),
      module: params.module,
      ...(params.sousTitre ? { aerodrome: params.sousTitre } : {}),
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume: [{ type: 'paragraphe', texte: params.resume }],
    sections: params.sections,
    annexes: [],
  }
}

export async function exporterRegistreSurveillancePDF(
  s: any,
  timeline: RegistreTimelineStep[],
  fichiers: RegistreFichier[],
): Promise<void> {
  const aeroNom = s?.aerodrome?.nom || ''
  const aeroCode = s?.aerodrome?.code_oaci || ''
  const lignes: string[][] = [
    ['Aérodrome', `${aeroNom || '—'} (${aeroCode || '—'})`],
    ['Type', s?.type || '—'],
    ['Période', `${fmtDate(s?.date_debut)} → ${fmtDate(s?.date_fin)}`],
    ['Équipe', `${s?.equipe_ids?.length || 0} inspecteur(s)`],
    ['Statut', s?.statut || '—'],
    ['Score global', s?.score_global !== undefined ? `${s.score_global}%` : '—'],
  ]
  const scoreSurv = s?.score_global !== undefined && Number.isFinite(Number(s?.score_global)) ? Number(s.score_global) : null
  const graphiquesSurv = compacterGraphiques([
    scoreSurv != null
      ? graphiqueJauge('Score global de la surveillance', {
          valeur: Math.max(0, Math.min(100, scoreSurv)),
          max: 100,
          libelle: `Statut « ${s?.statut || '—'} » — ${aeroNom || aeroCode || 'aérodrome'}`,
          affichage: `${scoreSurv} %`,
          ton: tonScoreMoteur(scoreSurv),
          note: 'Source : fiche de surveillance SGDA.',
        })
      : null,
  ], 1)
  const sectionGraphiquesSurv = construireSectionGraphiques(
    graphiquesSurv,
    `Ce graphique restitue le score global enregistré pour la surveillance ${s?.reference || ''} du ${fmtDate(s?.date_debut)} au ${fmtDate(s?.date_fin)} sur ${aeroNom || aeroCode || 'le site'}. La valeur est celle saisie dans SGDA, sans extrapolation.`,
  )
  const sectionAnalyseSurv = construireSectionAnalyseApprofondie({
    tendances: [
      `La surveillance ${s?.reference || ''} sur ${aeroNom || aeroCode || '—'} s’est déroulée du ${fmtDate(s?.date_debut)} au ${fmtDate(s?.date_fin)} avec le statut « ${s?.statut || '—'} »${scoreSurv != null ? ` et un score global de ${scoreSurv} %.` : '.'} L’équipe mobilisée comprend ${s?.equipe_ids?.length || 0} inspecteur(s).`,
      ...(scoreSurv != null
        ? [`Le score global de ${scoreSurv} % correspond à un niveau ${scoreSurv >= 80 ? 'satisfaisant' : scoreSurv >= 60 ? 'intermédiaire' : 'nécessitant des actions correctives ciblées'}.`]
        : ['Aucun score global n’est renseigné pour cette surveillance : l’évaluation ne peut pas être appréciée.']),
    ],
    vigilances: [
      ...(scoreSurv != null && scoreSurv < 60 ? [`Score global inférieur à 60 % (${scoreSurv} %) : renforcer le suivi des constats et des PAC associés.`] : []),
      ...(timeline.length > 0 ? [`La chronologie comporte ${timeline.length} étape(s) enregistrée(s) ; vérifier la complétude des preuves jointes.`] : ['Aucune étape de chronologie n’est enregistrée : la traçabilité du dossier reste à compléter.']),
      'Cette fiche est un extrait du registre au moment de l’export : consulter le module Surveillance pour l’état le plus récent.',
    ],
    orientations: [
      ...(scoreSurv != null && scoreSurv < 60 ? ['Prioriser la clôture des écarts issus de cette surveillance et vérifier l’efficacité des actions.'] : []),
      'Archiver la fiche signée avec les preuves et la rattacher au dossier de l’aérodrome.',
    ],
  })
  const rapport = rapportRegistre({
    titre: 'FICHE DE REGISTRE — SURVEILLANCE',
    sousTitre: `${aeroNom} (${aeroCode})`.trim(),
    reference: s?.reference || idCourtPdf(s?.id),
    module: 'Registres',
    resume: `Cette fiche de registre documente la surveillance${s?.type ? ` de type ${s.type}` : ''} réalisée sur l'aérodrome ${aeroNom || aeroCode || '—'} du ${fmtDate(s?.date_debut)} au ${fmtDate(s?.date_fin)}. Son statut actuel est « ${s?.statut || '—'} »${s?.score_global !== undefined ? ` et son score global est de ${s.score_global}%.` : '.'}`,
    sections: [
      {
        titre: 'Identification',
        blocs: [
          { type: 'paragraphe', texte: 'Les éléments d’identification ci-dessous rattachent la surveillance à son site, sa période, son équipe et son statut de traitement.' },
          { type: 'tableau', entetes: ['Champ', 'Valeur'], lignes },
        ],
      },
      ...(s?.observations ? [{ titre: 'Observations', blocs: [{ type: 'paragraphe' as const, texte: String(s.observations) }] }] : []),
      ...(sectionGraphiquesSurv ? [sectionGraphiquesSurv] : []),
      ...(sectionAnalyseSurv ? [sectionAnalyseSurv] : []),
      { titre: 'Chronologie', blocs: blocsChronologie(timeline, fichiers) },
    ],
  })
  const blob = await rendreRapportPdf(rapport)
  downloadBlob(blob, `surveillance-${s?.reference || idCourtPdf(s?.id)}.pdf`)
}

export async function exporterRegistreEcartPDF(
  e: any,
  timeline: RegistreTimelineStep[],
  fichiers: RegistreFichier[],
): Promise<void> {
  const decisionLabel = (d?: string) =>
    d === 'accepte' ? 'Accepté' : d === 'reserve' ? 'Accepté avec réserves' : d === 'refuse' ? 'Refusé' : '—'
  const sections: RapportIANormalise['sections'] = [
    {
      titre: 'Identification',
      blocs: [
        { type: 'paragraphe', texte: 'Cette fiche retrace l’identification de l’écart, son libellé, le plan d’actions correctives associé, son évaluation et sa chronologie.' },
        {
          type: 'tableau',
          entetes: ['Champ', 'Valeur'],
          lignes: [
            ['Référence', e?.reference || '—'],
            ['Niveau de risque', e?.niveau_risque || '—'],
            ['Statut', e?.statut || '—'],
            ['Réf. réglementaire', e?.ref_reglementaire || '—'],
            ['Aérodrome', e?.aerodrome?.nom ? `${e.aerodrome.nom} (${e.aerodrome.code_oaci || ''})` : e?.aerodrome_id || '—'],
          ],
        },
      ],
    },
    { titre: 'Libellé', blocs: [{ type: 'paragraphe', texte: e?.libelle || '—' }] },
  ]
  if (e?.pac) {
    const blocs: BlocRapportIA[] = [
      { type: 'paragraphe', texte: 'Le plan d’actions correctives ci-dessous détaille les actions proposées, leurs responsables et leurs échéances.' },
    ]
    if (e.pac.actions?.length > 0) {
      blocs.push({
        type: 'tableau',
        entetes: ['Action', 'Responsable', 'Échéance'],
        lignes: e.pac.actions.map((a: any) => [a?.description || '', a?.responsable || '—', a?.date_prevue || '—']),
      })
    } else {
      blocs.push({ type: 'paragraphe', texte: 'Aucune action corrective renseignée.' })
    }
    blocs.push({ type: 'note', texte: `Soumis par ${e.pac.soumis_par || '—'} le ${fmtDate(e.pac.soumis_le)}` })
    sections.push({ titre: "Plan d'actions correctives (PAC)", blocs })
  }
  if (e?.evaluation_pac) {
    sections.push({
      titre: 'Évaluation du PAC',
      blocs: [
        { type: 'paragraphe', texte: 'L’évaluation ci-dessous synthétise la notation et la décision rendues sur le plan d’actions correctives.' },
        {
          type: 'tableau',
          entetes: ['Champ', 'Valeur'],
          lignes: [
            ['Note globale', `${e.evaluation_pac.note_globale}/4 (${Math.round((e.evaluation_pac.note_globale || 0) * 25)}/100)`],
            ['Décision', decisionLabel(e.evaluation_pac.decision)],
            ['Évalué par', e.evaluation_pac.evalue_par || '—'],
            ["Date d'évaluation", fmtDate(e.evaluation_pac.evalue_le)],
          ],
        },
        ...(e.evaluation_pac.commentaire_refus ? [{ type: 'paragraphe', texte: e.evaluation_pac.commentaire_refus } as BlocRapportIA] : []),
      ],
    })
  }
  if (e?.cloture_le) {
    sections.push({ titre: 'Clôture', blocs: [{ type: 'paragraphe', texte: `Écart clôturé le ${fmtDate(e.cloture_le)}.` }] })
  }
  const noteEval = e?.evaluation_pac && Number.isFinite(Number(e.evaluation_pac.note_globale))
    ? Number(e.evaluation_pac.note_globale)
    : null
  const actionsPac: any[] = e?.pac?.actions || []
  const graphiquesEcart = compacterGraphiques([
    noteEval != null
      ? graphiqueJauge('Note d’évaluation du PAC', {
          valeur: Math.max(0, Math.min(100, Math.round(noteEval * 25))),
          max: 100,
          libelle: `Note ${noteEval}/4 — décision : ${decisionLabel(e.evaluation_pac.decision)}`,
          affichage: `${Math.round(noteEval * 25)}/100`,
          ton: tonScoreMoteur(Math.round(noteEval * 25)),
          note: 'Source : évaluation du PAC saisie dans SGDA.',
        })
      : null,
  ], 1)
  const sectionGraphiquesEcart = construireSectionGraphiques(
    graphiquesEcart,
    `Cette section visualise la note d’évaluation du PAC du dossier d’écart ${e?.reference || ''} (${noteEval != null ? `${noteEval}/4, soit ${Math.round(noteEval * 25)}/100` : 'non renseignée'}). La valeur provient directement des données SGDA de l’écart, sans extrapolation, et se lit au regard des ${actionsPac.length} action(s) correctives déclarées.`,
  )
  const niveauEcart = String(e?.niveau_risque || '').toLowerCase()
  const sectionAnalyseEcart = construireSectionAnalyseApprofondie({
    tendances: [
      `L’écart ${e?.reference || '—'}${e?.aerodrome?.nom ? ` sur ${e.aerodrome.nom}` : ''} présente un niveau de risque « ${e?.niveau_risque || '—'} » et un statut « ${e?.statut || '—'} ». ${actionsPac.length > 0 ? `Le PAC comporte ${actionsPac.length} action(s)` : 'Aucune action corrective n’est renseignée'}${noteEval != null ? ` et a été évalué à ${noteEval}/4 (${decisionLabel(e.evaluation_pac.decision)}).` : '.'}`,
      ...(e?.cloture_le ? [`L’écart a été clôturé le ${fmtDate(e.cloture_le)}.`] : ['L’écart demeure ouvert : son échéance et l’avancement des actions restent à suivre.']),
    ],
    vigilances: [
      ...(niveauEcart === 'critique' && !e?.cloture_le ? ['Écart critique non clôturé : mesures conservatoires et suivi rapproché requis.'] : []),
      ...(e?.pac && actionsPac.length === 0 ? ['PAC présent sans action détaillée : compléter le plan ou justifier l’absence d’action.'] : []),
      ...(noteEval != null && noteEval < 2 ? [`Évaluation du PAC défavorable (${noteEval}/4) : revoir les actions proposées et leur calendrier.`] : []),
      'Les informations reflètent l’état du dossier au moment de l’export.',
    ],
    orientations: [
      ...(!e?.cloture_le ? ['Poursuivre la mise en œuvre des actions correctives et exiger des preuves de réalisation datées.'] : []),
      ...(noteEval != null && e?.evaluation_pac?.decision === 'refuse' ? ['Reprendre le PAC en tenant compte des réserves ou du refus notifié.'] : []),
      'Conserver la trace des échanges et preuves dans la chronologie du dossier.',
    ],
  })
  if (sectionGraphiquesEcart) sections.push(sectionGraphiquesEcart)
  if (sectionAnalyseEcart) sections.push(sectionAnalyseEcart)
  sections.push({ titre: 'Chronologie', blocs: blocsChronologie(timeline, fichiers) })
  const rapport = rapportRegistre({
    titre: 'FICHE DE REGISTRE — ÉCART / PAC',
    sousTitre: e?.aerodrome?.nom || e?.aerodrome_id,
    reference: e?.reference,
    module: 'Registres',
    resume: `Cette fiche documente l'écart ${e?.reference || '—'}${e?.aerodrome?.nom ? ` sur l'aérodrome ${e.aerodrome.nom}` : ''}. Son niveau de risque est « ${e?.niveau_risque || '—'} » et son statut actuel est « ${e?.statut || '—'} ». Elle retrace le PAC, son évaluation et la chronologie du dossier.`,
    sections,
  })
  const blob = await rendreRapportPdf(rapport)
  downloadBlob(blob, `ecart-${e?.reference || idCourtPdf(e?.id)}.pdf`)
}

export async function exporterRegistreEvenementPDF(
  ev: any,
  timeline: RegistreTimelineStep[],
  fichiers: RegistreFichier[],
): Promise<void> {
  const graviteLabel = (g?: string) => {
    const labels: Record<string, string> = { critique: 'Critique', eleve: 'Élevé', moyen: 'Moyen', faible: 'Faible' }
    return labels[normaliserGravite(g)] || g || '—'
  }
  const dateHeure = `${ev?.date || '—'}${ev?.heure ? ` à ${ev.heure}` : ''}`
  const sections: RapportIANormalise['sections'] = [
    {
      titre: 'Identification',
      blocs: [
        { type: 'paragraphe', texte: 'Cette fiche identifie l’événement de sécurité, sa gravité, sa localisation et son statut de traitement.' },
        {
          type: 'tableau',
          entetes: ['Champ', 'Valeur'],
          lignes: [
            ['Référence', ev?.reference || '—'],
            ['Gravité', graviteLabel(ev?.gravite)],
            ['Type', ev?.type || '—'],
            ['Date / Heure', dateHeure],
            ['Aérodrome', ev?.aerodrome?.nom || ev?.aerodrome_id || '—'],
            ['Localisation', ev?.localisation || '—'],
            ['Statut', ev?.statut || '—'],
          ],
        },
      ],
    },
    { titre: 'Description', blocs: [{ type: 'paragraphe', texte: ev?.description || '—' }] },
  ]
  if (ev?.actions_immediates) {
    sections.push({ titre: 'Actions immédiates', blocs: [{ type: 'paragraphe', texte: ev.actions_immediates }] })
  }
  if (ev?.aeronef) {
    sections.push({
      titre: 'Aéronef impliqué',
      blocs: [
        { type: 'paragraphe', texte: 'Les caractéristiques de l’aéronef impliqué dans l’événement sont résumées ci-dessous.' },
        {
          type: 'tableau',
          entetes: ['Champ', 'Valeur'],
          lignes: [
            ['Immatriculation', ev.aeronef.immatriculation || '—'],
            ['Type', ev.aeronef.type || '—'],
            ['Exploitant', ev.aeronef.exploitant || '—'],
          ],
        },
      ],
    })
  }
  const graviteNorm = String(normaliserGravite(ev?.gravite) || '').toLowerCase()
  const sectionAnalyseEvt = construireSectionAnalyseApprofondie({
    tendances: [
      `L’événement ${ev?.reference || '—'}${ev?.aerodrome?.nom ? ` survenu à ${ev.aerodrome.nom}` : ''} le ${dateHeure} est de type « ${ev?.type || '—'} » et de gravité « ${graviteLabel(ev?.gravite)} » ; son statut de traitement est « ${ev?.statut || '—'} ». ${ev?.actions_immediates ? 'Des actions immédiates sont consignées dans la fiche.' : 'Aucune action immédiate n’est renseignée.'}`,
      `La chronologie enregistrée compte ${timeline.length} étape(s)${fichiers.length > 0 ? ` et ${fichiers.length} document(s) joint(s)` : ''}.`,
    ],
    vigilances: [
      ...(['critique', 'eleve'].includes(graviteNorm) ? [`Événement de gravité ${graviteLabel(ev?.gravite)} : analyser les causes profondes et vérifier l’efficacité des mesures correctives.`] : []),
      ...(!ev?.actions_immediates ? ['Actions immédiates non renseignées : compléter la fiche pour assurer la traçabilité.'] : []),
      ...(!ev?.aeronef && ['critique', 'eleve'].includes(graviteNorm) ? ['Aéronef impliqué non renseigné pour un événement significatif : vérifier l’information.'] : []),
      'Les éléments proviennent de la fiche événement SGDA au moment de l’export.',
    ],
    orientations: [
      ...(['critique', 'eleve'].includes(graviteNorm) ? ['Ouvrir ou rattacher un écart si ce n’est pas déjà fait et suivre le PAC associé.'] : []),
      'Diffuser le retour d’expérience aux acteurs concernés et clôturer la fiche lorsque les actions sont soldées.',
    ],
  })
  if (sectionAnalyseEvt) sections.push(sectionAnalyseEvt)
  sections.push({ titre: 'Chronologie', blocs: blocsChronologie(timeline, fichiers) })
  const rapport = rapportRegistre({
    titre: 'FICHE DE REGISTRE — ÉVÉNEMENT',
    sousTitre: ev?.aerodrome?.nom || ev?.aerodrome_id,
    reference: ev?.reference,
    module: 'Registres',
    resume: `Cette fiche documente l'événement ${ev?.reference || '—'}${ev?.aerodrome?.nom ? ` survenu à ${ev.aerodrome.nom}` : ''}, de gravité « ${graviteLabel(ev?.gravite)} », le ${dateHeure}. Elle présente la description, les actions immédiates, l'aéronef impliqué et la chronologie du dossier.`,
    sections,
  })
  const blob = await rendreRapportPdf(rapport)
  downloadBlob(blob, `evenement-${ev?.reference || idCourtPdf(ev?.id)}.pdf`)
}

export async function exporterRegistreFormationPDF(
  f: any,
  timeline: RegistreTimelineStep[],
): Promise<void> {
  const sections: RapportIANormalise['sections'] = [
    {
      titre: 'Identification',
      blocs: [
        { type: 'paragraphe', texte: 'Cette fiche de registre présente les informations d’identification de la session de formation.' },
        {
          type: 'tableau',
          entetes: ['Champ', 'Valeur'],
          lignes: [
            ['Type', f?.type || '—'],
            ['Date', fmtDate(f?.date)],
            ['Durée', f?.duree_heures ? `${f.duree_heures}h` : '—'],
            ['Lieu', f?.lieu || '—'],
            ['Formateur', f?.formateur || '—'],
          ],
        },
      ],
    },
  ]
  if (f?.objectifs) sections.push({ titre: 'Objectifs', blocs: [{ type: 'paragraphe', texte: f.objectifs }] })
  if (f?.evaluation && Object.keys(f.evaluation).length > 0) {
    sections.push({
      titre: 'Évaluations',
      blocs: [
        { type: 'paragraphe', texte: 'Les notes d’évaluation ci-dessous portent sur les critères renseignés à l’issue de la formation.' },
        {
          type: 'tableau',
          entetes: ['Critère', 'Note /5'],
          lignes: Object.entries(f.evaluation).map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1), `${v}/5`]),
        },
      ],
    })
  }
  if (f?.documents && f.documents.length > 0) {
    sections.push({
      titre: 'Documents / attestations',
      blocs: [{ type: 'puces', items: f.documents.map((d: any) => d?.nom || '—') }],
    })
  }
  const notesFormation = f?.evaluation && typeof f.evaluation === 'object'
    ? Object.entries(f.evaluation as Record<string, unknown>)
        .map(([critere, v]) => ({ critere: critere.charAt(0).toUpperCase() + critere.slice(1), note: Number(v) }))
        .filter(x => Number.isFinite(x.note))
    : []
  const graphiquesFormation = compacterGraphiques([
    notesFormation.length > 0
      ? graphiqueBarres(
          'Notes d’évaluation de la formation',
          notesFormation.map(x => ({
            libelle: x.critere,
            valeur: Math.round((x.note / 5) * 100),
            affichage: `${x.note}/5`,
            ton: tonScoreMoteur(Math.round((x.note / 5) * 100)),
          })),
          { max: 100, note: 'Source : évaluations de la session de formation — notes ramenées sur 100 (note /5 × 20).' },
        )
      : null,
  ], 1)
  const sectionGraphiquesFormation = construireSectionGraphiques(
    graphiquesFormation,
    `Ce graphique présente les notes d’évaluation de la session de formation « ${f?.titre || '—'} » pour ${notesFormation.length} critère(s) renseigné(s). Chaque barre affiche la note réelle sur 5, mise à l’échelle sur 100 pour la lecture visuelle.`,
  )
  const moyenneFormation = notesFormation.length > 0
    ? Math.round((notesFormation.reduce((s, x) => s + x.note, 0) / notesFormation.length) * 10) / 10
    : null
  const sectionAnalyseFormation = construireSectionAnalyseApprofondie({
    tendances: [
      `La session de formation « ${f?.titre || '—'} »${f?.date ? ` du ${fmtDate(f.date)}` : ''}${f?.lieu ? ` à ${f.lieu}` : ''} porte sur le type « ${f?.type || '—'} »${f?.duree_heures ? ` pour une durée de ${f.duree_heures} heure(s)` : ''}. ${notesFormation.length > 0 ? `Elle a été évaluée sur ${notesFormation.length} critère(s) avec une moyenne de ${moyenneFormation}/5.` : 'Aucune évaluation chiffrée n’est renseignée pour cette session.'}`,
      ...(timeline.length > 0 ? [`La chronologie compte ${timeline.length} étape(s) enregistrée(s).`] : []),
    ],
    vigilances: [
      ...(notesFormation.some(x => x.note < 3) ? [`Critère(s) évalué(s) sous 3/5 : ${notesFormation.filter(x => x.note < 3).map(x => `${x.critere} (${x.note}/5)`).join(', ')} — prévoir un renforcement ou une session complémentaire.`] : []),
      ...(notesFormation.length === 0 ? ['Évaluation absente : recueillir les retours des participants pour apprécier l’efficacité de la formation.'] : []),
      'Les notes reflètent les évaluations saisies dans SGDA au moment de l’export.',
    ],
    orientations: [
      ...(notesFormation.some(x => x.note < 3) ? ['Adapter le contenu ou la pédagogie sur les critères les moins bien notés lors de la prochaine session.'] : []),
      'Archiver les attestations et documents de la session dans le dossier de formation.',
    ],
  })
  if (sectionGraphiquesFormation) sections.push(sectionGraphiquesFormation)
  if (sectionAnalyseFormation) sections.push(sectionAnalyseFormation)
  sections.push({ titre: 'Chronologie', blocs: blocsChronologie(timeline, []) })
  const rapport = rapportRegistre({
    titre: 'FICHE DE REGISTRE — FORMATION',
    sousTitre: f?.titre,
    reference: f?.reference || idCourtPdf(f?.id),
    module: 'Registres',
    resume: `Cette fiche documente la session de formation « ${f?.titre || '—'} »${f?.date ? ` du ${fmtDate(f.date)}` : ''}${f?.lieu ? ` à ${f.lieu}` : ''}. Elle précise le type, la durée, le formateur, les objectifs, les évaluations et la chronologie.`,
    sections,
  })
  const blob = await rendreRapportPdf(rapport)
  downloadBlob(blob, `formation-${f?.reference || idCourtPdf(f?.id)}.pdf`)
}

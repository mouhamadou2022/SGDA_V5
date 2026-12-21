// lib/services/exportRegistres.ts
// Exports PDF des fiches de registre (surveillance, écart, événement, formation)
// via le MOTEUR PARTAGÉ des rapports ANACIM (même charte, garde, sommaire,
// en-tête, logo et pagination que tous les rapports).

'use client'

import { downloadBlob } from '@/lib/pdfGenerator'
import { normaliserGravite } from '@/lib/evenementUtils'
import { idCourtPdf } from '@/lib/pdfText'
import {
  rendreRapportPdf,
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

// lib/services/rapportAnnexeService.ts
// Annexes du rapport de surveillance (Word) — construites comme document
// normalisé et rendues par le MOTEUR PARTAGÉ des rapports ANACIM.

'use client'

import {
  rendreRapportWord,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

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
        lignes: data.ecarts_liste.map(e => [
          e.ref_ecart || '—', e.domaine_ecart || '—', e.constat_ecart || '—', e.niveau_ecart || '—', e.statut_ecart || '—',
        ]),
      },
    ],
  })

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
  ]
  sections.push({ titre: 'A-3. Profil de risque', blocs: profilBlocs })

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
        lignes: data.domaines_checklist.map(d => [
          d.nom_domaine || '—', String(d.sa_domaine), String(d.ns_domaine), String(d.nv_domaine), d.taux_domaine || '—',
        ]),
      },
    ],
  })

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

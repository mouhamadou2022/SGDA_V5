// lib/services/rapportDocumentService.ts
// Export Word du rapport de surveillance — construit un document normalisé et
// passe par le MOTEUR PARTAGÉ des rapports ANACIM (source unique du modèle,
// de la charte et du rendu Word).

'use client'

import type { DomaineChecklist } from '@/types/checklist'
import {
  rendreRapportWord,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

export interface RapportMembreEquipe {
  nom_membre: string
  fonction_membre: string
  role_membre: string
}

export interface RapportEvolutionPac {
  date_evol: string
  ouverts_evol: number
  fermes_evol: number
  taux_evol: string
}

export interface RapportPacDetail {
  ref_pac: string
  etat_initial_pac: string
  etat_precedent_pac: string
  etat_actuel_pac: string
  progression_pac: string
  statut_pac: string
}

export interface RapportEcartCritique {
  num_ecart: number
  domaine_ecart: string
  constat_ecart: string
  criticite_ecart: string
  delai_ecart: string
}

export interface RapportPacScDetail {
  ref_pac_sc: string
  taux_pac_sc: string
  etat_pac_sc: string
}

export interface RapportData {
  aerodrome_nom: string
  aerodrome_code: string
  aerodrome_type: string
  aerodrome_categorie_sslia: string
  aerodrome_region: string
  aerodrome_exploitant: string
  date_debut: string
  date_fin: string
  type_surveillance: string
  reference: string
  chef_equipe: string
  equipe_inspecteurs: string
  portee_inspection: string
  niveau_risque: string
  date_signature: string
  toc: string
  resume_executif: string
  contexte: string
  objectifs: string
  information_generale: string
  methodologie: string
  referentiel_evaluation: string
  deroulement_preparation: string
  deroulement_reunion_ouverture: string
  deroulement_visite_site: string
  deroulement_reunion_cloture: string
  resultats_inspection: string
  profil_risque_analyse: string
  nas_analyse: string
  rencontre_exploitant: string
  recommandations_conclusions: string
  annexe_fiche_constatations: string
  equipe_membres: RapportMembreEquipe[]
  pac_examines: number
  pac_en_cours: number
  pac_realises: number
  pac_non_realises: number
  evolution_pac: RapportEvolutionPac[]
  nb_ecarts: number
  pac_initialisation_details: RapportPacDetail[]
  pac_sc_examines: number
  pac_sc_en_cours: number
  pac_sc_realises: number
  pac_sc_non_realises: number
  ecarts_critiques: RapportEcartCritique[]
  pac_sc_details: RapportPacScDetail[]
}

/** Nettoie un fragment de nom de fichier/archive (accents, séparateurs, caractères réservés). */
export function sanitiserNomFichier(valeur?: string | null, repli = 'document'): string {
  const base = String(valeur ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .trim()
  return base || repli
}

function libelleErreur(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

function texte(valeur: string | undefined | null, repli = '—'): string {
  const t = String(valeur ?? '').trim()
  return t || repli
}

function htmlVersTexte(valeur: string | undefined | null): string {
  return String(valeur || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Document normalisé du rapport de surveillance (source unique PDF/Word). */
export function construireRapportSurveillanceDepuisData(data: RapportData): RapportIANormalise {
  const code = data.aerodrome_code || 'SITE'
  const nom = data.aerodrome_nom || ''
  const sections: RapportIANormalise['sections'] = []

  const ajouterParagraphes = (titre: string, source: string | undefined, introSec?: string) => {
    const textePropre = htmlVersTexte(source)
    if (!textePropre && !introSec) return
    const blocs: BlocRapportIA[] = []
    if (introSec) blocs.push({ type: 'paragraphe', texte: introSec })
    if (textePropre) blocs.push({ type: 'paragraphe', texte: textePropre })
    if (blocs.length) sections.push({ titre, blocs })
  }

  const contexte = htmlVersTexte(data.contexte)
  const objectifs = htmlVersTexte(data.objectifs)
  ajouterParagraphes(
    'Contexte et objectifs',
    [contexte, objectifs].filter(Boolean).join('\n\n'),
    `Le présent rapport rend compte de la surveillance ${texte(data.type_surveillance, 'de type non précisé')} réalisée sur l'aérodrome ${code}${nom ? ` — ${nom}` : ''} du ${texte(data.date_debut)} au ${texte(data.date_fin)}.`,
  )

  sections.push({
    titre: 'Information générale',
    blocs: [
      {
        type: 'paragraphe',
        texte: htmlVersTexte(data.information_generale)
          || `Cette section identifie l'aérodrome ${code}${nom ? ` (${nom})` : ''}, son type, sa catégorie SSLIA, sa région et son exploitant. Elle précise également la portée de l'inspection.`,
      },
      {
        type: 'tableau',
        titre: "Fiche de l'aérodrome",
        entetes: ['Rubrique', 'Valeur'],
        lignes: [
          ['Aérodrome', `${code} ${nom}`.trim()],
          ['Type', texte(data.aerodrome_type)],
          ['Région', texte(data.aerodrome_region)],
          ['Exploitant', texte(data.aerodrome_exploitant)],
          ['Catégorie SSLIA', texte(data.aerodrome_categorie_sslia)],
          ['Portée de l’inspection', texte(data.portee_inspection)],
          ['Niveau de risque', texte(data.niveau_risque)],
        ],
      },
    ],
  })

  if (data.equipe_membres?.length) {
    sections.push({
      titre: 'Équipe d’inspection',
      blocs: [
        {
          type: 'paragraphe',
          texte: `L'équipe d'inspection mobilisée pour cette mission comprend ${data.equipe_membres.length} membre(s), sous la coordination de ${texte(data.chef_equipe, 'chef d’équipe non précisé')}. Le tableau ci-dessous précise les noms, fonctions et rôles dans la mission.`,
        },
        {
          type: 'tableau',
          entetes: ['Nom', 'Fonction', 'Rôle'],
          lignes: data.equipe_membres.map(m => [texte(m.nom_membre), texte(m.fonction_membre), texte(m.role_membre)]),
        },
      ],
    })
  }

  const methodologie = htmlVersTexte(data.methodologie)
  const referentiel = htmlVersTexte(data.referentiel_evaluation)
  if (methodologie || referentiel) {
    const blocs: BlocRapportIA[] = [
      { type: 'paragraphe', texte: methodologie || `La méthodologie appliquée combine examen documentaire, entretiens et vérifications sur site afin d'évaluer la conformité réglementaire et le niveau de sécurité de l'aérodrome ${code}.` },
    ]
    if (referentiel) blocs.push({ type: 'paragraphe', texte: referentiel })
    sections.push({ titre: 'Méthodologie et référentiel', blocs })
  }

  const deroulement = [
    ['Préparation', data.deroulement_preparation],
    ["Réunion d'ouverture", data.deroulement_reunion_ouverture],
    ['Vérification sur site', data.deroulement_visite_site],
    ['Réunion de clôture', data.deroulement_reunion_cloture],
  ].map(([label, contenu]) => [label, htmlVersTexte(contenu)] as const).filter(([, c]) => c)
  if (deroulement.length) {
    const blocs: BlocRapportIA[] = [{ type: 'paragraphe', texte: `Le déroulement de la mission est retracé en ${deroulement.length} phase(s) : préparation, réunion d'ouverture, vérification sur site et réunion de clôture.` }]
    for (const [label, contenu] of deroulement) {
      blocs.push({ type: 'sousTitre', texte: label })
      blocs.push({ type: 'paragraphe', texte: contenu })
    }
    sections.push({ titre: 'Déroulement de la mission', blocs })
  }

  const resultats: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: htmlVersTexte(data.resultats_inspection)
        || `Les résultats ci-dessous synthétisent la mise en œuvre des plans d'actions correctives, les écarts critiques et le profil de risque de l'aérodrome ${code}.`,
    },
  ]
  if (data.profil_risque_analyse) resultats.push({ type: 'paragraphe', texte: htmlVersTexte(data.profil_risque_analyse) })
  resultats.push({
    type: 'kpis',
    items: [
      { valeur: String(data.pac_examines ?? 0), libelle: 'PAC examinés', ton: 'primary' },
      { valeur: String(data.pac_realises ?? 0), libelle: 'PAC réalisés', ton: 'success' },
      { valeur: String(data.pac_en_cours ?? 0), libelle: 'PAC en cours', ton: 'warning' },
      { valeur: String(data.pac_non_realises ?? 0), libelle: 'PAC non réalisés', ton: 'danger' },
      { valeur: String(data.nb_ecarts ?? 0), libelle: 'Écarts', ton: 'info' },
    ],
  })
  if (data.evolution_pac?.length) {
    resultats.push({
      type: 'tableau',
      titre: 'Évolution des PAC',
      entetes: ['Date', 'Ouverts', 'Fermés', 'Taux'],
      lignes: data.evolution_pac.map(e => [texte(e.date_evol), String(e.ouverts_evol), String(e.fermes_evol), texte(e.taux_evol)]),
    })
  }
  if (data.pac_initialisation_details?.length) {
    resultats.push({
      type: 'tableau',
      titre: 'Détail des PAC — certification initiale',
      entetes: ['Référence', 'État initial', 'État précédent', 'État actuel', 'Progression', 'Statut'],
      lignes: data.pac_initialisation_details.map(p => [
        texte(p.ref_pac), texte(p.etat_initial_pac), texte(p.etat_precedent_pac), texte(p.etat_actuel_pac), texte(p.progression_pac), texte(p.statut_pac),
      ]),
    })
  }
  if (data.pac_sc_details?.length) {
    resultats.push({
      type: 'tableau',
      titre: 'Détail des PAC — surveillance continue',
      entetes: ['Référence', 'Taux', 'État'],
      lignes: data.pac_sc_details.map(p => [texte(p.ref_pac_sc), texte(p.taux_pac_sc), texte(p.etat_pac_sc)]),
    })
  }
  if (data.ecarts_critiques?.length) {
    resultats.push({
      type: 'tableau',
      titre: 'Écarts critiques',
      entetes: ['N°', 'Domaine', 'Constat', 'Criticité', 'Délai'],
      lignes: data.ecarts_critiques.map(e => [
        String(e.num_ecart), texte(e.domaine_ecart), texte(e.constat_ecart), texte(e.criticite_ecart), texte(e.delai_ecart),
      ]),
    })
  }
  if (data.nas_analyse) resultats.push({ type: 'paragraphe', texte: htmlVersTexte(data.nas_analyse) })
  sections.push({ titre: "Résultats de l'inspection", blocs: resultats })

  ajouterParagraphes('Rencontre avec l’exploitant', data.rencontre_exploitant)
  ajouterParagraphes('Recommandations et conclusions', data.recommandations_conclusions)
  if (data.annexe_fiche_constatations) {
    sections.push({ titre: 'Fiche des constatations', blocs: [{ type: 'paragraphe', texte: htmlVersTexte(data.annexe_fiche_constatations) }] })
  }

  return {
    meta: {
      titre: `RAPPORT DE SURVEILLANCE — ${code}${nom ? ` ${nom}` : ''}`.toUpperCase(),
      sousTitre: `${texte(data.type_surveillance, 'Surveillance')} • ${texte(data.date_debut)} au ${texte(data.date_fin)}${data.portee_inspection ? ` • Portée : ${data.portee_inspection}` : ''}`,
      reference: data.reference || `ANACIM/DNAA/${code}/SC`,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Surveillance',
      aerodrome: `${code}${nom ? ` — ${nom}` : ''}`,
      ...(data.chef_equipe ? { redacteur: data.chef_equipe } : {}),
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume: [
      {
        type: 'paragraphe',
        texte: htmlVersTexte(data.resume_executif)
          || `Le rapport présente les résultats de la surveillance ${texte(data.type_surveillance, '')} de l'aérodrome ${code} du ${texte(data.date_debut)} au ${texte(data.date_fin)}. ${data.pac_examines ?? 0} PAC ont été examinés (${data.pac_realises ?? 0} réalisés, ${data.pac_en_cours ?? 0} en cours, ${data.pac_non_realises ?? 0} non réalisés) et ${data.nb_ecarts ?? 0} écart(s) sont recensés.`,
      },
      {
        type: 'kpis',
        items: [
          { valeur: String(data.pac_examines ?? 0), libelle: 'PAC examinés', ton: 'primary' },
          { valeur: String(data.pac_realises ?? 0), libelle: 'PAC réalisés', ton: 'success' },
          { valeur: String(data.nb_ecarts ?? 0), libelle: 'Écarts', ton: 'danger' },
          { valeur: texte(data.niveau_risque, '—'), libelle: 'Niveau de risque', ton: 'warning' },
        ],
      },
    ],
    sections,
    annexes: [],
  }
}

export async function generateRapportDOCX(data: RapportData): Promise<Blob> {
  try {
    return await rendreRapportWord(construireRapportSurveillanceDepuisData(data))
  } catch (err) {
    throw new Error(`Génération DOCX impossible : ${libelleErreur(err)}`)
  }
}

export async function exportRapportDOCX(data: RapportData, filename?: string): Promise<void> {
  const blob = await generateRapportDOCX(data)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || `Rapport_${data.aerodrome_code || 'rapport'}.docx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** Export multi-fichiers DOCX : un fichier par domaine + rapport principal. */
export async function exportRapportDOCXByDomaine(
  rapportBlob: Blob,
  domaines: DomaineChecklist[],
  meta: { aerodrome: string; code: string; reference: string },
): Promise<void> {
  const JSZip = (await import('jszip')).default
  const { generateChecklistDOCX } = await import('./documentTemplater')
  const zip = new JSZip()
  const aerodromeSain = sanitiserNomFichier(meta.aerodrome, 'aerodrome')
  const referenceSaine = sanitiserNomFichier(meta.reference, 'reference')
  try {
    zip.file(`Rapport_${aerodromeSain}_${referenceSaine}.docx`, rapportBlob)
    for (const domaine of domaines) {
      const safeName = sanitiserNomFichier(domaine.nom, 'domaine')
      const docxBlob = await generateChecklistDOCX([domaine], {
        titre: `${meta.aerodrome} — ${domaine.nom}`,
        code: `${meta.code}_${safeName}`,
        portee: [domaine.nom],
        aerodrome: meta.aerodrome,
      })
      zip.file(`Checklist_${safeName}.docx`, docxBlob)
    }
    const blob = await zip.generateAsync({ type: 'blob' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Dossier_${aerodromeSain}_${referenceSaine}.zip`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  } catch (err) {
    throw new Error(`Génération de l'archive DOCX impossible : ${libelleErreur(err)}`)
  }
}

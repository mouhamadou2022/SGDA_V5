// lib/services/rapportSurveillancePdf.ts
// Rapport de surveillance PDF — construit comme document normalisé et rendu par
// le MOTEUR PARTAGÉ des rapports ANACIM (source unique : page de garde,
// sommaire, résumé exécutif, en-tête ANACIM, logo, typographie 14/13/12 et
// pagination, identiques au PDF Word et aux rapports IA).

'use client'

import { infosNiveauEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'
import {
  construireMetadonneesRapportSurveillance,
  lireSectionsPersonnalisees,
  lireTitresSections,
  REFERENTIEL_SURVEILLANCE_DEFAUT,
} from '@/lib/documents/socle'
import { htmlRicheVersBlocs } from '@/lib/documents/socle/texteRiche'
import { construireIndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs'
import {
  rendreRapportPdf,
  rendreRapportWord,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

export interface RapportSurveillanceData {
  surveillance: any
  aerodrome?: any
  profil?: any
  /** checklistItems[surveillanceId] */
  items: any[]
  /** Écarts liés à la surveillance */
  ecarts: any[]
  utilisateurs: any[]
  /** Experts externes (phase 3 certification) : participent et signent le rapport. */
  expertsExternes?: Array<{ id: string; nom: string; specialite?: string; organisme?: string }>
  sections?: any
  pageGardeFields?: Record<string, string>
  dgNom?: string
  reference: string
}

export const REFERENTIEL_DEFAUT = REFERENTIEL_SURVEILLANCE_DEFAUT

const DEFAUT_SECTIONS = {
  resume: '',
  introduction: '',
  methodologie: '',
  equipe: '',
  deroulement: { preparation: '', reunionOuverture: '', verificationSite: '', reunionCloture: '' },
  preoccupations: '',
  recommandations: '',
  conclusion: '',
  resultsIntro: '',
  resultsAnalysis: '',
}

function blocsSection(html: unknown, repli?: string): BlocRapportIA[] {
  const blocs = htmlRicheVersBlocs(typeof html === 'string' ? html : '')
  if (blocs.length > 0) return blocs
  const texte = (repli || '').trim()
  return texte ? [{ type: 'paragraphe', texte }] : []
}

function libelleNiveauEcart(e: any, evaluationSgs: any): string {
  return infosNiveauEcart(e, { evaluation: evaluationSgs }).label
}

/**
 * Retire un éventuel numéro de section saisi dans le titre éditable
 * (« 2. Introduction » -> « Introduction ») : le moteur PDF/Word ajoute
 * lui-même la numérotation séquentielle pour éviter toute duplication.
 */
function sansNumeroTitre(titre: string): string {
  const nettoye = titre.replace(/^\s*\d+(?:\.\d+)*[.)]?\s+/, '').trim()
  return nettoye || titre
}

/** Document normalisé du rapport de surveillance (source unique PDF/Word). */
export function construireRapportSurveillance(data: RapportSurveillanceData): RapportIANormalise {
  const { surveillance, aerodrome, profil, items, ecarts, utilisateurs, expertsExternes = [], dgNom, reference } = data
  const sections = {
    ...DEFAUT_SECTIONS,
    ...(data.sections || {}),
    deroulement: { ...DEFAUT_SECTIONS.deroulement, ...(data.sections?.deroulement || {}) },
  }
  const pageGardeFields = data.pageGardeFields || {}
  const evaluationSgs = surveillance?.sgs_evaluation_prepa ?? null
  const indicateurs = construireIndicateursRapportSurveillance({ profil, items, ecarts, evaluationSgs })
  const metadonnees = construireMetadonneesRapportSurveillance({
    sections: sections as never,
    pageGardeFields,
    surveillance,
    aerodrome,
    reference,
    dgNom,
  })
  const codeAero = String(aerodrome?.code_oaci || metadonnees.codeOaci || 'SITE')
  const nomAero = String(aerodrome?.nom || '')
  const dateDebut = String(surveillance?.date_debut || '')
  const dateFin = String(surveillance?.date_fin || '')
  const titresSections = lireTitresSections(sections)
  const titreSection = (cle: string, repli: string) => titresSections[cle]?.trim() || repli
  const titreRacine = (cle: string, repli: string) => sansNumeroTitre(titreSection(cle, repli))

  const resume: BlocRapportIA[] = []
  resume.push(...blocsSection(
    sections.resume,
    `Le présent rapport rend compte de la surveillance réalisée sur l'aérodrome ${codeAero}${nomAero ? ` — ${nomAero}` : ''} du ${dateDebut || '—'} au ${dateFin || '—'}. La checklist comporte ${indicateurs.checklist.total} point(s) pour un taux de conformité de ${indicateurs.checklist.taux} % et ${indicateurs.ecarts.total} écart(s) ont été identifiés.`,
  ))
  resume.push({
    type: 'kpis',
    items: [
      { valeur: indicateurs.scoreGlobal != null ? `${indicateurs.scoreGlobal}/100` : '—', libelle: 'Score de risque', ton: 'primary' },
      { valeur: `${indicateurs.checklist.taux} %`, libelle: 'Taux de conformité', ton: 'success' },
      { valeur: String(indicateurs.ecarts.total), libelle: 'Écarts identifiés', ton: 'danger' },
      { valeur: String(indicateurs.ecarts.critiques), libelle: 'Écarts critiques', ton: 'warning' },
    ],
  })

  const out: RapportIANormalise['sections'] = []

  // 2. Introduction et contexte
  const introBlocs = blocsSection(sections.introduction, `La surveillance ${surveillance?.type || ''} de l'aérodrome ${codeAero}${nomAero ? ` (${nomAero})` : ''} s'est déroulée du ${dateDebut || '—'} au ${dateFin || '—'}. Le référentiel appliqué est : ${metadonnees.referentiel}.`)
  if (introBlocs.length === 0) introBlocs.push({ type: 'paragraphe', texte: `La surveillance de l'aérodrome ${codeAero} s'est déroulée du ${dateDebut || '—'} au ${dateFin || '—'}.` })
  out.push({ titre: titreRacine('introduction', 'Introduction et contexte'), blocs: introBlocs })

  // 3. Méthodologie
  out.push({
    titre: titreRacine('methodologie', 'Méthodologie'),
    blocs: blocsSection(sections.methodologie, `La surveillance a été conduite selon une approche structurée combinant examen documentaire, entretiens, vérifications sur site et restitution, conformément au référentiel ${metadonnees.referentiel}.`),
  })

  // 4. Équipe d'inspection
  const membresIds = [...new Set([
    ...(surveillance?.chef_id ? [surveillance.chef_id] : []),
    ...(Array.isArray(surveillance?.equipe_ids) ? surveillance.equipe_ids : []),
  ])]
  const membres = (utilisateurs || []).filter((u: any) => membresIds.includes(u?.id) && u?.type_inspecteur !== 'expert_externe')
  if (membres.length > 0 || expertsExternes.length > 0) {
    const lignesEquipe: string[][] = [
      ...membres.map((u: any) => [
        `${u.prenom || ''} ${u.nom || ''}`.trim(),
        String(u.fonction || u.poste || u.role || '—'),
        u.id === surveillance?.chef_id ? "Chef d'équipe" : 'Membre',
      ]),
      ...expertsExternes.map(e => [
        e.nom,
        [e.specialite, e.organisme].filter(Boolean).join(' — ') || 'Expert externe',
        'Expert externe',
      ]),
    ]
    out.push({
      titre: titreRacine('equipe', "Équipe d'inspection"),
      blocs: [
        ...blocsSection(
          sections.equipe,
          `L'équipe d'inspection mobilisée pour cette mission comprend ${membres.length + expertsExternes.length} membre(s), dont ${expertsExternes.length} expert(s) externe(s). Le tableau ci-dessous précise les noms, fonctions et rôles dans la mission.`,
        ),
        {
          type: 'tableau',
          entetes: ['Nom', 'Fonction', 'Rôle dans la mission'],
          lignes: lignesEquipe,
        },
      ],
    })
  }

  // 5. Déroulement
  const phases: Array<[string, string]> = [
    [titreSection('preparation', 'Préparation'), sections.deroulement.preparation],
    [titreSection('reunionOuverture', "Réunion d'ouverture"), sections.deroulement.reunionOuverture],
    [titreSection('verificationSite', 'Vérification sur site'), sections.deroulement.verificationSite],
    [titreSection('reunionCloture', 'Réunion de clôture'), sections.deroulement.reunionCloture],
  ]
  const phasesRenseignees = phases
    .map(([titre, html]) => ({ titre, blocs: blocsSection(html) }))
    .filter(({ blocs }) => blocs.length > 0)
  if (phasesRenseignees.length > 0) {
    const blocs: BlocRapportIA[] = [
      { type: 'paragraphe', texte: `Le déroulement de la surveillance est retracé ci-dessous à travers ses différentes phases, de la préparation à la réunion de clôture.` },
    ]
    for (const { titre, blocs: blocsPhase } of phasesRenseignees) {
      blocs.push({ type: 'sousTitre', texte: titre })
      blocs.push(...blocsPhase)
    }
    out.push({ titre: titreRacine('deroulement', 'Déroulement de la surveillance'), blocs })
  }

  // 6. Résultats de l'inspection
  const resultatsBlocs: BlocRapportIA[] = []
  const blocsResultsIntro = blocsSection(sections.resultsIntro, `Les résultats de l'inspection portent sur le profil de risque du site, la checklist de surveillance et les écarts constatés.`)
  resultatsBlocs.push({ type: 'sousTitre', texte: titreSection('resultsIntro', 'Introduction') })
  resultatsBlocs.push(...blocsResultsIntro)
  resultatsBlocs.push({ type: 'sousTitre', texte: 'Profil de risque' })
  resultatsBlocs.push({
    type: 'paragraphe',
    texte: `Le profil de risque du site affiche un score global de ${indicateurs.scoreGlobal ?? '—'}/100 (niveau ${indicateurs.niveau || '—'}, tendance ${indicateurs.libelleTendance || 'stable'}). Les dimensions C1 à C5 ci-dessous en détaillent les composantes.`,
  })
  resultatsBlocs.push({
    type: 'tableau',
    entetes: ['Critère', 'Valeur /100'],
    lignes: indicateurs.criteres.map(c => [c.label, c.libelle]),
    note: 'Source : profil de risque SGDA.',
  })
  resultatsBlocs.push({ type: 'sousTitre', texte: 'Répartition des points de checklist' })
  resultatsBlocs.push({
    type: 'paragraphe',
    texte: `La checklist comporte ${indicateurs.checklist.total} point(s) : ${indicateurs.checklist.sa} satisfaisant(s), ${indicateurs.checklist.ns} non satisfaisant(s), ${indicateurs.checklist.nv} non vérifié(s) et ${indicateurs.checklist.na} non applicable(s), soit un taux de conformité de ${indicateurs.checklist.taux} %.`,
  })
  resultatsBlocs.push({
    type: 'graphique',
    items: [
      { libelle: 'Satisfaisant', valeur: indicateurs.checklist.sa, ton: 'success' },
      { libelle: 'Non satisfaisant', valeur: indicateurs.checklist.ns, ton: 'danger' },
      { libelle: 'Non vérifié', valeur: indicateurs.checklist.nv, ton: 'warning' },
      { libelle: 'Non applicable', valeur: indicateurs.checklist.na, ton: 'info' },
    ],
  })
  if (indicateurs.domainesChecklist.length > 0) {
    resultatsBlocs.push({
      type: 'tableau',
      titre: 'Détail par domaine',
      entetes: ['Domaine', 'Total', 'SA', 'NS', 'NV', 'NA', 'Taux'],
      lignes: indicateurs.domainesChecklist.map(d => [
        d.domaine, String(d.total), String(d.sa), String(d.ns), String(d.nv), String(d.na), `${d.taux} %`,
      ]),
    })
  }
  resultatsBlocs.push({ type: 'sousTitre', texte: 'Écarts par niveau' })
  resultatsBlocs.push({
    type: 'paragraphe',
    texte: `${indicateurs.ecarts.total} écart(s) ont été identifiés lors de la surveillance, dont ${indicateurs.ecarts.critiques} critique(s). Leur répartition par niveau et par statut ci-dessous permet de cibler les priorités de traitement.`,
  })
  if (indicateurs.ecarts.parNiveau.length > 0) {
    resultatsBlocs.push({
      type: 'graphique',
      titre: 'Écarts par niveau',
      items: indicateurs.ecarts.parNiveau.map(r => ({ libelle: r.label, valeur: r.count, affichage: `${r.count} (${r.pourcentage} %)` })),
    })
  }
  const blocsResultsAnalysis = blocsSection(sections.resultsAnalysis)
  if (blocsResultsAnalysis.length > 0) {
    resultatsBlocs.push({ type: 'sousTitre', texte: titreSection('resultsAnalysis', 'Analyse approfondie') })
    resultatsBlocs.push(...blocsResultsAnalysis)
  }
  out.push({ titre: titreRacine('resultats', "Résultats de l'inspection"), blocs: resultatsBlocs })

  // 7. Préoccupations de sécurité
  out.push({
    titre: titreRacine('preoccupations', 'Préoccupations de sécurité'),
    blocs: blocsSection(sections.preoccupations, 'Aucune préoccupation majeure de sécurité n’a été identifiée au-delà des écarts mentionnés.'),
  })

  // 8. Non-conformités identifiées
  if (indicateurs.ecarts.total > 0) {
    const ncBlocs: BlocRapportIA[] = [
      {
        type: 'paragraphe',
        texte: `Les ${indicateurs.ecarts.total} écart(s) identifié(s) se répartissent selon leur niveau de risque, leur statut de traitement et leur domaine technique. Ces éléments constituent la base du plan d'actions correctives à mettre en œuvre par l'exploitant.`,
      },
    ]
    if (indicateurs.ecarts.parStatut.length > 0) {
      ncBlocs.push({
        type: 'tableau',
        titre: 'Répartition par statut',
        entetes: ['Statut', 'Nombre'],
        lignes: indicateurs.ecarts.parStatut.map(r => [r.label, String(r.count)]),
      })
    }
    if (indicateurs.ecarts.parDomaine.length > 0) {
      ncBlocs.push({
        type: 'tableau',
        titre: 'Répartition par domaine',
        entetes: ['Domaine', 'Nombre'],
        lignes: indicateurs.ecarts.parDomaine.map(r => [r.label, String(r.count)]),
      })
    }
    out.push({ titre: titreRacine('nonConformites', 'Non-conformités identifiées'), blocs: ncBlocs })
  }

  // 9. Recommandations
  out.push({
    titre: titreRacine('recommandations', 'Recommandations'),
    blocs: blocsSection(sections.recommandations, `L'exploitant est invité à traiter en priorité les écarts critiques, à soumettre les plans d'actions correctives et à fournir les preuves attendues dans les délais prescrits.`),
  })

  // 10. Conclusion
  out.push({
    titre: titreRacine('conclusion', 'Conclusion'),
    blocs: blocsSection(sections.conclusion, `Au regard des résultats de la surveillance, l'exploitant doit maintenir ses efforts de conformité et mettre en œuvre les actions correctives nécessaires.`),
  })

  // Sections libres ajoutées par l'inspecteur (hors annexes générées)
  for (const personnalisee of lireSectionsPersonnalisees(sections)) {
    const blocs = blocsSection(personnalisee.contenu)
    if (blocs.length > 0) {
      out.push({
        titre: sansNumeroTitre(personnalisee.titre.trim() || 'Section'),
        blocs,
      })
    }
  }

  // 11-12. Annexes / signatures
  const annexes: RapportIANormalise['annexes'] = []
  if (ecarts.length > 0) {
    annexes.push({
      titre: 'Écarts constatés',
      blocs: [
        {
          type: 'paragraphe',
          texte: `Le tableau ci-dessous récapitule les ${ecarts.length} écart(s) constaté(s) lors de la surveillance, avec leur référence, leur domaine, leur niveau de risque et leur statut de traitement.`,
        },
        {
          type: 'tableau',
          entetes: ['Référence', 'Domaine', 'Libellé', 'Niveau', 'Statut'],
          lignes: ecarts.map(e => [
            String(e.reference || '—'),
            String(e.domaine || '—'),
            String(e.libelle || '').replace(/\s+/g, ' ').slice(0, 180),
            libelleNiveauEcart(e, evaluationSgs),
            libelleStatutEcart(e.statut),
          ]),
        },
      ],
    })
  }
  if (membres.length > 0 || expertsExternes.length > 0) {
    annexes.push({
      titre: 'Signatures des inspecteurs et experts externes',
      blocs: [
        {
          type: 'signatures',
          items: [
            ...membres.map((u: any) => ({
              nom: `${u.prenom || ''} ${u.nom || ''}`.trim(),
              fonction: String(u.fonction || u.poste || u.role || 'Inspecteur'),
            })),
            ...expertsExternes.map(e => ({
              nom: e.nom,
              fonction: [e.specialite, e.organisme].filter(Boolean).join(' — ') || 'Expert externe',
            })),
          ],
        },
      ],
    })
  }

  return {
    meta: {
      titre: metadonnees.titre,
      sousTitre: metadonnees.sousTitre,
      reference: metadonnees.reference,
      date: metadonnees.dateInspection,
      module: 'Surveillance',
      aerodrome: metadonnees.sousTitre,
      confidentialite: metadonnees.confidentialite,
      titreResume: sansNumeroTitre(titreSection('resume', 'Résumé exécutif')),
      referentiel: metadonnees.referentiel,
      ...(metadonnees.ministere ? { ministere: metadonnees.ministere } : {}),
      ...(metadonnees.direction ? { direction: metadonnees.direction } : {}),
      ...(metadonnees.mandataire ? { mandataire: metadonnees.mandataire } : {}),
      ...(metadonnees.fonctionMandataire ? { fonctionMandataire: metadonnees.fonctionMandataire } : {}),
    },
    resume,
    sections: out,
    annexes,
  }
}

export async function batirRapportSurveillancePdf(data: RapportSurveillanceData): Promise<Blob> {
  return rendreRapportPdf(construireRapportSurveillance(data))
}

export async function batirRapportSurveillanceWord(data: RapportSurveillanceData): Promise<Blob> {
  return rendreRapportWord(construireRapportSurveillance(data))
}

// lib/services/ficheBriefingPDF.ts
// Fiche de briefing pré-mission — construite comme document normalisé et rendue
// par le MOTEUR PARTAGÉ des rapports ANACIM (même charte, garde, sommaire,
// en-tête, logo et pagination que tous les autres rapports).

'use client'

import { downloadBlob } from '@/lib/pdfGenerator'
import { textePdf } from '@/lib/pdfText'
import type { FicheBriefing } from '@/lib/store'
import {
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  graphiqueAnneau,
  graphiqueBarres,
  graphiqueJauge,
  graphiqueLigne,
  graphiqueRadar,
  rendreRapportPdf,
  tonNiveauMoteur,
  tonScoreMoteur,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'
import { libelleNiveauRisqueEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'

export { textePdf }

export interface FicheBriefingPDFInput {
  fiche: FicheBriefing
  planning?: {
    date_debut?: string
    date_fin?: string
    annee_cible?: number
    priorite?: string
    statut?: string
    declencheur?: string
  }
  aerodrome?: {
    code_oaci?: string
    nom?: string
    type_entite?: string
  }
  redacteur?: string
}

function prioriteLabel(p?: string): string {
  switch (p) {
    case 'critique': return 'Critique'
    case 'haute': return 'Haute'
    case 'moyenne': return 'Moyenne'
    case 'basse': return 'Basse'
    default: return '—'
  }
}

function statutLabel(s?: string): string {
  switch (s) {
    case 'planifiee': return 'Planifiée'
    case 'en_cours': return 'En cours'
    case 'realisee': return 'Réalisée'
    case 'annulee': return 'Annulée'
    case 'en_retard': return 'En retard'
    default: return s || '—'
  }
}

function declencheurLabel(d?: string): string {
  switch (d) {
    case 'automatique': return 'Automatique'
    case 'manuel': return 'Manuel'
    case 'renouvellement': return 'Renouvellement certification'
    case 'evenement': return 'Suite événement'
    case 'demande_dg': return 'Demande DG'
    default: return d || '—'
  }
}

function dateFr(valeur?: string): string {
  if (!valeur) return '—'
  const d = new Date(valeur)
  return Number.isNaN(d.getTime()) ? valeur : d.toLocaleDateString('fr-FR')
}

export function buildFicheBriefingFilename(aerodromeCode?: string): string {
  const base = aerodromeCode?.trim().replace(/\s+/g, '_') || 'aerodrome'
  const today = new Date().toISOString().slice(0, 10)
  return `fiche_briefing_${base}_${today}.pdf`
}

/**
 * Normalise le type de mission pour le gabarit « mission de surveillance X »
 * (évite « mission de surveillance Surveillance de maintien »).
 */
export function normaliserTypeMission(typeMission?: string): string {
  const t = (typeMission || '').trim()
  if (!t) return 'non précisé'
  return t.replace(/^surveillance\s+/i, '').trim() || 'non précisé'
}

/** Document normalisé de la fiche de briefing (partagé PDF/Word). */
export function construireRapportBriefing(data: FicheBriefingPDFInput): RapportIANormalise {
  const fiche = data.fiche
  const aerodrome = data.aerodrome
  const codeAero = aerodrome?.code_oaci || fiche.aerodrome || 'AÉRODROME'
  const nomAero = aerodrome?.nom || fiche.aerodrome || ''
  const typeMission = normaliserTypeMission(fiche.type_mission)
  const dateGenere = dateFr(fiche.genere_le || new Date().toISOString())
  const synthese = (fiche.synthese || '').trim()

  const resume: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Fiche de briefing établie pour la mission de surveillance ${typeMission} de l'aérodrome ${codeAero}${nomAero ? ` (${nomAero})` : ''}, couvrant la période ${fiche.periode || '—'}. Elle consolide le profil de risque, l'historique des surveillances, les écarts actifs et les plans d'actions correctives du site.${synthese ? ` ${synthese}` : ''}`,
    },
    {
      type: 'kpis',
      items: [
        { valeur: (fiche.reference || '—').slice(0, 24), libelle: 'Référence', ton: 'primary' },
        { valeur: `${fiche.confiance ?? 0}%`, libelle: 'Confiance IA', ton: (fiche.confiance ?? 0) >= 70 ? 'success' : (fiche.confiance ?? 0) >= 40 ? 'warning' : 'danger' },
        { valeur: String(fiche.objectifs?.length || 0), libelle: 'Objectifs', ton: 'info' },
        { valeur: String(fiche.portee?.length || 0), libelle: 'Domaines', ton: 'warning' },
      ],
    },
  ]
  if (fiche.points_attention?.length) {
    resume.push({ type: 'encadre', titre: "Points d'attention prioritaires", texte: fiche.points_attention.slice(0, 4).join(' '), ton: 'warning' })
  }

  const sections = [] as RapportIANormalise['sections']

  // 1. Synthèse et identité de la mission
  const identite: BlocRapportIA[] = []
  if (synthese) identite.push({ type: 'paragraphe', texte: synthese })
  identite.push({
    type: 'tableau',
    titre: 'Identité de la mission',
    entetes: ['Rubrique', 'Valeur'],
    lignes: [
      ['Type de mission', fiche.type_mission || '—'],
      ['Aérodrome', `${codeAero}${nomAero ? ` — ${nomAero}` : ''}`],
      ['Période', fiche.periode || '—'],
      ['Référence planning', fiche.reference || '—'],
      ['Date de génération', dateGenere],
      ['Priorité', prioriteLabel(data.planning?.priorite)],
      ['Statut du planning', statutLabel(data.planning?.statut)],
      ['Déclencheur', declencheurLabel(data.planning?.declencheur)],
      ...(data.redacteur ? [['Rédacteur', data.redacteur] as [string, string]] : []),
    ],
  })
  if (identite.filter(b => b.type === 'paragraphe').join('').length < 120) {
    identite.unshift({
      type: 'paragraphe',
      texte: `Cette fiche prépare la mission de surveillance ${typeMission} sur l'aérodrome ${codeAero}. Elle récapitule l'identité de la mission, le profil de risque du site, les objectifs, la portée, l'équipe, les points d'attention et les preuves à vérifier avant le départ sur site.`,
    })
  }
  sections.push({ titre: 'Synthèse et identité de la mission', blocs: identite })

  // 2. Profil de risque
  if (fiche.contexte_profil) {
    const cp = fiche.contexte_profil
    const criteresBriefing: Array<[string, number]> = ([
      ['C1 — Maturité SGS', cp.c1],
      ['C2 — Efficacité PAC', cp.c2],
      ['C3 — Conformité', cp.c3],
      ['C4 — Charge critique', cp.c4],
      ['C5 — Résilience', cp.c5],
    ] as Array<[string, number]>).filter(c => Number.isFinite(Number(c[1])))
    const graphiquesProfilBriefing = compacterGraphiques([
      Number.isFinite(Number(cp.score_global))
        ? graphiqueJauge('Score global de risque du site', {
            valeur: Number(cp.score_global),
            max: 100,
            libelle: `Niveau ${cp.niveau} — tendance ${cp.tendance}`,
            affichage: `${cp.score_global}/100`,
            ton: tonScoreMoteur(Number(cp.score_global)),
            note: 'Source : profil de risque SGDA.',
          })
        : null,
      criteresBriefing.length >= 3
        ? graphiqueRadar(
            'Profil multicritère C1–C5',
            criteresBriefing.map(c => ({
              libelle: c[0],
              valeur: Number(c[1]),
              affichage: `${c[1]}/100`,
              ton: tonScoreMoteur(Number(c[1])),
            })),
            { max: 100, note: 'Source : profil de risque SGDA (plus élevé = plus favorable).' },
          )
        : null,
    ], 2)
    sections.push({
      titre: 'Profil de risque',
      blocs: [
        {
          type: 'paragraphe',
          texte: `Le profil de risque du site affiche un score global de ${cp.score_global}/100 (niveau ${cp.niveau}, tendance ${cp.tendance}). Les dimensions C1 à C5 détaillées ci-dessous permettent d'orienter les vérifications vers les critères les plus fragiles.`,
        },
        {
          type: 'tableau',
          titre: 'Dimensions du profil de risque',
          entetes: ['Indicateur', 'Valeur /100'],
          lignes: [
            ['Score global', `${cp.score_global}`],
            ['Niveau de risque', `${cp.niveau}`],
            ['Tendance', `${cp.tendance}`],
            ['C1 — Maturité SGS', `${cp.c1}`],
            ['C2 — Efficacité PAC', `${cp.c2}`],
            ['C3 — Conformité', `${cp.c3}`],
            ['C4 — Charge critique', `${cp.c4}`],
            ['C5 — Résilience', `${cp.c5}`],
          ],
          note: 'Source : profil de risque SGDA.',
        },
        ...graphiquesProfilBriefing,
      ],
    })
  }

  // 3. Objectifs, portée et équipe
  const cadrageBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `La mission vise les objectifs définis pour la surveillance ${typeMission} de ${codeAero}. La portée couvre ${fiche.portee?.length ? fiche.portee.join(', ') : 'les domaines de la surveillance'} et l'équipe mobilisée est composée de ${fiche.equipe?.length ? `${fiche.equipe.length} membre(s)` : 'membres à désigner'}.`,
    },
  ]
  if (fiche.objectifs?.length) {
    cadrageBlocs.push({ type: 'sousTitre', texte: 'Objectifs de la mission' })
    cadrageBlocs.push({ type: 'puces', items: fiche.objectifs })
  }
  if (fiche.portee?.length) {
    cadrageBlocs.push({ type: 'sousTitre', texte: 'Portée de la surveillance' })
    cadrageBlocs.push({ type: 'puces', items: fiche.portee })
  }
  if (fiche.equipe?.length) {
    cadrageBlocs.push({ type: 'sousTitre', texte: 'Équipe de surveillance' })
    cadrageBlocs.push({
      type: 'tableau',
      entetes: ['Rôle', 'Nom'],
      lignes: fiche.equipe.map((n, idx) => [idx === 0 ? "Chef d'équipe" : `Inspecteur ${idx}`, n]),
    })
  }
  sections.push({ titre: 'Objectifs, portée et équipe', blocs: cadrageBlocs })

  // 4. Points d'attention et preuves à vérifier
  const vigilanceBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: "Les points d'attention et les preuves à vérifier ci-dessous orientent les vérifications documentaires et de terrain. Ils sont issus des données consolidées du site et de l'historique des écarts.",
    },
  ]
  if (fiche.points_attention?.length) {
    vigilanceBlocs.push({ type: 'sousTitre', texte: "Points d'attention" })
    vigilanceBlocs.push({ type: 'puces', items: fiche.points_attention })
  }
  if (fiche.preuves_a_verifier?.length) {
    vigilanceBlocs.push({ type: 'sousTitre', texte: 'Preuves à vérifier' })
    vigilanceBlocs.push({ type: 'puces', items: fiche.preuves_a_verifier })
  }
  if (fiche.points_attention?.length || fiche.preuves_a_verifier?.length) {
    sections.push({ titre: "Points d'attention et preuves", blocs: vigilanceBlocs })
  }

  // 5. Contexte du site (historique, écarts, événements)
  if (fiche.contexte_historique?.length || fiche.contexte_ecarts?.length || fiche.contexte_evenements?.length) {
    const contexteBlocs: BlocRapportIA[] = [
      {
        type: 'paragraphe',
        texte: `Le contexte du site ${codeAero} est retracé à partir de l'historique des surveillances, des écarts actifs et PAC ainsi que des événements de sécurité récents. Ces éléments éclairent les vérifications prioritaires à conduire sur place.`,
      },
    ]
    if (fiche.contexte_historique?.length) {
      contexteBlocs.push({ type: 'sousTitre', texte: 'Historique des surveillances' })
      contexteBlocs.push({
        type: 'tableau',
        entetes: ['Type', 'Date', 'Statut', 'Score'],
        lignes: fiche.contexte_historique.map(s => [
          s.type || '—', dateFr(s.date), s.statut || '—', s.score_global != null ? `${s.score_global}/100` : '—',
        ]),
      })
    }
    if (fiche.contexte_ecarts?.length) {
      contexteBlocs.push({ type: 'sousTitre', texte: 'Écarts actifs et PAC' })
      contexteBlocs.push({
        type: 'tableau',
        entetes: ['Référence', 'Libellé', 'Niveau', 'Statut', 'PAC'],
        lignes: fiche.contexte_ecarts.map(e => [
          e.reference || '—',
          String(e.libelle || '').slice(0, 120),
          libelleNiveauRisqueEcart({ niveau_risque: e.niveau_risque } as never),
          libelleStatutEcart(e.statut as never),
          e.pac ? 'Oui' : 'Non',
        ]),
      })
    }
    if (fiche.contexte_evenements?.length) {
      contexteBlocs.push({ type: 'sousTitre', texte: 'Événements de sécurité récents' })
      contexteBlocs.push({
        type: 'tableau',
        entetes: ['Date', 'Type', 'Gravité', 'Description'],
        lignes: fiche.contexte_evenements.map(ev => [
          dateFr(ev.date), ev.type || '—', ev.gravite || '—', String(ev.description || '').slice(0, 140),
        ]),
      })
    }
    const compterBriefing = (valeurs: string[]) => {
      const map = new Map<string, number>()
      for (const v of valeurs) map.set(v || '—', (map.get(v || '—') || 0) + 1)
      return [...map.entries()].map(([libelle, valeur]) => ({ libelle, valeur })).sort((a, b) => b.valeur - a.valeur)
    }
    const ecartsBriefing = fiche.contexte_ecarts || []
    const evtsBriefing = fiche.contexte_evenements || []
    const histBriefing = (fiche.contexte_historique || [])
      .filter(h => h.score_global != null && Number.isFinite(Number(h.score_global)))
    const ecartsNiveauBriefing = compterBriefing(
      ecartsBriefing.map(e => libelleNiveauRisqueEcart({ niveau_risque: e.niveau_risque } as never)),
    )
    const evtsGraviteBriefing = compterBriefing(evtsBriefing.map(ev => ev.gravite || '—'))
    const graphiquesContexteBriefing = compacterGraphiques([
      ecartsBriefing.length > 0 && ecartsNiveauBriefing.length > 0
        ? graphiqueAnneau(
            'Écarts actifs par niveau de risque',
            ecartsNiveauBriefing.map(x => ({
              libelle: x.libelle,
              valeur: x.valeur,
              affichage: `${x.valeur} (${Math.round((x.valeur / Math.max(1, ecartsBriefing.length)) * 100)} %)`,
              ton: tonNiveauMoteur(x.libelle),
            })),
            {
              centre: { valeur: String(ecartsBriefing.length), libelle: 'Écarts actifs' },
              max: ecartsBriefing.length,
              note: 'Source : écarts actifs SGDA du site.',
            },
          )
        : null,
      ecartsBriefing.length > 0
        ? graphiqueBarres(
            'Écarts actifs par statut',
            compterBriefing(ecartsBriefing.map(e => libelleStatutEcart(e.statut as never))).map(x => ({
              libelle: x.libelle,
              valeur: x.valeur,
              affichage: `${x.valeur} écart(s)`,
              ton: 'warning' as const,
            })),
            { note: 'Source : écarts actifs SGDA du site.' },
          )
        : null,
      evtsBriefing.length > 0 && evtsGraviteBriefing.length > 0
        ? graphiqueBarres(
            'Événements récents par gravité',
            evtsGraviteBriefing.map(x => ({
              libelle: x.libelle,
              valeur: x.valeur,
              affichage: `${x.valeur} événement(s)`,
              ton: tonNiveauMoteur(x.libelle),
            })),
            { note: 'Source : événements de sécurité SGDA du site.' },
          )
        : null,
      histBriefing.length >= 2
        ? graphiqueLigne(
            'Évolution des scores des surveillances précédentes',
            histBriefing
              .slice()
              .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
              .map(h => ({
                libelle: dateFr(h.date),
                valeur: Number(h.score_global),
                affichage: `${h.score_global}/100`,
                ton: tonScoreMoteur(Number(h.score_global)),
              })),
            {
              max: 100,
              ton: tonScoreMoteur(Number(histBriefing[histBriefing.length - 1].score_global)),
              note: 'Source : historique des surveillances SGDA du site.',
            },
          )
        : null,
    ], 4)
    if (graphiquesContexteBriefing.length > 0) {
      contexteBlocs.push({
        type: 'paragraphe',
        texte: `Les graphiques ci-dessous synthétisent le contexte réel du site : ${graphiquesContexteBriefing.length} vue(s) portant sur ${ecartsBriefing.length} écart(s) actif(s), ${evtsBriefing.length} événement(s) récent(s)${histBriefing.length ? ` et ${histBriefing.length} score(s) de surveillance antérieure` : ''}. Chaque valeur provient des données SGDA et éclaire les priorités de vérification sur place.`,
      })
      contexteBlocs.push(...graphiquesContexteBriefing)
    }
    sections.push({ titre: 'Contexte du site', blocs: contexteBlocs })
  }

  // 6. Recommandations et conclusion
  const recoBlocs: BlocRapportIA[] = []
  if (fiche.recommandations?.length) {
    recoBlocs.push({ type: 'paragraphe', texte: "Les recommandations suivantes sont formulées pour préparer et conduire la mission dans de bonnes conditions." })
    recoBlocs.push({ type: 'puces', items: fiche.recommandations })
  }
  recoBlocs.push({
    type: 'paragraphe',
    texte: synthese || "La présente fiche de briefing est établie pour préparer la mission de surveillance avant toute exécution sur site. Elle repose sur les données consolidées du système SGDA.",
  })
  sections.push({ titre: 'Recommandations et conclusion', blocs: recoBlocs })

  const cp = fiche.contexte_profil
  const criteresFaibles = cp
    ? ([
        ['C1 — Maturité SGS', cp.c1],
        ['C2 — Efficacité PAC', cp.c2],
        ['C3 — Conformité', cp.c3],
        ['C4 — Charge critique', cp.c4],
        ['C5 — Résilience', cp.c5],
      ] as Array<[string, number]>).filter(c => Number.isFinite(Number(c[1]))).sort((a, b) => a[1] - b[1])
    : []
  const ecartsActifsBriefing = fiche.contexte_ecarts || []
  const ecartsCritiquesBriefing = ecartsActifsBriefing.filter(e => String(e.niveau_risque || '').toLowerCase() === 'critique' || String(e.niveau_risque || '').toLowerCase() === 'critique ')
  const sectionAnalyse = construireSectionAnalyseApprofondie({
    tendances: [
      `La fiche de briefing prépare la mission de surveillance ${typeMission} de ${codeAero} sur la période ${fiche.periode || '—'}${cp ? `, avec un profil de risque de ${cp.score_global}/100 (niveau ${cp.niveau}, tendance ${cp.tendance})` : ''}. Elle mobilise ${fiche.objectifs?.length || 0} objectif(s), ${fiche.portee?.length || 0} domaine(s) de portée et ${fiche.points_attention?.length || 0} point(s) d’attention.`,
      ...(fiche.contexte_historique?.length
        ? [`L’historique disponible couvre ${fiche.contexte_historique.length} surveillance(s) antérieure(s) du site.`]
        : ['Aucun historique de surveillance n’est disponible pour ce site dans les données actuelles.']),
      ...(cp && criteresFaibles[0]
        ? [`La dimension la plus fragile du profil est ${criteresFaibles[0][0]} (${criteresFaibles[0][1]}/100) ; elle doit orienter les vérifications prioritaires.`]
        : []),
    ],
    vigilances: [
      ...(cp && Number(cp.score_global) < 60 ? [`Score global du site sous 60/100 (${cp.score_global}/100, niveau ${cp.niveau}) : mission à considérer comme prioritaire.`] : []),
      ...(ecartsCritiquesBriefing.length > 0 ? [`${ecartsCritiquesBriefing.length} écart(s) critique(s) actif(s) à vérifier en priorité lors de la mission.`] : []),
      ...(ecartsActifsBriefing.filter(e => e.pac && !e.delai_pac).length > 0
        ? [`${ecartsActifsBriefing.filter(e => e.pac && !e.delai_pac).length} écart(s) avec PAC sans délai renseigné : clarifier les échéances avec l’exploitant.`]
        : []),
      ...(fiche.contexte_evenements?.length
        ? [`${fiche.contexte_evenements.length} événement(s) de sécurité récent(s) sont à examiner au regard des mesures correctives déclarées.`]
        : []),
      ...(cp && String(cp.tendance || '').toLowerCase() === 'baisse' ? ['Tendance du score de risque en baisse : analyser les causes de dégradation pendant la mission.'] : []),
      'La fiche est établie à partir des données consolidées avant la mission ; les constats de terrain peuvent faire évoluer l’appréciation.',
    ],
    orientations: [
      ...(criteresFaibles[0] ? [`Cibler les vérifications sur le critère le plus faible (${criteresFaibles[0][0]}) et sur les preuves associées.`] : []),
      ...(ecartsCritiquesBriefing.length > 0 ? ['Contrôler sur place l’efficacité des mesures conservatoires des écarts critiques.'] : []),
      ...(fiche.preuves_a_verifier?.length ? [`Préparer la collecte des ${fiche.preuves_a_verifier.length} preuve(s) à vérifier listée(s) dans la fiche.`] : []),
      'Consigner les constats dès la fin de la mission et actualiser les écarts et le profil de risque du site.',
    ],
  })
  if (sectionAnalyse) sections.push(sectionAnalyse)

  return {
    meta: {
      titre: `FICHE DE BRIEFING — ${codeAero}`.toUpperCase(),
      sousTitre: `${codeAero}${nomAero ? ` — ${nomAero}` : ''} • Mission du ${dateFr(data.planning?.date_debut) || fiche.periode || '—'}`,
      reference: fiche.reference || `BRIEF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Briefing',
      aerodrome: `${codeAero}${nomAero ? ` — ${nomAero}` : ''}`,
      ...(data.redacteur ? { redacteur: data.redacteur } : {}),
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume,
    sections,
    annexes: [],
  }
}

/** Génère la fiche de briefing PDF (Blob) via le moteur partagé. */
export async function genererFicheBriefingBlob(data: FicheBriefingPDFInput): Promise<Blob> {
  return rendreRapportPdf(construireRapportBriefing(data))
}

/** Télécharge la fiche de briefing en PDF. */
export async function exporterFicheBriefing(data: FicheBriefingPDFInput): Promise<void> {
  const blob = await genererFicheBriefingBlob(data)
  downloadBlob(blob, buildFicheBriefingFilename(data.aerodrome?.code_oaci))
}

// lib/documents/rapports/depuisPaquet.ts
// Générateur déterministe (sans IA) d'un rapport normalisé à partir d'un
// paquet de données réelles. Utilisé par les exports officiels des modules
// afin qu'ils partagent le même moteur de rendu, la même charte et les mêmes
// éléments obligatoires que les rapports rédigés par l'IA.

import type { PaquetDonneesRapport } from './donnees'
import type {
  BlocRapportIA,
  MetaRapportIA,
  RapportIANormalise,
  SectionRapportIA,
  TonRapport,
} from './modele'
import {
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  deriverAnalyseDepuisPaquet,
  deriverGraphiquesDepuisPaquet,
} from './moteurRapport'

const TONS_KPI: TonRapport[] = ['primary', 'success', 'info', 'warning', 'danger']

function dateFrancaise(valeur: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(valeur)) {
    const d = new Date(valeur.length === 10 ? `${valeur}T12:00:00` : valeur)
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString('fr-FR')
  }
  return valeur
}

function texteSynthese(paquet: PaquetDonneesRapport, date: string): string {
  const morceaux = [
    ...paquet.faits.slice(0, 3),
    ...paquet.analyses.slice(0, 2),
  ].filter(Boolean)
  if (morceaux.length > 0) return morceaux.join(' ')
  return `Le présent rapport synthétise les données disponibles pour ${paquet.objet} (${paquet.moduleLibelle}) à la date du ${date}. Les éléments détaillés figurent dans les sections et tableaux ci-après.`
}

export interface OptionsRapportDepuisPaquet {
  redacteur?: string
  destinataire?: string
  confidentialite?: string
  titre?: string
  sousTitre?: string
  reference?: string
  aerodrome?: string
}

export function construireRapportDepuisPaquet(
  paquet: PaquetDonneesRapport,
  options: OptionsRapportDepuisPaquet = {},
): RapportIANormalise {
  const date = dateFrancaise(paquet.dateDonnees)
  const sousTitreMeta = options.sousTitre ?? paquet.metaSuggeree.sousTitre
  const referenceMeta = options.reference ?? paquet.metaSuggeree.reference
  const aerodromeMeta = options.aerodrome ?? paquet.metaSuggeree.aerodrome
  const meta: MetaRapportIA = {
    titre: options.titre ?? paquet.metaSuggeree.titre,
    ...(sousTitreMeta ? { sousTitre: sousTitreMeta } : {}),
    ...(referenceMeta ? { reference: referenceMeta } : {}),
    date,
    module: paquet.moduleLibelle,
    ...(aerodromeMeta ? { aerodrome: aerodromeMeta } : {}),
    ...(options.redacteur ? { redacteur: options.redacteur } : {}),
    ...(options.destinataire ? { destinataire: options.destinataire } : {}),
    confidentialite: options.confidentialite || 'Document confidentiel — diffusion restreinte',
  }

  const resume: BlocRapportIA[] = []
  const synthese = texteSynthese(paquet, date)
  resume.push({ type: 'paragraphe', texte: synthese })
  if (paquet.indicateursCles.length > 0) {
    resume.push({
      type: 'kpis',
      items: paquet.indicateursCles.slice(0, 6).map((ind, i) => ({
        valeur: ind.valeur,
        libelle: ind.libelle,
        ton: TONS_KPI[i % TONS_KPI.length],
      })),
    })
  }
  if (paquet.analyses.length > 0) {
    resume.push({ type: 'encadre', titre: 'Points de lecture', texte: paquet.analyses.join(' '), ton: 'info' })
  }

  const sections: SectionRapportIA[] = []

  // 1. Contexte et périmètre
  const contexteBlocs: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Le présent rapport est établi à partir des données réelles de l'application SGDA pour le module ${paquet.moduleLibelle} (${paquet.objet}), arrêtées au ${date}.${
        paquet.instruction ? ` Consigne associée : ${paquet.instruction}.` : ''
      }`,
    },
  ]
  if (paquet.sources.length > 0) {
    contexteBlocs.push({ type: 'puces', items: paquet.sources.map(s => `Source mobilisée : ${s}`) })
  }
  sections.push({ titre: 'Contexte et périmètre', blocs: contexteBlocs })

  // 2. Situation et analyse (points de lecture calculés)
  const analyseBlocs: BlocRapportIA[] = []
  if (paquet.analyses.length > 0) {
    for (const analyse of paquet.analyses) {
      analyseBlocs.push({ type: 'paragraphe', texte: analyse })
    }
  } else if (paquet.faits.length > 0) {
    analyseBlocs.push({ type: 'paragraphe', texte: paquet.faits.join(' ') })
  } else {
    analyseBlocs.push({
      type: 'paragraphe',
      texte: `Aucune analyse automatique n'est disponible pour ${paquet.objet} à la date du ${date}. Les tableaux ci-après présentent les données brutes disponibles et leurs limites.`,
    })
  }
  if (paquet.faits.length > 0) {
    analyseBlocs.push({ type: 'sousTitre', texte: 'Faits marquants' })
    analyseBlocs.push({ type: 'puces', items: paquet.faits.slice(0, 12) })
  }
  sections.push({ titre: 'Situation et analyse', blocs: analyseBlocs })

  // 2 bis. Graphiques (moteur unique, données réelles uniquement)
  const graphiques = deriverGraphiquesDepuisPaquet(paquet)
  if (graphiques.length > 0) {
    const nomsGraphiques = graphiques.map(g => g.titre).filter(Boolean).join(', ')
    const lecture = [...paquet.analyses, ...paquet.faits].map(t => String(t || '').trim()).filter(Boolean).slice(0, 2).join(' ')
    const introGraphiques = `Cette section présente ${graphiques.length} graphique(s) construit(s) à partir des données réelles de ${paquet.objet} arrêtées au ${date} (${nomsGraphiques}). Chaque valeur affichée est exacte et traçable ; aucun chiffre n’est extrapolé ni inventé.${lecture ? ` Lecture d’ensemble : ${lecture}` : ''}`
    const sectionGraphiques = construireSectionGraphiques(graphiques, introGraphiques)
    if (sectionGraphiques) sections.push(sectionGraphiques)
  }

  // 2 ter. Analyse approfondie (tendances, vigilances, orientations)
  const sectionAnalyse = construireSectionAnalyseApprofondie(deriverAnalyseDepuisPaquet(paquet))
  if (sectionAnalyse) sections.push(sectionAnalyse)

  // 3. Données détaillées (tableaux)
  if (paquet.tableaux.length > 0) {
    const intro =
      paquet.analyses.length > 0
        ? `Les tableaux suivants détaillent les données utilisées pour l'analyse. Ils doivent être lus en lien avec les points de lecture précédents : ${paquet.analyses.slice(0, 3).join(' ')}`
        : `Les tableaux suivants détaillent les données réelles disponibles pour ${paquet.objet}. Chaque tableau indique sa source lorsqu'elle est connue ; les valeurs manquantes sont signalées par un tiret.`
    const blocs: BlocRapportIA[] = [{ type: 'paragraphe', texte: intro }]
    for (const tableau of paquet.tableaux) {
      blocs.push({
        type: 'tableau',
        ...(tableau.titre ? { titre: tableau.titre } : {}),
        entetes: tableau.entetes,
        lignes: tableau.lignes,
        ...(tableau.note ? { note: tableau.note } : {}),
      })
    }
    sections.push({ titre: 'Données détaillées', blocs })
  }

  // 4. Conclusion et limites
  const conclusionParts: string[] = []
  conclusionParts.push(
    `Au vu des données arrêtées au ${date}, ${paquet.faits[0] || `la situation de ${paquet.objet} est synthétisée dans les sections précédentes.`}`,
  )
  if (paquet.limites.length > 0) {
    conclusionParts.push(`Limites à prendre en compte : ${paquet.limites.join(' ')}`)
  }
  const conclusionBlocs: BlocRapportIA[] = [
    { type: 'paragraphe', texte: conclusionParts.join(' ') },
    { type: 'note', texte: `Sources : ${paquet.sources.join(', ') || 'données SGDA'}.` },
  ]
  sections.push({ titre: 'Conclusion et limites', blocs: conclusionBlocs })

  const annexes: SectionRapportIA[] = []
  if (paquet.glossaire.length > 0) {
    annexes.push({
      titre: 'Glossaire',
      blocs: [
        {
          type: 'tableau',
          entetes: ['Sigle', 'Signification'],
          lignes: paquet.glossaire.map(g => [g.sigle, g.signification]),
          note: 'Signification des sigles utilisés dans le rapport (référentiel SGDA / ANACIM).',
        },
      ],
    })
  }

  return { meta, resume, sections, annexes }
}

/** Alias métier : rapport officiel déterministe d'un module. */
export const construireRapportOfficiel = construireRapportDepuisPaquet

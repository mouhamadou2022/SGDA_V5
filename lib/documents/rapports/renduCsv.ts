// lib/documents/rapports/renduCsv.ts
// Rendu CSV universel d'un rapport normalisé (même modèle que PDF/Word) :
// format long tabulaire, séparateur « ; », échappement RFC 4180 et neutralisation
// des formules tableur via le moteur CSV unique `lib/csv.ts`.

import { genererCSV } from '@/lib/csv'
import type { BlocRapportIA, RapportIANormalise, SectionRapportIA } from './modele'

export const ENTETES_CSV_RAPPORT = [
  'Section',
  'Type',
  'Titre',
  'Libellé',
  'Valeur',
  'Détail',
  'Source',
] as const

type LigneCsv = [string, string, string, string, string, string, string]

const LIBELLES_META: Record<string, string> = {
  titre: 'Titre',
  sousTitre: 'Sous-titre',
  reference: 'Référence',
  date: 'Date',
  module: 'Module',
  aerodrome: 'Aérodrome',
  redacteur: 'Rédacteur',
  destinataire: 'Destinataire',
  confidentialite: 'Confidentialité',
  titreResume: 'Titre du résumé',
  ministere: 'Ministère',
  direction: 'Direction',
  mandataire: 'Mandataire',
  fonctionMandataire: 'Fonction du mandataire',
  referentiel: 'Référentiel',
  periode: 'Période',
  annee: 'Année',
  equipeInspection: 'Équipe d’inspection',
}

function ajouterBloc(lignes: LigneCsv[], section: string, bloc: BlocRapportIA): void {
  switch (bloc.type) {
    case 'paragraphe':
      lignes.push([section, 'paragraphe', '', '', '', bloc.texte || '', ''])
      break
    case 'puces':
      ;(bloc.items || []).forEach((item, i) => {
        lignes.push([section, 'puce', '', `Point ${i + 1}`, String(item || ''), '', ''])
      })
      break
    case 'sousTitre':
      lignes.push([section, 'sousTitre', bloc.texte || '', '', '', '', ''])
      break
    case 'tableau': {
      const entetes = bloc.entetes || []
      const titre = bloc.titre || ''
      if (entetes.length > 0) {
        lignes.push([section, 'tableau_entetes', titre, 'Colonnes', '', entetes.join(' | '), bloc.note || ''])
      }
      for (const ligne of bloc.lignes || []) {
        const cellules = (ligne || []).map(c => String(c ?? ''))
        const detail = cellules.map((c, i) => `${entetes[i] || `Col${i + 1}`}: ${c}`).join(' | ')
        lignes.push([
          section,
          'tableau',
          titre,
          cellules[0] || '',
          cellules[1] ?? '',
          detail,
          bloc.note || '',
        ])
      }
      break
    }
    case 'kpis':
      for (const kpi of bloc.items || []) {
        lignes.push([section, 'kpi', '', kpi.libelle || '', kpi.valeur || '', kpi.ton || '', ''])
      }
      break
    case 'graphique': {
      const titre = bloc.titre || ''
      const variante = bloc.variante || 'barres'
      const source = bloc.note || ''
      if (variante === 'courbes' && Array.isArray(bloc.series) && bloc.series.length > 0) {
        const categories = bloc.categories || []
        for (const serie of bloc.series) {
          ;(serie.valeurs || []).forEach((valeur, i) => {
            if (valeur === null || valeur === undefined) return
            const categorie = categories[i] || `Point ${i + 1}`
            lignes.push([
              section,
              'graphique',
              titre,
              `${serie.nom} — ${categorie}`,
              String(valeur),
              `courbes${bloc.max != null ? ` | max=${bloc.max}` : ''}`,
              source,
            ])
          })
        }
        break
      }
      const centre = bloc.centre ? `centre=${bloc.centre.valeur}${bloc.centre.libelle ? ` (${bloc.centre.libelle})` : ''}` : ''
      const items = bloc.items || []
      if (items.length === 0) {
        lignes.push([section, 'graphique', titre, '', '', `${variante}${centre ? ` | ${centre}` : ''}`, source])
        break
      }
      for (const item of items) {
        const segments = (item.segments || [])
          .map(sg => `${sg.libelle || 'Part'}: ${sg.valeur}${sg.affichage ? ` (${sg.affichage})` : ''}`)
          .join(' | ')
        const meta = [
          variante,
          `valeur=${item.valeur}`,
          bloc.max != null ? `max=${bloc.max}` : '',
          centre,
          segments ? `segments=[${segments}]` : '',
        ].filter(Boolean).join(' | ')
        lignes.push([
          section,
          'graphique',
          titre,
          item.libelle || '',
          item.affichage || String(item.valeur),
          meta,
          source,
        ])
      }
      break
    }
    case 'encadre':
      lignes.push([section, 'encadre', bloc.titre || '', '', bloc.ton || '', bloc.texte || '', ''])
      break
    case 'note':
      lignes.push([section, 'note', '', '', '', bloc.texte || '', ''])
      break
    case 'signatures':
      for (const sig of bloc.items || []) {
        lignes.push([section, 'signature', '', sig.nom || '', sig.fonction || '', '', ''])
      }
      break
    default:
      lignes.push([section, 'bloc', '', '', '', JSON.stringify(bloc), ''])
  }
}

function ajouterSection(lignes: LigneCsv[], section: SectionRapportIA, prefixe = ''): void {
  const titre = `${prefixe}${section.titre || 'Section'}`
  for (const bloc of section.blocs || []) ajouterBloc(lignes, titre, bloc)
}

/** Construit le contenu CSV (format long) d'un rapport normalisé. */
export function construireCsvRapport(
  rapport: RapportIANormalise,
  options: { bom?: boolean } = {},
): string {
  const lignes: LigneCsv[] = []

  // Métadonnées du rapport
  const meta = rapport.meta || { titre: 'RAPPORT' }
  for (const [cle, valeur] of Object.entries(meta)) {
    if (valeur === null || valeur === undefined || valeur === '') continue
    const texte = Array.isArray(valeur) ? valeur.join(' ; ') : String(valeur)
    lignes.push([
      'Métadonnées',
      'meta',
      LIBELLES_META[cle] || cle,
      cle,
      texte,
      '',
      '',
    ])
  }

  // Résumé exécutif
  for (const bloc of rapport.resume || []) ajouterBloc(lignes, 'Résumé exécutif', bloc)

  // Sections
  for (const section of rapport.sections || []) ajouterSection(lignes, section)

  // Annexes
  for (const annexe of rapport.annexes || []) ajouterSection(lignes, annexe, 'Annexe — ')

  return genererCSV(ENTETES_CSV_RAPPORT, lignes, { bom: options.bom ?? true })
}

/** Rend un rapport normalisé au format CSV (Blob UTF-8 avec BOM). */
export async function rendreRapportCsv(rapport: RapportIANormalise): Promise<Blob> {
  const contenu = construireCsvRapport(rapport, { bom: true })
  return new Blob([contenu], { type: 'text/csv;charset=utf-8' })
}

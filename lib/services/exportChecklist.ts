// lib/services/exportChecklist.ts
// Export de checklist — construit un document normalisé et utilise le MOTEUR
// PARTAGÉ des rapports ANACIM (PDF et Word : même charte et mêmes éléments
// obligatoires que tous les autres rapports).

'use client'

import type { DomaineChecklist, ChecklistItem } from '@/types/checklist'
import type { ExportMeta, SGSTemplateEntry } from './documentTemplater'
import { downloadBlob } from '@/lib/pdfGenerator'
import {
  rendreRapportPdf,
  type BlocRapportIA,
  type RapportIANormalise,
} from '@/lib/documents/rapports'

const RESULTAT_LABELS: Record<string, string> = {
  SA: 'Satisfaisant',
  NS: 'Non Satisfaisant',
  NV: 'Non Vérifié',
  NA: 'Non Applicable',
}

function getAllItemsFlat(domaines: DomaineChecklist[]): ChecklistItem[] {
  const items: ChecklistItem[] = []
  for (const d of domaines) {
    items.push(...(d.items || []))
    for (const sd of (d.sousDomaines || [])) {
      items.push(...(sd.items || []))
      for (const ssd of (sd.sousSousDomaines || [])) {
        items.push(...(ssd.items || []))
      }
    }
  }
  return items
}

function elementIdOf(numero: string | undefined): string | null {
  const parts = (numero || '').split('.')
  if (parts.length < 2) return null
  return `${parts[0]}.${parts[1]}`
}

function libelleResultat(v?: string): string {
  if (!v) return '—'
  return RESULTAT_LABELS[v] || v
}

/** Document normalisé d'une checklist (partagé PDF/Word). */
export function construireRapportChecklist(
  domaines: DomaineChecklist[],
  meta: ExportMeta = {},
): RapportIANormalise {
  const tousItems = getAllItemsFlat(domaines || [])
  const nbPar = (code: string) => tousItems.filter(i => i.resultat === code).length
  const sa = nbPar('SA'), ns = nbPar('NS'), nv = nbPar('NV'), na = nbPar('NA')
  const total = tousItems.length
  const portee = (meta.portee || []).join(', ') || 'Non précisée'
  const isSGS = !!meta.sgsTemplate

  const resume: BlocRapportIA[] = [
    {
      type: 'paragraphe',
      texte: `Cette checklist${meta.titre ? ` « ${meta.titre} »` : ''}${meta.aerodrome ? ` pour l'aérodrome ${meta.aerodrome}` : ''} couvre la portée ${portee}. Elle comporte ${total} point(s) de vérification répartis sur ${domaines.length} domaine(s).${total > 0 ? ` Résultats enregistrés : ${sa} satisfaisant(s), ${ns} non satisfaisant(s), ${nv} non vérifié(s) et ${na} non applicable(s).` : ''}`,
    },
    {
      type: 'kpis',
      items: [
        { valeur: String(total), libelle: 'Points de vérification', ton: 'primary' },
        { valeur: String(domaines.length), libelle: 'Domaines', ton: 'info' },
        { valeur: String(sa), libelle: 'Satisfaisants', ton: 'success' },
        { valeur: String(ns), libelle: 'Non satisfaisants', ton: 'danger' },
        { valeur: String(nv), libelle: 'Non vérifiés', ton: 'warning' },
      ],
    },
  ]

  const sections: RapportIANormalise['sections'] = []
  for (const domaine of domaines || []) {
    const items = getAllItemsFlat([domaine])
    const blocs: BlocRapportIA[] = []
    const prefixe = `Le domaine « ${domaine.nom} »${domaine.description ? ` (${domaine.description})` : ''} comporte ${items.length} point(s) de vérification.`
    blocs.push({
      type: 'paragraphe',
      texte: `${prefixe} ${items.length > 0 ? 'Le tableau ci-dessous reprend chaque point, sa référence réglementaire, son guide d’évaluation et le résultat constaté.' : 'Aucun point de vérification n’est renseigné pour ce domaine dans les données actuelles.'}`,
    })

    if (isSGS && meta.sgsTemplate) {
      const itemsById = new Map(items.map(it => [it.numero || '', it]))
      const elementIds = [...new Set(items.map(it => elementIdOf(it.numero)).filter((e): e is string => !!e))]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      for (const elementId of elementIds) {
        const entry: SGSTemplateEntry | undefined = meta.sgsTemplate[elementId]
        if (!entry) continue
        blocs.push({ type: 'sousTitre', texte: entry.titre ? `Élément ${elementId} — ${entry.titre}` : `Élément ${elementId}` })
        if (entry.questions?.length) {
          blocs.push({
            type: 'tableau',
            entetes: ['N°', 'Indicateur', 'État', 'Observation'],
            lignes: entry.questions.map(q => {
              const item = itemsById.get(q.ref)
              return [q.ref, q.texte, libelleResultat(item?.resultat), item?.observation || '']
            }),
          })
        }
        const actions = entry.guideEtapes?.flatMap(e => e.actions) || []
        if (actions.length) {
          blocs.push({ type: 'sousTitre', texte: "Directives pour l'examen des preuves" })
          blocs.push({ type: 'puces', items: actions })
        }
        const niveaux: Array<[string, string[]]> = [
          ['Présent', entry.directives?.present || []],
          ['Approprié', entry.directives?.approprie || []],
          ['Opérationnel', entry.directives?.operationnel || []],
          ['Efficace', entry.directives?.efficace || []],
        ]
        const actifs = niveaux.filter(([, textes]) => textes.length > 0)
        if (actifs.length > 0) {
          const max = Math.max(...actifs.map(([, t]) => t.length))
          const lignes: string[][] = []
          for (let i = 0; i < max; i++) lignes.push(actifs.map(([, t]) => t[i] || ''))
          blocs.push({
            type: 'tableau',
            titre: 'Niveaux de maturité attendus',
            entetes: actifs.map(([label]) => label),
            lignes,
          })
        }
      }
    } else if (items.length > 0) {
      blocs.push({
        type: 'tableau',
        entetes: ['N°', 'Réf. régl.', 'Point à vérifier', "Guide d'évaluation", 'État', 'Observation'],
        lignes: items.map((item, i) => [
          String(i + 1),
          item.numero || '',
          item.reference_reglementaire || '',
          item.point_verification || '',
          item.directive_preuve || '',
          libelleResultat(item.resultat),
          item.observation || '',
        ]),
      })
    }
    sections.push({ titre: domaine.nom || 'Domaine', blocs })
  }
  if (sections.length === 0) {
    sections.push({
      titre: 'Points de vérification',
      blocs: [{
        type: 'paragraphe',
        texte: 'Aucun point de vérification n’est disponible dans cette checklist. Les données doivent être complétées avant exploitation du document.',
      }],
    })
  }

  return {
    meta: {
      titre: (meta.titre || 'CHECKLIST DE SURVEILLANCE').toUpperCase(),
      sousTitre: `${meta.aerodrome ? `${meta.aerodrome} • ` : ''}${isSGS ? 'Checklist SGS' : 'Checklist de surveillance'}`,
      reference: meta.code || `CHK-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      date: new Date().toLocaleDateString('fr-FR'),
      module: 'Checklist',
      ...(meta.aerodrome ? { aerodrome: meta.aerodrome } : {}),
      ...(meta.inspecteurs ? { redacteur: meta.inspecteurs } : {}),
      confidentialite: 'Document confidentiel — diffusion restreinte',
    },
    resume,
    sections,
    annexes: [],
  }
}

export async function buildChecklistPDFBlob(
  domaines: DomaineChecklist[],
  meta: ExportMeta = {},
): Promise<Blob> {
  return rendreRapportPdf(construireRapportChecklist(domaines, meta))
}

export async function exportChecklistPDF(
  domaines: DomaineChecklist[],
  meta: ExportMeta = {},
): Promise<void> {
  const blob = await buildChecklistPDFBlob(domaines, meta)
  downloadBlob(blob, `${(meta.code || 'checklist').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`)
}

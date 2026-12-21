// lib/services/rapportWord.ts
// Exports Word (.docx) institutionnels — construits comme documents normalisés
// et rendus par le MOTEUR PARTAGÉ des rapports ANACIM (source unique : même
// page de garde, sommaire, résumé exécutif, en-tête ANACIM, logo et pagination
// que les rapports PDF et les rapports IA).

import { downloadBlob } from '@/lib/pdfGenerator'
import { rendreRapportWord } from '@/lib/documents/rapports'
import {
  collecterEtatCertification,
  construireRapportCertification,
  syntheseDeterministeCert,
} from './exportCertification'
import {
  collecterEtatHomologation,
  construireRapportHomologation,
  syntheseDeterministeHomo,
} from './exportHomologation'
import { construireRapportBriefing } from './ficheBriefingPDF'
import { construireRapportChecklist } from './exportChecklist'
import type { FicheBriefing, DomaineChecklist } from '@/lib/store'

export type TypeRapportWord = 'briefing' | 'checklist' | 'certification' | 'homologation'

export interface SectionWord {
  titre: string
  paragraphes?: string[]
  puces?: string[]
  tableau?: { entetes: string[]; lignes: string[][] }
}

function fmtDateFichier(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Certification nationale → Word (mêmes données que le PDF). */
export async function genererRapportWordCertification(): Promise<{ fichier: string }> {
  const d = collecterEtatCertification()
  const rapport = construireRapportCertification(d, syntheseDeterministeCert(d))
  const blob = await rendreRapportWord(rapport)
  const fichier = `Rapport_Certifications_${fmtDateFichier()}.docx`
  downloadBlob(blob, fichier)
  return { fichier }
}

/** Homologation nationale → Word (mêmes données que le PDF). */
export async function genererRapportWordHomologation(): Promise<{ fichier: string }> {
  const d = collecterEtatHomologation()
  const rapport = construireRapportHomologation(d, syntheseDeterministeHomo(d))
  const blob = await rendreRapportWord(rapport)
  const fichier = `Rapport_Homologations_${fmtDateFichier()}.docx`
  downloadBlob(blob, fichier)
  return { fichier }
}

/** Fiche de briefing → Word (mêmes données que le PDF). */
export async function genererRapportWordBriefing(
  fiche: FicheBriefing,
  info: { codeOaci: string; nom: string; redacteur?: string },
): Promise<{ fichier: string }> {
  const rapport = construireRapportBriefing({
    fiche,
    redacteur: info.redacteur,
    aerodrome: { code_oaci: info.codeOaci, nom: info.nom },
  })
  const blob = await rendreRapportWord(rapport)
  const fichier = `Briefing_${info.codeOaci}_${fmtDateFichier()}.docx`
  downloadBlob(blob, fichier)
  return { fichier }
}

/** Checklist de surveillance → Word (mêmes données que le PDF). */
export async function genererRapportWordChecklist(
  hierarchy: DomaineChecklist[],
  info: { titre: string; code: string; portee: string[] },
): Promise<{ fichier: string }> {
  const rapport = construireRapportChecklist(hierarchy as unknown as Parameters<typeof construireRapportChecklist>[0], {
    titre: info.titre,
    code: info.code,
    portee: info.portee,
  })
  const blob = await rendreRapportWord(rapport)
  const fichier = `${info.code.replace(/[^a-zA-Z0-9_-]/g, '_')}.docx`
  downloadBlob(blob, fichier)
  return { fichier }
}

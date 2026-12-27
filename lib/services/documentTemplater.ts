// lib/services/documentTemplater.ts
// Exports DOCX des checklists — passent par le MOTEUR PARTAGÉ des rapports
// ANACIM (source unique du modèle et du rendu Word).

'use client'

import type { DomaineChecklist } from '@/types/checklist'
import { rendreRapportWord } from '@/lib/documents/rapports'
import { construireRapportChecklist } from './exportChecklist'

export interface SGSDirectivesExport {
  present: string[]
  approprie: string[]
  operationnel: string[]
  efficace: string[]
}

export interface SGSGuideEtapeExport {
  etape: number
  titre: string
  actions: string[]
}

export interface SGSTemplateEntry {
  questions: { id: string; ref: string; texte: string; niveau?: string; sourceReglementaire?: string }[]
  directives: SGSDirectivesExport
  guideEtapes: SGSGuideEtapeExport[]
  titre?: string
}

export interface ExportMeta {
  titre?: string
  code?: string
  version?: string
  portee?: string[]
  aerodrome?: string
  inspecteurs?: string
  /** Date affichée sur le document (par défaut : date du jour). */
  date?: string
  sgsTemplate?: Record<string, SGSTemplateEntry>
}

export async function generateChecklistDOCX(domaines: DomaineChecklist[], meta: ExportMeta = {}): Promise<Blob> {
  return rendreRapportWord(construireRapportChecklist(domaines, meta))
}

export async function exportChecklistDOCX(domaines: DomaineChecklist[], meta: ExportMeta = {}): Promise<void> {
  const blob = await generateChecklistDOCX(domaines, meta)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${(meta.code || 'checklist').replace(/[^a-zA-Z0-9_-]/g, '_')}.docx`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

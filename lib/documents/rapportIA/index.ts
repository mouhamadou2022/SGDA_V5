// lib/documents/rapportIA/index.ts
// Couche IA du rédacteur de rapports AERORISQ : contexte → paquet de données
// réelles → rédaction IA (JSON validé) → rendu via le moteur PARTAGÉ
// `lib/documents/rapports` (source unique du modèle, du style et des rendus).

'use client'

export * from '@/lib/documents/rapports/modele'
export * from '@/lib/documents/rapports/donnees'
export { construireCsvRapport, rendreRapportCsv, ENTETES_CSV_RAPPORT } from '@/lib/documents/rapports/renduCsv'
export { PROMPT_REDACTION_RAPPORT, construireMessageRedactionRapport } from './prompt'
export {
  redigerRapportIA,
  redigerRapportDepuisContexte,
  redigerRapportDepuisEtat,
  type OptionsRedactionRapport,
  type ResultatRedactionRapport,
} from './redacteur'
export { rendreRapportIAPdf, construireSommaire } from '@/lib/documents/rapports/renduPdf'
export { rendreRapportIAWord, construireSommaireRapportWord } from '@/lib/documents/rapports/renduWord'

import type { ProgressionIA } from '@/lib/ia/gateway/types'
import type { ModuleRapportIA } from '@/lib/documents/rapports/donnees'
import {
  nomFichierRapportIA,
  type FormatRapportExport,
  type RapportIANormalise,
} from '@/lib/documents/rapports/modele'
import { redigerRapportDepuisContexte } from './redacteur'
import { rendreRapportIAPdf } from '@/lib/documents/rapports/renduPdf'
import { rendreRapportIAWord } from '@/lib/documents/rapports/renduWord'
import { rendreRapportCsv } from '@/lib/documents/rapports/renduCsv'

export interface OptionsGenerationRapportIA {
  module: ModuleRapportIA
  aerodromeId?: string
  surveillanceId?: string
  instruction?: string
  format?: FormatRapportExport
  redacteur?: string
  signal?: AbortSignal
  onProgression?: (progression: ProgressionIA) => void
  /** Télécharger automatiquement le fichier (défaut : true). */
  telecharger?: boolean
}

export interface ResultatGenerationRapportIA {
  ok: boolean
  blob?: Blob
  nomFichier?: string
  rapport?: RapportIANormalise
  format?: FormatRapportExport
  error?: string
  code?: string
  dureeMs?: number
  modele?: string
  fournisseur?: string
}

export async function genererRapportIA(
  params: OptionsGenerationRapportIA,
): Promise<ResultatGenerationRapportIA> {
  const format: FormatRapportExport = params.format === 'word' ? 'word' : params.format === 'csv' ? 'csv' : 'pdf'
  const redaction = await redigerRapportDepuisContexte({
    module: params.module,
    aerodromeId: params.aerodromeId,
    surveillanceId: params.surveillanceId,
    instruction: params.instruction,
    format,
    redacteur: params.redacteur,
    signal: params.signal,
    onProgression: params.onProgression,
  })
  if (!redaction.ok || !redaction.rapport) {
    return {
      ok: false,
      error: redaction.error || 'Rédaction du rapport impossible.',
      code: redaction.code,
      ...(redaction.dureeMs != null ? { dureeMs: redaction.dureeMs } : {}),
      ...(redaction.modele ? { modele: redaction.modele } : {}),
      ...(redaction.fournisseur ? { fournisseur: redaction.fournisseur } : {}),
    }
  }
  try {
    const blob = format === 'word'
      ? await rendreRapportIAWord(redaction.rapport)
      : format === 'csv'
        ? await rendreRapportCsv(redaction.rapport)
        : await rendreRapportIAPdf(redaction.rapport)
    const nomFichier = nomFichierRapportIA(redaction.rapport.meta, format)
    if (params.telecharger !== false) {
      const { downloadBlob } = await import('@/lib/pdfGenerator')
      downloadBlob(blob, nomFichier)
    }
    return {
      ok: true,
      blob,
      nomFichier,
      rapport: redaction.rapport,
      format,
      ...(redaction.dureeMs != null ? { dureeMs: redaction.dureeMs } : {}),
      ...(redaction.modele ? { modele: redaction.modele } : {}),
      ...(redaction.fournisseur ? { fournisseur: redaction.fournisseur } : {}),
    }
  } catch (erreur) {
    return {
      ok: false,
      code: 'RENDU_IMPOSSIBLE',
      error: (erreur as Error)?.message || 'Rendu du rapport impossible.',
    }
  }
}

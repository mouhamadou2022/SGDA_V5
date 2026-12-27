// lib/services/exportPreuveEC2.ts
// Exports PDF et Word de la preuve documentaire USOAP CMA (EC 2 / EC 5) via le
// MOTEUR PARTAGÉ des rapports ANACIM (page de garde, charte, pagination et bloc Signatures).

'use client'

import { downloadBlob } from '@/lib/pdfGenerator'
import { rendreRapportCsv, rendreRapportPdf, rendreRapportWord } from '@/lib/documents/rapports'
import {
  construireRapportPreuveEC2,
  nomFichierPreuveEC2,
  type SourcePreuveEC2,
} from '@/lib/reglementaire/preuveEC2'

export async function buildPreuveEC2PdfBlob(source: SourcePreuveEC2): Promise<Blob> {
  return rendreRapportPdf(construireRapportPreuveEC2(source))
}

export async function buildPreuveEC2WordBlob(source: SourcePreuveEC2): Promise<Blob> {
  return rendreRapportWord(construireRapportPreuveEC2(source))
}

export async function exporterPreuveEC2Pdf(source: SourcePreuveEC2): Promise<string> {
  const blob = await buildPreuveEC2PdfBlob(source)
  const fichier = nomFichierPreuveEC2('pdf', source.genereeLe)
  downloadBlob(blob, fichier)
  return fichier
}

export async function exporterPreuveEC2Word(source: SourcePreuveEC2): Promise<string> {
  const blob = await buildPreuveEC2WordBlob(source)
  const fichier = nomFichierPreuveEC2('docx', source.genereeLe)
  downloadBlob(blob, fichier)
  return fichier
}

export async function buildPreuveEC2CsvBlob(source: SourcePreuveEC2): Promise<Blob> {
  return rendreRapportCsv(construireRapportPreuveEC2(source))
}

export async function exporterPreuveEC2Csv(source: SourcePreuveEC2): Promise<string> {
  const blob = await buildPreuveEC2CsvBlob(source)
  const fichier = nomFichierPreuveEC2('csv', source.genereeLe)
  downloadBlob(blob, fichier)
  return fichier
}

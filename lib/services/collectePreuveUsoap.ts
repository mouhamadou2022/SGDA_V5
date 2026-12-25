// lib/services/collectePreuveUsoap.ts
// Collecte automatique d'une preuve candidate USOAP CMA à partir d'un
// amendement du Kit Inspecteur : génère la preuve PDF signée via le moteur
// partagé ANACIM, la dépose dans la bibliothèque documentaire USOAP CMA et
// crée la preuve en brouillon (sans validation officielle — l'administrateur
// la rattache aux PQ et la valide).

'use client'

import { authFetch } from '@/lib/api/authFetch'
import { buildPreuveEC2PdfBlob } from './exportPreuveEC2'
import { nomFichierPreuveEC2, type SourcePreuveEC2 } from '@/lib/reglementaire/preuveEC2'
import {
  construireMetaPreuveUsoap,
  construirePayloadPreuveUsoap,
  type AmendementPreuveUsoap,
} from '@/lib/reglementaire/collectePreuveUsoap'

export interface ResultatCollectePreuveUsoap {
  documentId: string
  versionId: string | null
  preuveId: string
  elementCritique: string
  rubriqueSuggeree: string
  fichier: string
}

async function messageErreurApi(res: Response): Promise<string> {
  try {
    const data = await res.json()
    const code = data?.code ? ` (${data.code})` : ''
    return `${data?.error || `HTTP ${res.status}`}${code}`
  } catch {
    return `HTTP ${res.status}`
  }
}

export async function collecterPreuveUsoapDepuisAmendement(params: {
  source: SourcePreuveEC2
  amendement: AmendementPreuveUsoap
  genereeLe?: Date
}): Promise<ResultatCollectePreuveUsoap> {
  const genereeLe = params.genereeLe || new Date()
  const meta = construireMetaPreuveUsoap(params.amendement)
  const fichier = nomFichierPreuveEC2('pdf', genereeLe)
  const blob = await buildPreuveEC2PdfBlob({ ...params.source, genereeLe })

  // 1) Dépôt du PDF dans la bibliothèque documentaire USOAP CMA.
  const form = new FormData()
  form.append('fichier', new File([blob], fichier, { type: 'application/pdf' }), fichier)
  form.append('titre', meta.titreDocument)
  form.append('type_document', 'preuve_kit')
  form.append('emetteur', 'ANACIM')
  form.append('reference', meta.referenceDocument)
  form.append('version_libelle', params.amendement.versionNouvelle)
  form.append('date_document', meta.datePreuve)
  form.append('description', meta.descriptionDocument)
  form.append('langue', 'fr')
  form.append('origine', 'interne_aerorisq')
  form.append('origine_table', 'kit_documents')
  form.append('origine_id', params.amendement.documentId)
  form.append('fichier_nom', fichier)
  form.append('fichier_mime', 'application/pdf')

  const resDoc = await authFetch('/api/usoap/documents', { method: 'POST', body: form })
  if (!resDoc.ok) {
    throw new Error(`Dépôt document USOAP impossible : ${await messageErreurApi(resDoc)}`)
  }
  const docData = await resDoc.json()
  const documentId = String(docData?.document?.id || docData?.id || '')
  if (!documentId) throw new Error('Dépôt document USOAP : identifiant absent de la réponse.')
  const versionId = docData?.version?.id ? String(docData.version.id) : null

  // 2) Création de la preuve en brouillon (collecte automatique, validation humaine requise).
  const resPreuve = await authFetch('/api/usoap/preuves', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(construirePayloadPreuveUsoap(meta, documentId, versionId)),
  })
  if (!resPreuve.ok) {
    throw new Error(`Création de la preuve USOAP impossible : ${await messageErreurApi(resPreuve)}`)
  }
  const preuveData = await resPreuve.json()
  const preuveId = String(preuveData?.id || '')
  if (!preuveId) throw new Error('Création de la preuve USOAP : identifiant absent de la réponse.')

  return {
    documentId,
    versionId,
    preuveId,
    elementCritique: meta.elementCritique,
    rubriqueSuggeree: meta.rubrique.code,
    fichier,
  }
}

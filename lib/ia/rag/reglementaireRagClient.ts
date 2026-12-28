// lib/ia/rag/reglementaireRagClient.ts
// Variante CLIENT du RAG réglementaire : lit le Kit Inspecteur depuis le store
// Zustand (lib/store). À utiliser uniquement côté client (agents IA).
// Ne PAS importer dans une route API serveur (le store est un module lourd
// client ; les routes serveur doivent utiliser reglementaireRag + Supabase).

import { useAppStore } from '@/lib/store'
import { recupererExtraitsAvecDocs, construireContexteAvecDocs } from '@/lib/ia/rag/reglementaireRag'

export { formaterContexteReglementaire } from '@/lib/ia/rag/reglementaireRag'
export type { TypeEntiteRag, ExtraitCite, RecuperationParams } from '@/lib/ia/rag/reglementaireRag'

// Lit les documents du Kit Inspecteur depuis le store (client uniquement).
function kitDocumentsDuStore() {
  return useAppStore.getState().kitDocuments || []
}

/**
 * Hydrate `contenu_complet` des documents du Kit (exclu du chargement initial)
 * avant une recherche RAG — sans cela, les documents volumineux (RAS 14, RAS 19…)
 * ne sont interrogés que sur leurs extraits, voire pas du tout.
 */
export async function hydraterDocumentsKitPourRag(): Promise<void> {
  const store = useAppStore.getState()
  const docs = store.kitDocuments || []
  if (docs.some(d => d.contenu_complet === undefined)) {
    await store.ensureKitDocumentContents()
  }
}

// API rétro-compatible (synchrone) : équivalents de
// recupererExtraitsReglementaires / construireContexteReglementaire. Les agents
// doivent privilégier les variantes *Hydrate (async) ci-dessous.
export function recupererExtraitsReglementaires(params: Parameters<typeof recupererExtraitsAvecDocs>[1] = {}) {
  return recupererExtraitsAvecDocs(kitDocumentsDuStore(), params)
}

export function construireContexteReglementaire(params: Parameters<typeof construireContexteAvecDocs>[1]) {
  return construireContexteAvecDocs(kitDocumentsDuStore(), params)
}

export async function recupererExtraitsReglementairesHydrate(params: Parameters<typeof recupererExtraitsAvecDocs>[1] = {}) {
  await hydraterDocumentsKitPourRag()
  return recupererExtraitsAvecDocs(kitDocumentsDuStore(), params)
}

export async function construireContexteReglementaireHydrate(params: Parameters<typeof construireContexteAvecDocs>[1]) {
  await hydraterDocumentsKitPourRag()
  return construireContexteAvecDocs(kitDocumentsDuStore(), params)
}

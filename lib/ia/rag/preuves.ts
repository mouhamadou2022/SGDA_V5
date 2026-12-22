// lib/ia/rag/preuves.ts
// Transforme les extraits RAG cités en preuves cliquables (document, page,
// section, extrait, URL du document du Kit). Aucune IA, aucun contenu inventé.

import type { ExtraitCite } from './reglementaireRag'

export interface PreuveSource {
  id: string
  document_id: string
  document_nom: string
  reference: string
  titre: string
  extrait: string
  reference_base: string
  version: string
  statut: string
  domaine: string
  page?: number
  section?: string
  paragraphe?: string
  score?: number
  url?: string
  url_preuve?: string
}

export function construirePreuvesCliquables(
  extraits: ExtraitCite[],
  documents: Array<{ id: string; fichier_url?: string | null }>,
): PreuveSource[] {
  const urls = new Map(documents.map(d => [d.id, d.fichier_url || undefined]))
  const vues = new Set<string>()
  const preuves: PreuveSource[] = []
  ;(extraits || []).forEach((e, index) => {
    const id = e.chunk_id || `${e.document_id}-${index}`
    if (vues.has(id)) return
    vues.add(id)
    const url = urls.get(e.document_id) || undefined
    const urlPreuve = url
      ? (e.page ? `${url}${url.includes('#') ? '&' : '#'}page=${e.page}` : url)
      : undefined
    preuves.push({
      id,
      document_id: e.document_id,
      document_nom: e.document_nom,
      reference: e.reference,
      titre: e.titre,
      extrait: e.contenu,
      reference_base: e.reference_base,
      version: e.version,
      statut: e.statut,
      domaine: e.domaine,
      ...(typeof e.page === 'number' ? { page: e.page } : {}),
      ...(e.section ? { section: e.section } : {}),
      ...(e.paragraphe ? { paragraphe: e.paragraphe } : {}),
      ...(typeof e.score === 'number' ? { score: e.score } : {}),
      ...(url ? { url } : {}),
      ...(urlPreuve ? { url_preuve: urlPreuve } : {}),
    })
  })
  return preuves
}

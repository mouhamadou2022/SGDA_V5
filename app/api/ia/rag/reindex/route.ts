// app/api/ia/rag/reindex/route.ts
// Indexation (admin) du Knowledge Layer :
//  - enregistre les snapshots de version des documents du Kit ;
//  - calcule les embeddings locaux (Ollama) de tous les chunks normalisés ;
//  - les persiste dans ia_rag_embeddings (cache du RAG hybride).
// Aucun appel cloud : les embeddings restent locaux (souveraineté).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import type { KitDocument } from '@/lib/store'
import { construireChunksDocument } from '@/lib/ia/knowledge/chunking'
import { configurerEmbeddings, genererEmbeddings } from '@/lib/ia/knowledge/embeddings'
import { hashTexte } from '@/lib/ia/knowledge/hash'
import { construireEntreeVersionDocument } from '@/lib/ia/knowledge/versions'

export const maxDuration = 300

export async function POST(request: Request) {
  const debut = Date.now()
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response

    const config = configurerEmbeddings()
    if (!config.actif) {
      return NextResponse.json({
        ok: false,
        error: 'Embeddings désactivés (RAG_EMBEDDINGS_ENABLED=false).',
      }, { status: 400 })
    }

    const { data, error } = await auth.admin.from('kit_documents').select('*')
    if (error) {
      console.error('[ia/rag/reindex] Erreur chargement kit_documents:', error)
      return NextResponse.json({ ok: false, error: 'Chargement des documents impossible.' }, { status: 500 })
    }
    const docs = ((data ?? []) as KitDocument[]).filter(d => d.etat !== 'obsolete')
    if (docs.length === 0) {
      return NextResponse.json({ ok: true, documents: 0, chunks: 0, embeddings: 0, versions: 0 })
    }

    // 1) Snapshots de version (best-effort, dédupliqués par empreinte).
    let versions = 0
    try {
      const entrees = docs.map(d => construireEntreeVersionDocument(d))
      const { error: vErr } = await auth.admin
        .from('kit_document_versions')
        .upsert(entrees, { onConflict: 'document_id,empreinte', ignoreDuplicates: true })
      if (!vErr) versions = entrees.length
    } catch { /* historique best-effort */ }

    // 2) Chunks normalisés.
    const chunks = docs.flatMap(d => construireChunksDocument(d))
    if (chunks.length === 0) {
      return NextResponse.json({ ok: true, documents: docs.length, chunks: 0, embeddings: 0, versions })
    }

    // 3) Embeddings locaux par lots + persistance.
    const modele = config.modele
    const idsDocs = docs.map(d => d.id)
    try {
      await auth.admin
        .from('ia_rag_embeddings')
        .delete()
        .eq('modele', modele)
        .in('document_id', idsDocs)
    } catch { /* pas bloquant */ }

    const tailleLot = Math.max(1, Math.min(32, Number(process.env.RAG_EMBEDDINGS_BATCH) || 8))
    let embeddings = 0
    for (let i = 0; i < chunks.length; i += tailleLot) {
      const lot = chunks.slice(i, i + tailleLot)
      const vecteurs = await genererEmbeddings(
        lot.map(c => c.contenu),
        { config, timeoutMs: Math.max(config.timeoutMs, 60000), ignorerCacheIndisponibilite: true },
      )
      if (!vecteurs || vecteurs.length !== lot.length) {
        return NextResponse.json({
          ok: false,
          error: `Embeddings locaux indisponibles (Ollama / modèle « ${modele} »).`,
          aide: `Installez le modèle : ollama pull ${modele}`,
          documents: docs.length,
          chunks: chunks.length,
          embeddings,
          versions,
        }, { status: 503 })
      }
      const rows = lot.map((c, j) => ({
        chunk_id: c.chunkId,
        modele,
        document_id: c.documentId,
        chunk_hash: hashTexte(c.contenu),
        embedding: vecteurs[j],
        dims: vecteurs[j].length,
        updated_at: new Date().toISOString(),
      }))
      const { error: upErr } = await auth.admin
        .from('ia_rag_embeddings')
        .upsert(rows, { onConflict: 'chunk_id,modele', ignoreDuplicates: false })
      if (upErr) {
        console.error('[ia/rag/reindex] Erreur upsert embeddings:', upErr)
        return NextResponse.json({
          ok: false,
          error: 'Écriture des embeddings impossible (table ia_rag_embeddings absente ?).',
          embeddings,
        }, { status: 500 })
      }
      embeddings += rows.length
    }

    return NextResponse.json({
      ok: true,
      documents: docs.length,
      chunks: chunks.length,
      embeddings,
      versions,
      modele,
      dureeMs: Date.now() - debut,
    })
  } catch (error) {
    console.error('[ia/rag/reindex] Erreur:', error)
    return NextResponse.json({ ok: false, error: 'Réindexation impossible.' }, { status: 500 })
  }
}

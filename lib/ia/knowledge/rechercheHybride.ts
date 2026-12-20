// lib/ia/knowledge/rechercheHybride.ts
// Recherche hybride serveur : BM25 + trigrammes locaux + embeddings locaux
// optionnels (Ollama) avec cache persistant `ia_rag_embeddings`.
// Aucune donnée n'est envoyée à un service cloud d'embeddings.
// Si Ollama ou le modèle est absent, retombe sur le moteur hybride local.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { KitDocument } from '@/lib/store'
import {
  classerCandidatsAvecDocs,
  finaliserSelectionExtraits,
  formaterContexteReglementaire,
  type ExtraitCite,
  type RecuperationParams,
} from '@/lib/ia/rag/reglementaireRag'
import {
  configurerEmbeddings,
  cosinusSimilarite,
  genererEmbeddings,
  type ConfigEmbeddings,
} from './embeddings'
import { hashTexte } from './hash'

export interface ResultatRechercheHybride {
  extraits: ExtraitCite[]
  contexte: string
  moteur: 'hybride-embeddings' | 'hybride-local'
  stats: {
    documents: number
    candidats: number
    embeddingsUtilises: number
    modeleEmbeddings: string | null
    dureeMs: number
  }
}

export interface OptionsRechercheHybride {
  admin?: SupabaseClient | null
  config?: ConfigEmbeddings
  utiliserEmbeddings?: boolean
  /** Nombre de candidats (top lexical) considérés pour le re-classement embeddings. */
  maxCandidatsEmbeddings?: number
  /** Nombre max d'embeddings calculés à la volée par recherche (cache à froid). */
  maxEmbeddingsCalcules?: number
  timeoutMsRequete?: number
  timeoutMsIndexation?: number
}

async function obtenirAdmin(existant?: SupabaseClient | null): Promise<SupabaseClient | null> {
  if (existant) return existant
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  try {
    const { createClient } = await import('@supabase/supabase-js')
    return createClient(url, key, { auth: { persistSession: false } })
  } catch {
    return null
  }
}

function parserVecteur(valeur: unknown): number[] | null {
  if (!Array.isArray(valeur)) return null
  const nums = valeur.map(Number)
  return nums.length > 0 && nums.every(n => Number.isFinite(n)) ? nums : null
}

async function chargerEmbeddingsCaches(
  admin: SupabaseClient | null,
  chunkIds: string[],
  modele: string,
): Promise<Map<string, number[]>> {
  const map = new Map<string, number[]>()
  if (!admin || chunkIds.length === 0) return map
  try {
    const { data, error } = await admin
      .from('ia_rag_embeddings')
      .select('chunk_id, embedding')
      .eq('modele', modele)
      .in('chunk_id', chunkIds)
    if (error || !Array.isArray(data)) return map
    for (const row of data as Array<{ chunk_id?: string; embedding?: unknown }>) {
      if (!row.chunk_id) continue
      const vecteur = parserVecteur(row.embedding)
      if (vecteur) map.set(row.chunk_id, vecteur)
    }
  } catch {
    // table absente / panne : le moteur local suffit
  }
  return map
}

async function enregistrerEmbeddings(
  admin: SupabaseClient | null,
  modele: string,
  lignes: Array<{ chunkId: string; documentId: string; contenu: string; embedding: number[] }>,
): Promise<void> {
  if (!admin || lignes.length === 0) return
  try {
    const rows = lignes.map(l => ({
      chunk_id: l.chunkId,
      modele,
      document_id: l.documentId,
      chunk_hash: hashTexte(l.contenu),
      embedding: l.embedding,
      dims: l.embedding.length,
      updated_at: new Date().toISOString(),
    }))
    await admin
      .from('ia_rag_embeddings')
      .upsert(rows, { onConflict: 'chunk_id,modele', ignoreDuplicates: false })
  } catch {
    // persistance best-effort : ne jamais bloquer la recherche
  }
}

/**
 * Recherche hybride sur les documents du Kit.
 * 1) classement BM25 + trigrammes + métadonnées (local, synchrone) ;
 * 2) si Ollama est disponible : embedding de la requête + cache/calcul
 *    d'embeddings des meilleurs candidats, re-classement cosinus ;
 * 3) sélection diversifiée (MMR/Jaccard) + formatage cité anti-fabrication.
 */
export async function rechercherConnaissancesHybrides(
  docsInput: KitDocument[],
  params: RecuperationParams = {},
  options: OptionsRechercheHybride = {},
): Promise<ResultatRechercheHybride> {
  const debut = Date.now()
  const config = options.config ?? configurerEmbeddings()
  const maxChunks = params.maxChunks ?? 8
  const maxChars = params.maxChars ?? 6000
  const requete = (params.requete || '').trim()

  const candidats = classerCandidatsAvecDocs(docsInput, params)
  if (candidats.length === 0) {
    return {
      extraits: [],
      contexte: formaterContexteReglementaire([]),
      moteur: 'hybride-local',
      stats: {
        documents: (docsInput || []).filter(d => d.etat !== 'obsolete').length,
        candidats: 0,
        embeddingsUtilises: 0,
        modeleEmbeddings: null,
        dureeMs: Date.now() - debut,
      },
    }
  }

  let moteur: ResultatRechercheHybride['moteur'] = 'hybride-local'
  let embeddingsUtilises = 0

  if (config.actif && requete.length >= 2 && options.utiliserEmbeddings !== false) {
    const embeddingRequete = (
      await genererEmbeddings([requete], {
        config,
        timeoutMs: options.timeoutMsRequete ?? config.timeoutMs,
      })
    )?.[0]

    if (embeddingRequete && embeddingRequete.length > 0) {
      const admin = await obtenirAdmin(options.admin)
      const top = candidats.slice(
        0,
        Math.max(1, Math.min(candidats.length, options.maxCandidatsEmbeddings ?? 48)),
      )
      const ids = top.map(c => c.chunkId).filter(Boolean)
      const cache = await chargerEmbeddingsCaches(admin, ids, config.modele)

      const manquants = top
        .filter(c => !cache.has(c.chunkId))
        .slice(0, Math.max(0, options.maxEmbeddingsCalcules ?? 12))
      if (manquants.length > 0) {
        const vecteurs = await genererEmbeddings(manquants.map(c => c.cite.contenu), {
          config,
          timeoutMs: options.timeoutMsIndexation ?? Math.max(config.timeoutMs, 15000),
          ignorerCacheIndisponibilite: true,
        })
        if (vecteurs) {
          const aEnregistrer: Array<{
            chunkId: string
            documentId: string
            contenu: string
            embedding: number[]
          }> = []
          manquants.forEach((c, i) => {
            const vecteur = vecteurs[i]
            if (!vecteur || vecteur.length === 0) return
            cache.set(c.chunkId, vecteur)
            aEnregistrer.push({
              chunkId: c.chunkId,
              documentId: c.cite.document_id,
              contenu: c.cite.contenu,
              embedding: vecteur,
            })
          })
          await enregistrerEmbeddings(admin, config.modele, aEnregistrer)
        }
      }

      if (cache.size > 0) {
        const idsTop = new Set(top.map(c => c.chunkId))
        for (const c of candidats) {
          if (!idsTop.has(c.chunkId)) continue
          const vecteur = cache.get(c.chunkId)
          if (!vecteur) continue
          const cos = Math.max(0, cosinusSimilarite(embeddingRequete, vecteur))
          c.score += cos * 25
          if (c.cite.scores) {
            c.cite.scores.embedding = cos
            c.cite.scores.total = c.score
          }
          c.cite.score = c.score
        }
        candidats.sort((a, b) => b.score - a.score)
        embeddingsUtilises = cache.size
        moteur = 'hybride-embeddings'
      }
    }
  }

  const extraits = finaliserSelectionExtraits(candidats, maxChunks, maxChars)
  return {
    extraits,
    contexte: formaterContexteReglementaire(extraits),
    moteur,
    stats: {
      documents: (docsInput || []).filter(d => d.etat !== 'obsolete').length,
      candidats: candidats.length,
      embeddingsUtilises,
      modeleEmbeddings: moteur === 'hybride-embeddings' ? config.modele : null,
      dureeMs: Date.now() - debut,
    },
  }
}

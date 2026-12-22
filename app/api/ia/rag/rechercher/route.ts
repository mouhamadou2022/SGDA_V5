// app/api/ia/rag/rechercher/route.ts
// Recherche hybride dans le Knowledge Layer (Kit Inspecteur) :
// BM25 + trigrammes locaux + embeddings locaux Ollama (cache ia_rag_embeddings).
// Retourne les extraits citables (page/section/paragraphe) et le contexte formaté.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'
import type { KitDocument } from '@/lib/store'
import { rechercherConnaissancesHybrides } from '@/lib/ia/knowledge/rechercheHybride'
import type { RecuperationParams, TypeEntiteRag } from '@/lib/ia/rag/reglementaireRag'
import { construirePreuvesCliquables } from '@/lib/ia/rag/preuves'

export const maxDuration = 120

interface CorpsRecherche {
  requete?: string
  domaines?: string[]
  type_entite?: TypeEntiteRag
  maxChunks?: number
  maxChars?: number
  utiliserEmbeddings?: boolean
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ROLES_IA_ANACIM)
    if (!auth.ok) return auth.response

    const body = await request.json().catch(() => ({})) as CorpsRecherche
    const requete = typeof body.requete === 'string' ? body.requete.trim().slice(0, 2000) : ''
    if (!requete) {
      return NextResponse.json({ error: 'requete requise' }, { status: 400 })
    }

    const domaines = Array.isArray(body.domaines)
      ? body.domaines.filter((d): d is string => typeof d === 'string').slice(0, 20)
      : []
    const typeEntite: TypeEntiteRag =
      body.type_entite === 'helistation' || body.type_entite === 'mixte' || body.type_entite === 'aerodrome'
        ? body.type_entite
        : 'aerodrome'
    const maxChunks = Number.isFinite(Number(body.maxChunks))
      ? Math.max(1, Math.min(30, Math.floor(Number(body.maxChunks))))
      : 8
    const maxChars = Number.isFinite(Number(body.maxChars))
      ? Math.max(200, Math.min(30000, Math.floor(Number(body.maxChars))))
      : 6000

    const { data, error } = await auth.admin
      .from('kit_documents')
      .select('*')
    if (error) {
      console.error('[ia/rag/rechercher] Erreur chargement kit_documents:', error)
      return NextResponse.json({ error: 'Impossible de charger le Kit Inspecteur.' }, { status: 500 })
    }

    const params: RecuperationParams = {
      requete,
      domaines,
      type_entite: typeEntite,
      maxChunks,
      maxChars,
    }
    const resultat = await rechercherConnaissancesHybrides(
      (data ?? []) as KitDocument[],
      params,
      {
        admin: auth.admin,
        utiliserEmbeddings: body.utiliserEmbeddings !== false,
      },
    )

    const documents = (data ?? []) as Array<{ id: string; fichier_url?: string | null }>
    return NextResponse.json({
      extraits: resultat.extraits,
      preuves: construirePreuvesCliquables(resultat.extraits, documents),
      contexte: resultat.contexte,
      moteur: resultat.moteur,
      stats: resultat.stats,
    })
  } catch (error) {
    console.error('[ia/rag/rechercher] Erreur:', error)
    return NextResponse.json({ error: 'Recherche documentaire indisponible.' }, { status: 500 })
  }
}

// app/api/ia/orchestrator/run/route.ts
// Point d'entrée de l'AERORISQ AI Orchestrator (Lot 3).
// Reçoit une demande, planifie le routage vers un agent existant / une tâche
// AI Gateway existante, interroge le Knowledge Layer si nécessaire, exécute
// via le AI Gateway souverain et retourne une aide à la décision avec
// validation humaine obligatoire.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { GatewayIABloqueeError } from '@/lib/ia/gateway'
import {
  estIntentionOrchestrateur,
  executerOrchestrationIA,
} from '@/lib/ia/orchestrateur/indexServeur'
import type { DemandeOrchestrateur, IntentionOrchestrateur } from '@/lib/ia/orchestrateur/typesTaches'
import type { ProfilRisque } from '@/lib/store'

export const maxDuration = 300

interface CorpsOrchestrateur {
  requete?: string
  intention?: string
  aerodromeId?: string
  aerodromeNom?: string
  profil?: ProfilRisque
  domaines?: string[]
  historique?: Array<{ role?: string; content?: string }>
  contexte?: Record<string, unknown>
  utiliserRag?: boolean
  maxTokens?: number
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request)
    if (!auth.ok) return auth.response

    const body = await request.json().catch(() => ({})) as CorpsOrchestrateur
    const requete = typeof body.requete === 'string' ? body.requete.trim().slice(0, 8000) : ''
    if (requete.length < 2) {
      return NextResponse.json({ error: 'requete requise (2 caractères minimum)' }, { status: 400 })
    }

    let intention: IntentionOrchestrateur | undefined
    if (body.intention !== undefined) {
      if (!estIntentionOrchestrateur(body.intention)) {
        return NextResponse.json({ error: 'intention inconnue' }, { status: 400 })
      }
      intention = body.intention
    }

    const domaines = Array.isArray(body.domaines)
      ? body.domaines.filter((d): d is string => typeof d === 'string').slice(0, 20)
      : undefined

    const historique = Array.isArray(body.historique)
      ? body.historique
          .filter((m): m is { role: string; content: string } =>
            Boolean(m) && typeof m.content === 'string'
            && (m.role === 'user' || m.role === 'assistant'),
          )
          .slice(-6)
          .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 4000) }))
      : undefined

    const demande: DemandeOrchestrateur = {
      requete,
      intention,
      aerodromeId: typeof body.aerodromeId === 'string' ? body.aerodromeId : undefined,
      aerodromeNom: typeof body.aerodromeNom === 'string' ? body.aerodromeNom : undefined,
      profil: body.profil && typeof body.profil === 'object' ? body.profil : undefined,
      domaines,
      historique,
      contexte: body.contexte && typeof body.contexte === 'object' ? body.contexte : undefined,
      utiliserRag: typeof body.utiliserRag === 'boolean' ? body.utiliserRag : undefined,
      maxTokens: Number.isFinite(Number(body.maxTokens))
        ? Math.max(200, Math.min(4096, Math.floor(Number(body.maxTokens))))
        : undefined,
    }

    const resultat = await executerOrchestrationIA(demande, {
      admin: auth.admin,
      userId: auth.ctx.userId,
      userRole: auth.ctx.role,
      signal: request.signal,
      aerodromeId: auth.ctx.aerodromeId,
    })

    return NextResponse.json(resultat)
  } catch (error) {
    console.error('[ia/orchestrator/run]', error)
    if (error instanceof GatewayIABloqueeError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 503 },
      )
    }
    return NextResponse.json(
      { error: 'Orchestrateur IA momentanément indisponible.' },
      { status: 503 },
    )
  }
}

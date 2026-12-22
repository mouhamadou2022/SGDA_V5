// app/api/ia/orchestrator/run/route.ts
// Point d'entrée canonique de l'AERORISQ AI Orchestrator (Lot 3 + Phase 1).
// Reçoit une demande, planifie le routage vers un agent existant / une tâche
// AI Gateway existante, consulte les données SGDA en lecture seule via MCP et
// le Knowledge Layer si nécessaires, exécute via l'AI Gateway souverain et
// retourne une aide à la décision avec validation humaine obligatoire.
// Rôles autorisés : admin, inspector, dg_anacim (lecture seule).
// Mode flux optionnel (stream=true) : NDJSON plan / token / done / error.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'
import { GatewayIABloqueeError } from '@/lib/ia/gateway'
import {
  estIntentionOrchestrateur,
  executerOrchestrationIA,
} from '@/lib/ia/orchestrateur/indexServeur'
import type { DemandeOrchestrateur, IntentionOrchestrateur, PlanOrchestrationIA } from '@/lib/ia/orchestrateur/typesTaches'
import type { ProfilRisque } from '@/lib/store'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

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
  stream?: boolean
  module?: string
  agentId?: string
}

function messageErreur(error: unknown): { message: string; code?: string } {
  if (error instanceof GatewayIABloqueeError) {
    return { message: error.message, code: error.code }
  }
  return { message: 'Orchestrateur IA momentanément indisponible.' }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ROLES_IA_ANACIM)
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

    const contexteSain = body.contexte && typeof body.contexte === 'object' && !Array.isArray(body.contexte)
      ? {
          ...(typeof body.contexte.donneesApplication === 'string'
            ? { donneesApplication: body.contexte.donneesApplication.slice(0, 9000) }
            : {}),
          ...(Array.isArray(body.contexte.sourcesApplication)
            ? {
                sourcesApplication: body.contexte.sourcesApplication
                  .filter((s): s is string => typeof s === 'string')
                  .slice(0, 12),
              }
            : {}),
          ...(typeof body.contexte.instructions === 'string'
            ? { instructions: body.contexte.instructions.slice(0, 1000) }
            : {}),
        }
      : undefined

    const demande: DemandeOrchestrateur = {
      requete,
      intention,
      aerodromeId: typeof body.aerodromeId === 'string' ? body.aerodromeId : undefined,
      aerodromeNom: typeof body.aerodromeNom === 'string' ? body.aerodromeNom.slice(0, 200) : undefined,
      profil: body.profil && typeof body.profil === 'object' ? body.profil : undefined,
      domaines,
      historique,
      contexte: contexteSain,
      utiliserRag: typeof body.utiliserRag === 'boolean' ? body.utiliserRag : undefined,
      maxTokens: Number.isFinite(Number(body.maxTokens))
        ? Math.max(200, Math.min(4096, Math.floor(Number(body.maxTokens))))
        : undefined,
      ...(typeof body.module === 'string' && body.module.trim() ? { module: body.module.trim().slice(0, 80) } : {}),
      ...(typeof body.agentId === 'string' && body.agentId.trim() ? { agentId: body.agentId.trim().slice(0, 80) } : {}),
    }

    const executer = (onToken?: (texte: string) => void, onPlan?: (plan: PlanOrchestrationIA) => void) =>
      executerOrchestrationIA(demande, {
        admin: auth.admin,
        userId: auth.ctx.userId,
        userRole: auth.ctx.role,
        signal: request.signal,
        aerodromeId: auth.ctx.aerodromeId,
        utiliserOutils: true,
        utiliserCorrections: true,
        ...(onToken ? { onToken } : {}),
        ...(onPlan ? { onPlan } : {}),
      })

    if (body.stream === true) {
      const encodeur = new TextEncoder()
      const flux = new ReadableStream<Uint8Array>({
        start(controleur) {
          const envoyer = (evenement: Record<string, unknown>) => {
            try {
              controleur.enqueue(encodeur.encode(`${JSON.stringify(evenement)}\n`))
            } catch { /* flux fermé/annulé */ }
          }
          void (async () => {
            try {
              const resultat = await executer(
                (delta) => { if (delta) envoyer({ type: 'token', delta }) },
                (plan) => envoyer({ type: 'plan', plan }),
              )
              envoyer({ type: 'done', resultat })
            } catch (error) {
              const { message, code } = messageErreur(error)
              envoyer({ type: 'error', error: message, ...(code ? { code } : {}) })
            } finally {
              try { controleur.close() } catch { /* déjà fermé */ }
            }
          })()
        },
      })
      return new Response(flux, {
        status: 200,
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        },
      })
    }

    const resultat = await executer()
    return NextResponse.json(resultat)
  } catch (error) {
    const { message, code } = messageErreur(error)
    if (error instanceof GatewayIABloqueeError) {
      return NextResponse.json({ error: message, code }, { status: 503 })
    }
    console.error('[ia/orchestrator/run]', error instanceof Error ? error.message.slice(0, 200) : error)
    return NextResponse.json({ error: message }, { status: 503 })
  }
}

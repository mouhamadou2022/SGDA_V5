// app/api/ia/analyze/route.ts
// Endpoint générique LLM — utilisé par tous les agents SGDA
// Accepte n'importe quel systemPrompt pour couvrir tous les modules
// Multi-provider : Groq → OpenRouter → lightweight fallback

import { NextResponse } from 'next/server'
import { isLLMConfigured } from '@/lib/ia/providers'
import { GatewayIABloqueeError, executerTacheIA, tacheDepuisRequete } from '@/lib/ia/gateway'
import type { EvenementFluxAnalyze } from '@/lib/ia/gateway/types'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'
import { chargerMemoireCorrections, moduleCorrectionsParDefaut } from '@/lib/ia/corrections/memoireCorrections'

export interface AnalyzeRequest {
  systemPrompt: string
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  temperature?: number
  maxTokens?: number
  responseFormat?: 'text' | 'json_object'
  think?: boolean
  /** Tâche AI Gateway (optionnelle ; normalisée côté serveur). */
  tache?: string
  /** Agent émetteur (traçabilité + kill switch par agent). */
  agentId?: string
  /** Module applicatif émetteur (mémoire des corrections ciblée par module). */
  module?: string
  /** Mode flux opt-in : réponse NDJSON (progress/token/done/error). */
  stream?: boolean
}

// Inférence locale possible (Ollama) : laisser jusqu'à 5 min à la requête
export const maxDuration = 300

export async function POST(request: Request) {
  const preparationDebut = Date.now()
  try {
    const auth = await requireAuth(request, ROLES_IA_ANACIM)
    if (!auth.ok) return auth.response
    const body: AnalyzeRequest = await request.json()

    if (!isLLMConfigured()) {
      console.warn('[/api/ia/analyze] Aucune clé API cloud configurée — tentative via Ollama (local) uniquement')
    }

    const tache = tacheDepuisRequete(body.tache, body.agentId)
    const agentId = typeof body.agentId === 'string' && body.agentId.trim()
      ? body.agentId.trim()
      : undefined

    // Mémoire des corrections utilisateurs validées : ciblée par module/agent
    // (Copilote, écarts, rapports, événements…). Best-effort, jamais bloquant.
    let systemPrompt = body.systemPrompt
    const moduleCorrection = moduleCorrectionsParDefaut(
      agentId,
      typeof body.module === 'string' ? body.module : null,
    )
    if (agentId || typeof body.module === 'string') {
      const derniereQuestion = [...(body.messages || [])]
        .reverse()
        .find(m => m.role === 'user')?.content || ''
      const memoire = await chargerMemoireCorrections(auth.admin, {
        question: derniereQuestion,
        module: moduleCorrection,
        agentId: agentId || undefined,
      })
      if (memoire.bloc) systemPrompt = `${systemPrompt}\n\n${memoire.bloc}`
    }

    const messages = [
      { role: 'system', content: systemPrompt },
      ...body.messages,
    ]

    const llmRequest = {
      messages,
      temperature: body.temperature ?? 0.3,
      max_tokens: body.maxTokens ?? 2048,
      top_p: 0.9,
      think: body.think ?? false,
      ...(body.responseFormat === 'json_object' ? { response_format: { type: 'json_object' as const } } : {}),
    }

    if (body.stream === true) {
      const controleurAnnulation = new AbortController()
      const surAnnulationRequete = () => controleurAnnulation.abort()
      if (request.signal?.aborted) controleurAnnulation.abort()
      else request.signal?.addEventListener('abort', surAnnulationRequete, { once: true })
      const encodeur = new TextEncoder()
      const flux = new ReadableStream<Uint8Array>({
        start(controleurFlux) {
          const envoyer = (evenement: EvenementFluxAnalyze) => {
            try {
              controleurFlux.enqueue(encodeur.encode(`${JSON.stringify(evenement)}\n`))
            } catch { /* flux déjà fermé/annulé par le client */ }
          }
          void (async () => {
            try {
              envoyer({ type: 'progress', phase: 'generation', label: 'Génération de la réponse…' })
              const result = await executerTacheIA(tache, llmRequest, {
                userId: auth.ctx.userId,
                userRole: auth.ctx.role,
                aerodromeId: auth.ctx.aerodromeId,
                agentId,
                signal: controleurAnnulation.signal,
                preparationMs: Date.now() - preparationDebut,
                onToken: (delta) => {
                  if (delta) envoyer({ type: 'token', delta })
                },
              })
              envoyer({
                type: 'done',
                content: result.content,
                model: result.model,
                provider: result.provider,
                usage: result.usage,
                tache: result.tache,
                confidentialite: result.confidentialite,
                local: result.local,
                dureeMs: result.dureeMs,
              })
            } catch (error) {
              const annule = controleurAnnulation.signal.aborted
                || (error as Error)?.name === 'AbortError'
              const code = annule
                ? 'ANNULE'
                : error instanceof GatewayIABloqueeError
                  ? error.code
                  : 'ALL_PROVIDERS_FAILED'
              envoyer({
                type: 'error',
                error: (error as Error)?.message || 'Erreur IA',
                code,
              })
            } finally {
              request.signal?.removeEventListener('abort', surAnnulationRequete)
              try { controleurFlux.close() } catch { /* déjà fermé */ }
            }
          })()
        },
        cancel() {
          controleurAnnulation.abort()
          request.signal?.removeEventListener('abort', surAnnulationRequete)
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

    const result = await executerTacheIA(tache, llmRequest, {
      userId: auth.ctx.userId,
      userRole: auth.ctx.role,
      aerodromeId: auth.ctx.aerodromeId,
      agentId,
      signal: request.signal,
      preparationMs: Date.now() - preparationDebut,
    })

    return NextResponse.json({
      content: result.content,
      model: result.model,
      provider: result.provider,
      usage: result.usage,
      tache: result.tache,
      confidentialite: result.confidentialite,
      local: result.local,
    })
  } catch (error) {
    if (request.signal?.aborted) {
      return NextResponse.json({ error: 'Requête annulée', code: 'ANNULE' }, { status: 499 })
    }
    console.error('[/api/ia/analyze]', error)
    const code = error instanceof GatewayIABloqueeError ? error.code : 'ALL_PROVIDERS_FAILED'
    return NextResponse.json(
      { error: (error as Error).message, code },
      { status: 503 }
    )
  }
}

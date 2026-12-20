// app/api/ia/analyze/route.ts
// Endpoint générique LLM — utilisé par tous les agents SGDA
// Accepte n'importe quel systemPrompt pour couvrir tous les modules
// Multi-provider : Groq → OpenRouter → lightweight fallback

import { NextResponse } from 'next/server'
import { isLLMConfigured } from '@/lib/ia/providers'
import { GatewayIABloqueeError, executerTacheIA, tacheDepuisRequete } from '@/lib/ia/gateway'
import { requireAuth } from '@/lib/api/serverAuth'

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
}

// Inférence locale possible (Ollama) : laisser jusqu'à 5 min à la requête
export const maxDuration = 300

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request)
    if (!auth.ok) return auth.response
    const body: AnalyzeRequest = await request.json()

    if (!isLLMConfigured()) {
      console.warn('[/api/ia/analyze] Aucune clé API cloud configurée — tentative via Ollama (local) uniquement')
    }

    const messages = [
      { role: 'system', content: body.systemPrompt },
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

    const tache = tacheDepuisRequete(body.tache, body.agentId)
    const agentId = typeof body.agentId === 'string' && body.agentId.trim()
      ? body.agentId.trim()
      : undefined
    const result = await executerTacheIA(tache, llmRequest, {
      userId: auth.ctx.userId,
      userRole: auth.ctx.role,
      aerodromeId: auth.ctx.aerodromeId,
      agentId,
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
    console.error('[/api/ia/analyze]', error)
    const code = error instanceof GatewayIABloqueeError ? error.code : 'ALL_PROVIDERS_FAILED'
    return NextResponse.json(
      { error: (error as Error).message, code },
      { status: 503 }
    )
  }
}

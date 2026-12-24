// app/api/ia/generate/route.ts
// Endpoint de génération de contenu (rapports, documents, etc.)
// Multi-provider : Groq → OpenRouter → Google → … → Ollama (local, dernier recours)

import { NextResponse } from 'next/server'
import { executerTacheIA } from '@/lib/ia/gateway'
import { executerAgentActif } from '@/lib/ia/agentsL2/executeur'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'

// Borne explicite la durée de la route plutôt que de dépendre du seul timeout
// de la plateforme d'hébergement. Doit rester STRICTEMENT SUPÉRIEUR au pire
// cas de la chaîne de fallback (CLOUD_BUDGET_MS + LOCAL_BUDGET_MS = 260s dans
// lib/ia/providers.ts), afin que la chaîne s'arrête proprement sur son budget
// interne avant que la plateforme ne coupe.
export const maxDuration = 300

function erreurDetail(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, ROLES_IA_ANACIM)
  if (!auth.ok) return auth.response
  let prompt: unknown
  let body: Record<string, unknown> = {}
  try {
    const brut = await request.json()
    body = brut && typeof brut === 'object' && !Array.isArray(brut) ? brut as Record<string, unknown> : {}
    prompt = body.prompt
  } catch (parseError) {
    console.error('[/api/ia/generate] corps de requête invalide:', parseError)
    return NextResponse.json(
      { error: 'Corps de requête JSON invalide.', code: 'INVALID_REQUEST_BODY' },
      { status: 400 }
    )
  }

  if (typeof prompt !== 'string' || prompt.trim().length === 0) {
    return NextResponse.json(
      { error: 'Le champ "prompt" est requis et doit être une chaîne non vide.', code: 'MISSING_PROMPT' },
      { status: 400 }
    )
  }

  // Chemin privilégié : Agent AERORISQ actif + Skills (méthodologie scientifique,
  // analyse des résultats/graphiques, aide à la décision). Repli direct si
  // l'agent n'est pas actif ou si les flags runtime sont désactivés.
  const agentId = typeof body.agentId === 'string' ? body.agentId.trim().slice(0, 80) : ''
  if (agentId) {
    try {
      const resultatAgent = await executerAgentActif(
        auth.admin,
        { userId: auth.ctx.userId, role: auth.ctx.role },
        {
          agentId,
          requete: prompt,
          aerodromeId: typeof body.aerodromeId === 'string' ? body.aerodromeId : auth.ctx.aerodromeId,
          maxTokens: Number.isFinite(Number(body.maxTokens))
            ? Math.max(200, Math.min(4096, Math.floor(Number(body.maxTokens))))
            : 4096,
          temperature: 0.3,
          maxRequete: 24000,
        },
      )
      if (resultatAgent.reponse && resultatAgent.reponse.trim().length > 0) {
        return NextResponse.json({
          content: resultatAgent.reponse,
          model: resultatAgent.modele,
          provider: resultatAgent.fournisseur,
          agent: resultatAgent.agent,
          skills: resultatAgent.composition.skillsRetenus,
          avertissements: resultatAgent.avertissements,
          modeExecution: resultatAgent.execution,
        })
      }
    } catch (agentError) {
      console.warn('[/api/ia/generate] Agent indisponible, repli sur la génération directe :', erreurDetail(agentError).slice(0, 180))
    }
  }

  try {
    const messages = [
      {
        role: 'system',
        content: `Tu es un expert en sécurité aéronautique à l'ANACIM Sénégal. Rédige en français un contenu professionnel, précis et adapté à la demande : synthétique pour une note courte, détaillé et exhaustif lorsque la demande l'exige (notamment pour un rapport de surveillance). Utilise des paragraphes et des listes à puces au format HTML.`,
      },
      { role: 'user', content: prompt },
    ]

    const result = await executerTacheIA('generation_contenu', {
      messages,
      temperature: 0.3,
      max_tokens: 4096,
      top_p: 0.9,
    }, {
      userId: auth.ctx.userId,
      userRole: auth.ctx.role,
      signal: request.signal,
      aerodromeId: auth.ctx.aerodromeId,
    })

    // callWithFallback retente automatiquement le provider suivant quand un
    // provider répond 200 avec un contenu vide ; ce garde est une sécurité
    // défensive de dernier recours (cas extrême où tous renverraient du vide).
    if (!result?.content || result.content.trim().length === 0) {
      console.error('[/api/ia/generate] contenu vide renvoyé par le provider:', result?.provider, result?.model)
      return NextResponse.json(
        { error: 'Le fournisseur a renvoyé un contenu vide.', code: 'EMPTY_CONTENT' },
        { status: 502 }
      )
    }

    return NextResponse.json({
      content: result.content,
      model: result.model,
      provider: result.provider,
    })
  } catch (error) {
    // Détail complet dans les logs serveur uniquement — le client ne reçoit
    // qu'un message générique, pour ne pas exposer de détails internes de
    // providers (endpoints, structure de config, etc.).
    console.error('[/api/ia/generate]', erreurDetail(error))
    return NextResponse.json(
      { error: 'Tous les fournisseurs IA ont échoué. Réessayez dans quelques instants.', code: 'ALL_PROVIDERS_FAILED' },
      { status: 503 }
    )
  }
}

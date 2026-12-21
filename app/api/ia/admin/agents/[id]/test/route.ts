// app/api/ia/admin/agents/[id]/test/route.ts
// Aperçu de composition et test LLM d'un Agent depuis le Studio admin.
//  - APERÇU : fonctionne toujours (même avec IA_AGENTS_ENABLED=false) ;
//  - EXÉCUTION LLM : uniquement si IA_AGENTS_ENABLED=true, via l'AI Gateway.
// Les métadonnées journalisées sont minimales (`agents`, `agents_mode`,
// éventuellement `skills`/`skills_mode`) : jamais le prompt ni la réponse.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ErreurAgentsAdmin } from '@/lib/ia/agentsL2/adminStore'
import { executerAgentAdmin } from '@/lib/ia/agentsL2/executeur'
import { repondreErreurAgents } from '@/lib/ia/agentsL2/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function POST(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({})) as {
      version?: unknown
      requete?: unknown
      executer?: unknown
    }
    const version = typeof body.version === 'number' && Number.isFinite(body.version)
      ? Math.floor(body.version)
      : undefined
    const requete = typeof body.requete === 'string' ? body.requete.trim().slice(0, 4000) : ''
    if (requete.length < 2) {
      throw new ErreurAgentsAdmin('PARAMETRES_INVALIDS', 400, 'requete requise (2 caractères minimum).')
    }
    const resultat = await executerAgentAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      { agentId: id, version, requete, executer: body.executer === true },
    )
    return NextResponse.json(resultat)
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

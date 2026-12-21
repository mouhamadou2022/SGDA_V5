// app/api/ia/admin/agents/[id]/versions/[version]/route.ts
// Édition du contenu d'une version BROUILLON uniquement. Une version validée
// est immuable (trigger SQL + contrôle applicatif) : créer une nouvelle version.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { modifierBrouillonAgentAdmin } from '@/lib/ia/agentsL2/adminStore'
import { etatFlagsAgents, repondreErreurAgents } from '@/lib/ia/agentsL2/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string; version: string }>
}

export async function PUT(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id, version } = await contexte.params
    const numero = Number(version)
    if (!Number.isFinite(numero) || numero < 1) {
      return NextResponse.json({ error: 'Numéro de version invalide.', code: 'VERSION_INVALIDE' }, { status: 400 })
    }
    const body = await request.json().catch(() => ({})) as { contenu?: unknown }
    const detail = await modifierBrouillonAgentAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      Math.floor(numero),
      body.contenu ?? body,
    )
    return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) })
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

// app/api/ia/admin/agents/[id]/versions/route.ts
// Création d'une nouvelle version BROUILLON d'un Agent (clonage d'une version).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { creerVersionBrouillonAgentAdmin } from '@/lib/ia/agentsL2/adminStore'
import { etatFlagsAgents, repondreErreurAgents } from '@/lib/ia/agentsL2/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function POST(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({})) as { sourceVersion?: unknown }
    const sourceVersion = typeof body.sourceVersion === 'number' && Number.isFinite(body.sourceVersion)
      ? Math.floor(body.sourceVersion)
      : undefined
    const detail = await creerVersionBrouillonAgentAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      sourceVersion,
    )
    return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) }, { status: 201 })
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

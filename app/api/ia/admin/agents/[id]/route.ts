// app/api/ia/admin/agents/[id]/route.ts
// Détail d'un Agent AERORISQ (versions, audit, utilisation) et modification
// de son identité (nom, description, domaine, tâche, confidentialité, priorité).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { detailAgentAdmin, modifierIdentiteAgentAdmin } from '@/lib/ia/agentsL2/adminStore'
import { etatFlagsAgents, repondreErreurAgents } from '@/lib/ia/agentsL2/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const detail = await detailAgentAdmin(auth.admin, id)
    return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) })
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

export async function PATCH(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({}))
    const detail = await modifierIdentiteAgentAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      body,
    )
    return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) })
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

// app/api/ia/admin/agents/route.ts
// Studio AERORISQ Agents (L2) : liste et création d'un Agent.
// Administration réservée au rôle `admin`.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { creerAgentAdmin, listerAgentsAdmin } from '@/lib/ia/agentsL2/adminStore'
import { etatFlagsAgents, repondreErreurAgents } from '@/lib/ia/agentsL2/adminHttp'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const agents = await listerAgentsAdmin(auth.admin)
    return NextResponse.json({
      agents,
      flags: await etatFlagsAgents(auth.admin),
      disponible: true,
    })
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const body = await request.json().catch(() => ({})) as { identite?: unknown; contenu?: unknown }
    const detail = await creerAgentAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      { identite: body.identite, contenu: body.contenu },
    )
    return NextResponse.json(
      { ...detail, flags: await etatFlagsAgents(auth.admin) },
      { status: 201 },
    )
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

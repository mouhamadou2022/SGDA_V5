// app/api/ia/admin/mcp/route.ts
// Studio AERORISQ MCP (L2) : état des outils (catalogue + activation +
// allowlist de rôles + audit) et bascule d'un outil. Administration admin.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { basculerOutilMcpAdmin, listerCoucheMcpAdmin } from '@/lib/ia/mcp/adminStore'
import { repondreErreurMcp } from '@/lib/ia/mcp/adminHttp'
import { ErreurMcp } from '@/lib/ia/mcp/executeur'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const couche = await listerCoucheMcpAdmin(auth.admin)
    return NextResponse.json({ ...couche, disponible: true })
  } catch (error) {
    return repondreErreurMcp(error)
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const body = await request.json().catch(() => ({})) as {
      nom?: unknown
      actif?: unknown
      rolesAutorises?: unknown
    }
    if (typeof body.nom !== 'string' || !body.nom.trim()) {
      throw new ErreurMcp('VALIDATION_ECHOUEE', 422, 'Nom d’outil MCP requis.')
    }
    const couche = await basculerOutilMcpAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      {
        nom: body.nom.trim(),
        actif: body.actif as boolean | undefined,
        rolesAutorises: body.rolesAutorises as string[] | undefined,
      },
    )
    return NextResponse.json(couche)
  } catch (error) {
    return repondreErreurMcp(error)
  }
}

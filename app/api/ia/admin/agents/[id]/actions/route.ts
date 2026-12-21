// app/api/ia/admin/agents/[id]/actions/route.ts
// Actions de cycle de vie d'un Agent : validation technique (non certifiante),
// activation, restauration et désactivation.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  activerOuRestaurerVersionAgentAdmin,
  desactiverAgentAdmin,
  ErreurAgentsAdmin,
  validerTechniquementVersionAgentAdmin,
} from '@/lib/ia/agentsL2/adminStore'
import { etatFlagsAgents, repondreErreurAgents } from '@/lib/ia/agentsL2/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function POST(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({})) as {
      action?: unknown
      version?: unknown
    }
    const action = typeof body.action === 'string' ? body.action : ''
    const version = typeof body.version === 'number' && Number.isFinite(body.version)
      ? Math.floor(body.version)
      : undefined
    const acteur = { userId: auth.ctx.userId, role: auth.ctx.role }

    if (action === 'desactiver') {
      const detail = await desactiverAgentAdmin(auth.admin, acteur, id, version)
      return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) })
    }

    if (version === undefined || version < 1) {
      throw new ErreurAgentsAdmin('VERSION_REQUISE', 400, 'Numéro de version requis pour cette action.')
    }

    if (action === 'valider_technique') {
      const detail = await validerTechniquementVersionAgentAdmin(auth.admin, acteur, id, version)
      return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) })
    }

    if (action === 'activer' || action === 'restaurer') {
      const detail = await activerOuRestaurerVersionAgentAdmin(auth.admin, acteur, id, version)
      return NextResponse.json({ ...detail, flags: await etatFlagsAgents(auth.admin) })
    }

    throw new ErreurAgentsAdmin('ACTION_INCONNUE', 400, 'Action Agent inconnue.')
  } catch (error) {
    return repondreErreurAgents(error)
  }
}

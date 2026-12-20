// app/api/ia/admin/skills/[id]/versions/route.ts
// Création d'une nouvelle version brouillon d'un Skill (copie d'une version
// existante). Aucune suppression physique de version n'est exposée.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { creerVersionBrouillonAdmin } from '@/lib/ia/skills/adminStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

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
    const detail = await creerVersionBrouillonAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      sourceVersion,
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() }, { status: 201 })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

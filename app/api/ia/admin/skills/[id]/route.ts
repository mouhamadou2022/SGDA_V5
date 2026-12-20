// app/api/ia/admin/skills/[id]/route.ts
// Détail d'un Skill AERORISQ (versions, audit, utilisation) et modification
// de son identité (nom, description, domaine, tâche, confidentialité, priorité).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { detailSkillAdmin, modifierIdentiteSkillAdmin } from '@/lib/ia/skills/adminStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const detail = await detailSkillAdmin(auth.admin, id)
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

export async function PATCH(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({}))
    const detail = await modifierIdentiteSkillAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      body,
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

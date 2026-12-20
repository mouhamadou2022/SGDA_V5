// app/api/ia/admin/skills/route.ts
// Studio AERORISQ Skills : liste du catalogue et création d'un Skill.
// Administration réservée au rôle `admin`. 503 SKILLS_DB_ABSENTE si la
// migration 19 n'est pas appliquée.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { creerSkillAdmin, listerSkillsAdmin } from '@/lib/ia/skills/adminStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const skills = await listerSkillsAdmin(auth.admin)
    return NextResponse.json({
      skills,
      flags: etatFlagsSkills(),
      disponible: true,
    })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const body = await request.json().catch(() => ({})) as { identite?: unknown; contenu?: unknown }
    const detail = await creerSkillAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      { identite: body.identite, contenu: body.contenu },
    )
    return NextResponse.json(
      { ...detail, flags: etatFlagsSkills() },
      { status: 201 },
    )
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

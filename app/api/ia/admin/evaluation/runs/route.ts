// app/api/ia/admin/evaluation/runs/route.ts
// Exécution d'une évaluation L1-Éval : une version de Skill évaluée sur les
// cas actifs d'un jeu, via l'AI Gateway uniquement et sous IA_SKILLS_ENABLED.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { executerEvaluationAdmin } from '@/lib/ia/skills/evalStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

export const maxDuration = 300

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const body = await request.json().catch(() => ({})) as {
      setId?: unknown
      skillId?: unknown
      version?: unknown
    }
    const version = typeof body.version === 'number' && Number.isFinite(body.version)
      ? Math.floor(body.version)
      : undefined
    const detail = await executerEvaluationAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      {
        setId: typeof body.setId === 'string' ? body.setId : '',
        skillId: typeof body.skillId === 'string' ? body.skillId : '',
        version,
      },
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() }, { status: 201 })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

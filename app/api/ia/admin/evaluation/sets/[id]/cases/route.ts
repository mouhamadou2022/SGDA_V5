// app/api/ia/admin/evaluation/sets/[id]/cases/route.ts
// Ajout d'un cas de test inspecteur à un jeu.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { creerCasEvaluationAdmin } from '@/lib/ia/skills/evalStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function POST(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const body = await request.json().catch(() => ({}))
    const detail = await creerCasEvaluationAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      body,
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() }, { status: 201 })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

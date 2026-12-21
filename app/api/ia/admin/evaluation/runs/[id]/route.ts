// app/api/ia/admin/evaluation/runs/[id]/route.ts
// Détail d'une exécution d'évaluation et de ses résultats par cas.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { detailExecutionEvaluationAdmin } from '@/lib/ia/skills/evalStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const detail = await detailExecutionEvaluationAdmin(auth.admin, id)
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

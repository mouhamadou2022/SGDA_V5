// app/api/ia/admin/evaluation/sets/[id]/cases/[caseId]/route.ts
// Modification et suppression d'un cas de test (suppression refusée s'il a
// déjà été évalué, pour préserver l'historique).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  modifierCasEvaluationAdmin,
  supprimerCasEvaluationAdmin,
} from '@/lib/ia/skills/evalStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string; caseId: string }>
}

export async function PATCH(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id, caseId } = await contexte.params
    const body = await request.json().catch(() => ({}))
    const detail = await modifierCasEvaluationAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      caseId,
      body,
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

export async function DELETE(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id, caseId } = await contexte.params
    const detail = await supprimerCasEvaluationAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
      caseId,
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

// app/api/ia/admin/evaluation/sets/[id]/route.ts
// Détail, modification et suppression d'un jeu de tests inspecteurs.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  detailJeuEvaluationAdmin,
  modifierJeuEvaluationAdmin,
  supprimerJeuEvaluationAdmin,
} from '@/lib/ia/skills/evalStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

interface ContexteRoute {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const detail = await detailJeuEvaluationAdmin(auth.admin, id)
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
    const detail = await modifierJeuEvaluationAdmin(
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

export async function DELETE(request: Request, contexte: ContexteRoute) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await contexte.params
    const resultat = await supprimerJeuEvaluationAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      id,
    )
    return NextResponse.json({ ...resultat, flags: etatFlagsSkills() })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

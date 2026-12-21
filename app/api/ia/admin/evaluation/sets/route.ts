// app/api/ia/admin/evaluation/sets/route.ts
// Studio AERORISQ Skills — L1-Éval : liste et création des jeux de tests
// inspecteurs. Administration réservée au rôle `admin`.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  creerJeuEvaluationAdmin,
  listerJeuxEvaluationAdmin,
} from '@/lib/ia/skills/evalStore'
import { etatFlagsSkills, repondreErreurSkills } from '@/lib/ia/skills/adminHttp'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const jeux = await listerJeuxEvaluationAdmin(auth.admin)
    return NextResponse.json({ jeux, flags: etatFlagsSkills(), disponible: true })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const body = await request.json().catch(() => ({}))
    const detail = await creerJeuEvaluationAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      body,
    )
    return NextResponse.json({ ...detail, flags: etatFlagsSkills() }, { status: 201 })
  } catch (error) {
    return repondreErreurSkills(error)
  }
}

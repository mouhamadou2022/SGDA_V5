// app/api/ia/admin/runtime-flags/route.ts
// Pilotage admin des flags runtime IA (IA_AGENTS_ENABLED / IA_MCP_ENABLED).
// - GET   : état effectif des flags (valeur Studio ou variable d'environnement).
// - PATCH : active/désactive un flag (surcharge persistée dans app_settings),
//           avec `null` pour revenir à la valeur d'environnement.
// Réservé au rôle admin, journalisé dans audit_logs (métadonnées uniquement).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  ErreurFlagsRuntime,
  lireFlagsRuntimeIa,
  majFlagsRuntimeIa,
} from '@/lib/ia/runtimeFlags'

function repondreErreurFlags(error: unknown): NextResponse {
  if (error instanceof ErreurFlagsRuntime) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    )
  }
  console.error(
    '[runtime-flags]',
    error instanceof Error ? error.message.slice(0, 160) : 'erreur',
  )
  return NextResponse.json(
    { error: 'Opération sur les flags IA impossible pour le moment.', code: 'ERREUR_FLAGS_IA' },
    { status: 500 },
  )
}

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const flags = await lireFlagsRuntimeIa(auth.admin)
    return NextResponse.json({ flags })
  } catch (error) {
    return repondreErreurFlags(error)
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const body = await request.json().catch(() => null)
    const flags = await majFlagsRuntimeIa(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role, email: auth.ctx.email },
      body,
    )
    return NextResponse.json({ flags })
  } catch (error) {
    return repondreErreurFlags(error)
  }
}

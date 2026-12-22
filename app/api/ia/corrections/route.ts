// app/api/ia/corrections/route.ts
// Enregistrement d'une correction utilisateur sur une réponse IA.
// Rôles autorisés : admin, inspector (le DG et les exploitants sont en lecture
// seule). La correction est active immédiatement (rôles de confiance ANACIM)
// et réversible par un administrateur via /api/ia/admin/corrections.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_CORRECTIONS } from '@/lib/ia/roles'
import {
  enregistrerCorrectionIa,
  ErreurCorrectionIa,
} from '@/lib/ia/corrections/memoireCorrections'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ROLES_IA_CORRECTIONS)
    if (!auth.ok) return auth.response

    let body: Record<string, unknown>
    try {
      body = await request.json() as Record<string, unknown>
    } catch {
      return NextResponse.json({ ok: false, error: 'Corps JSON invalide.' }, { status: 400 })
    }

    const correction = await enregistrerCorrectionIa(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      {
        question: String(body.question ?? ''),
        reponseIa: String(body.reponse_ia ?? body.reponseIa ?? ''),
        correction: String(body.correction ?? ''),
        module: typeof body.module === 'string' ? body.module : undefined,
        agentId: typeof body.agent_id === 'string'
          ? body.agent_id
          : typeof body.agentId === 'string' ? body.agentId : undefined,
        intention: typeof body.intention === 'string' ? body.intention : null,
        aerodromeId: typeof body.aerodrome_id === 'string'
          ? body.aerodrome_id
          : typeof body.aerodromeId === 'string' ? body.aerodromeId : null,
        contexte: body.contexte && typeof body.contexte === 'object' && !Array.isArray(body.contexte)
          ? body.contexte as Record<string, unknown>
          : {},
      },
    )

    return NextResponse.json({
      ok: true,
      stored: true,
      correction: {
        id: correction.id,
        statut: correction.statut,
        module: correction.module,
        agent_id: correction.agent_id,
      },
    })
  } catch (error) {
    if (error instanceof ErreurCorrectionIa) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message, ...(error.details ? { details: error.details } : {}) },
        { status: error.status },
      )
    }
    console.error('[ia/corrections]', error instanceof Error ? error.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ ok: false, error: 'Enregistrement de la correction impossible.' }, { status: 500 })
  }
}

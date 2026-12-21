// app/api/ia/actions/route.ts
// Décision d'action AERORISQ (Phase 2) : reçoit une demande d'action explicite,
// vérifie le rôle serveur (admin/inspector uniquement), fait choisir l'outil et
// ses paramètres par l'AI Gateway (JSON strict validé), puis renvoie la
// proposition. L'exécution reste côté client APRÈS confirmation humaine.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { estActionOutil } from '@/lib/ia/capacites/contexteApplication'
import { ROLES_ACTIONS_IA } from '@/lib/ia/actions/catalogue'
import { deciderActionServeur } from '@/lib/ia/actions/decisionServeur'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, [...ROLES_ACTIONS_IA])
    if (!auth.ok) return auth.response

    let body: Record<string, unknown>
    try {
      body = await request.json() as Record<string, unknown>
    } catch {
      return NextResponse.json({ ok: false, code: 'JSON_INVALIDE', error: 'Corps JSON invalide.' }, { status: 400 })
    }

    const question = typeof body?.question === 'string' ? body.question.trim() : ''
    if (!question) {
      return NextResponse.json({ ok: false, code: 'QUESTION_MANQUANTE', error: 'Question requise.' }, { status: 400 })
    }
    if (question.length > 2000) {
      return NextResponse.json({ ok: false, code: 'QUESTION_TROP_LONGUE', error: 'Question trop longue (2000 caractères max).' }, { status: 400 })
    }
    if (!estActionOutil(question)) {
      return NextResponse.json(
        { ok: false, code: 'PAS_UNE_ACTION', error: 'Cette demande ne correspond pas à une action outil.' },
        { status: 422 },
      )
    }

    const resultat = await deciderActionServeur({
      admin: auth.admin,
      userId: auth.ctx.userId,
      userRole: auth.ctx.role,
      question,
      historique: Array.isArray(body?.historique)
        ? body.historique as Array<{ role?: unknown; content?: unknown }>
        : undefined,
      aerodromeNom: typeof body?.aerodromeNom === 'string' ? body.aerodromeNom.trim() : undefined,
      contexte: typeof body?.contexte === 'string' ? body.contexte.trim() : undefined,
      signal: request.signal,
    })

    if (!resultat.ok || !resultat.decision) {
      const status = resultat.code === 'ROLE_NON_AUTORISE' ? 403 : 502
      return NextResponse.json(
        { ok: false, code: resultat.code || 'DECISION_INDISPONIBLE', error: resultat.error || 'Décision indisponible.' },
        { status },
      )
    }

    return NextResponse.json(resultat)
  } catch (error) {
    if (request.signal?.aborted) {
      return NextResponse.json({ ok: false, code: 'ANNULE', error: 'Requête annulée.' }, { status: 499 })
    }
    console.error('[ia/actions] Erreur:', error instanceof Error ? error.message.slice(0, 160) : 'erreur')
    return NextResponse.json(
      { ok: false, code: 'ERREUR_SERVEUR', error: 'Décision d’action indisponible.' },
      { status: 500 },
    )
  }
}

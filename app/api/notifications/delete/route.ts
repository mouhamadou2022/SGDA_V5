// app/api/notifications/delete/route.ts
// Suppression des notifications par leur propriétaire uniquement.
//   - { ids: string[] } : supprime les notifications demandées (les siennes)
//   - { readOnly: true } : purge automatique des notifications lues, sauf
//     alertes exigeant un accusé tant qu'elles ne sont pas acquittées (R4).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request)
    if (!auth.ok) return auth.response
    const userId = auth.ctx.userId
    if (!userId) {
      return NextResponse.json({ error: 'Compte applicatif introuvable' }, { status: 403 })
    }

    let body: { ids?: unknown; readOnly?: unknown } = {}
    try { body = await request.json() } catch { /* corps vide */ }

    if (body.readOnly === true) {
      const { data: lignes, error: selectErr } = await auth.admin
        .from('notifications')
        .select('id, exige_accuse, accuse_reception')
        .eq('user_id', userId)
        .not('read_at', 'is', null)
        .limit(5000)
      if (selectErr) return NextResponse.json({ error: selectErr.message }, { status: 500 })
      const ids = (lignes || [])
        .filter((n) => !(n.exige_accuse && !n.accuse_reception))
        .map((n) => n.id)
      if (ids.length === 0) return NextResponse.json({ ok: true, deleted: 0, readOnly: true })
      const { error } = await auth.admin
        .from('notifications')
        .delete()
        .eq('user_id', userId)
        .in('id', ids)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ ok: true, deleted: ids.length, readOnly: true })
    }

    const ids = Array.isArray(body.ids)
      ? body.ids
          .filter((id): id is string => typeof id === 'string' && UUID_RE.test(id.trim()))
          .map((id) => id.trim())
          .slice(0, 500)
      : []
    if (ids.length === 0) {
      return NextResponse.json({ error: 'Aucune notification à supprimer' }, { status: 400 })
    }
    const { error } = await auth.admin
      .from('notifications')
      .delete()
      .eq('user_id', userId)
      .in('id', ids)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, deleted: ids.length })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    )
  }
}

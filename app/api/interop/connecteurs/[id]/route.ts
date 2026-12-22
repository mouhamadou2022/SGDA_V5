// app/api/interop/connecteurs/[id]/route.ts
// Mise à jour / révocation / suppression d'un connecteur (admin uniquement).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  modifierConnecteurInterop,
  supprimerConnecteurInterop,
} from '@/lib/datastore/interopConnecteurs'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await context.params
    let body: Record<string, unknown>
    try { body = await request.json() as Record<string, unknown> } catch {
      return NextResponse.json({ error: 'Corps JSON invalide.' }, { status: 400 })
    }
    const res = await modifierConnecteurInterop(id, {
      ...(typeof body.nom === 'string' ? { nom: body.nom } : {}),
      ...(typeof body.description === 'string' ? { description: body.description } : {}),
      ...(body.scopes !== undefined ? { scopes: body.scopes } : {}),
      ...(typeof body.actif === 'boolean' ? { actif: body.actif } : {}),
      ...(body.expire_le !== undefined ? { expire_le: typeof body.expire_le === 'string' && body.expire_le ? body.expire_le : null } : {}),
      ...(body.aerodrome_id !== undefined ? { aerodrome_id: typeof body.aerodrome_id === 'string' && body.aerodrome_id ? body.aerodrome_id : null } : {}),
    })
    if (res.error) {
      return NextResponse.json(
        { error: res.error === 'TABLE_ABSENTE' ? 'Migration SQL 26 requise.' : res.error },
        { status: res.error === 'INTROUVABLE' ? 404 : 422 },
      )
    }
    return NextResponse.json({ ok: true, connecteur: res.data })
  } catch (e) {
    console.error('[interop/connecteurs/id] PATCH', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Mise à jour du connecteur impossible.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const { id } = await context.params
    const res = await supprimerConnecteurInterop(id)
    if (res.error) {
      return NextResponse.json(
        { error: res.error === 'TABLE_ABSENTE' ? 'Migration SQL 26 requise.' : res.error },
        { status: 500 },
      )
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[interop/connecteurs/id] DELETE', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Suppression du connecteur impossible.' }, { status: 500 })
  }
}

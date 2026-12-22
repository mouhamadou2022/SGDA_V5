// app/api/interop/connecteurs/route.ts
// Administration des connecteurs d'interopérabilité (admin uniquement).
// Le jeton brut n'est renvoyé qu'une seule fois, à la création.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  creerConnecteurInterop,
  listerConnecteursInterop,
} from '@/lib/datastore/interopConnecteurs'
import { LIBELLES_SCOPES_INTEROP, SCOPES_INTEROP } from '@/lib/interop/connecteurs'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const res = await listerConnecteursInterop()
    if (res.error) {
      return NextResponse.json(
        {
          connecteurs: [],
          disponible: res.error !== 'TABLE_ABSENTE',
          error: res.error === 'TABLE_ABSENTE'
            ? 'Migration SQL 26 requise pour l’interopérabilité.'
            : res.error,
        },
        { status: res.error === 'TABLE_ABSENTE' ? 200 : 500 },
      )
    }
    return NextResponse.json({
      connecteurs: res.data || [],
      scopesDisponibles: SCOPES_INTEROP.map(s => ({ id: s, label: LIBELLES_SCOPES_INTEROP[s] })),
      disponible: true,
    })
  } catch (e) {
    console.error('[interop/connecteurs] GET', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Chargement des connecteurs impossible.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    let body: Record<string, unknown>
    try { body = await request.json() as Record<string, unknown> } catch {
      return NextResponse.json({ error: 'Corps JSON invalide.' }, { status: 400 })
    }
    const res = await creerConnecteurInterop({
      nom: String(body.nom || ''),
      description: typeof body.description === 'string' ? body.description : '',
      aerodrome_id: typeof body.aerodrome_id === 'string' && body.aerodrome_id ? body.aerodrome_id : null,
      scopes: body.scopes,
      expire_le: typeof body.expire_le === 'string' && body.expire_le ? body.expire_le : null,
      created_by: auth.ctx.userId,
    })
    if (res.error || !res.data) {
      return NextResponse.json(
        { error: res.error === 'TABLE_ABSENTE' ? 'Migration SQL 26 requise pour l’interopérabilité.' : (res.error || 'Création impossible.') },
        { status: res.error === 'TABLE_ABSENTE' ? 503 : 422 },
      )
    }
    return NextResponse.json({
      ok: true,
      connecteur: res.data.connecteur,
      jeton: res.data.jeton,
      avertissement: 'Ce jeton n’est affiché qu’une seule fois. Conservez-le de manière sécurisée.',
    }, { status: 201 })
  } catch (e) {
    console.error('[interop/connecteurs] POST', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Création du connecteur impossible.' }, { status: 500 })
  }
}

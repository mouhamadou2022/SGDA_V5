// app/api/ia/admin/corrections/route.ts
// Gouvernance admin des corrections IA : lister, valider, rejeter, supprimer
// ou remettre en attente. Réservé au rôle admin (service_role).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  basculerCorrectionIaAdmin,
  ErreurCorrectionIa,
  listerCorrectionsIaAdmin,
  type StatutCorrectionIa,
} from '@/lib/ia/corrections/memoireCorrections'

export const dynamic = 'force-dynamic'

const STATUTS: Array<StatutCorrectionIa | 'toutes'> = ['toutes', 'en_attente', 'validee', 'rejetee']

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    const url = new URL(request.url)
    const statutBrut = url.searchParams.get('statut') || 'toutes'
    const statut = (STATUTS as string[]).includes(statutBrut)
      ? statutBrut as StatutCorrectionIa | 'toutes'
      : 'toutes'
    const data = await listerCorrectionsIaAdmin(auth.admin, { statut })
    return NextResponse.json({ ...data, disponible: true })
  } catch (error) {
    if (error instanceof ErreurCorrectionIa) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[ia/admin/corrections] GET', error instanceof Error ? error.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Chargement des corrections IA impossible.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response
    let body: Record<string, unknown>
    try {
      body = await request.json() as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'Corps JSON invalide.' }, { status: 400 })
    }
    const id = typeof body.id === 'string' ? body.id.trim() : ''
    const action = body.action
    if (!id || !['valider', 'rejeter', 'supprimer', 'reouvrir'].includes(String(action))) {
      return NextResponse.json({ error: 'id et action (valider, rejeter, supprimer, reouvrir) requis.' }, { status: 422 })
    }
    await basculerCorrectionIaAdmin(
      auth.admin,
      { userId: auth.ctx.userId, role: auth.ctx.role },
      {
        id,
        action: action as 'valider' | 'rejeter' | 'supprimer' | 'reouvrir',
        motif: typeof body.motif === 'string' ? body.motif : undefined,
      },
    )
    const data = await listerCorrectionsIaAdmin(auth.admin)
    return NextResponse.json({ ok: true, ...data })
  } catch (error) {
    if (error instanceof ErreurCorrectionIa) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[ia/admin/corrections] POST', error instanceof Error ? error.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Mise à jour de la correction IA impossible.' }, { status: 500 })
  }
}

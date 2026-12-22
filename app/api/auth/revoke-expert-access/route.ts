// app/api/auth/revoke-expert-access/route.ts
// Révoque les accès temporaires des experts externes (codes d'accès type EX
// + comptes temporaires). Appelé à la signature du rapport final, avec repli
// de sécurité dans /api/auth/login-code (qui vérifie aussi le dossier).

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin', 'inspector'])
    if (!auth.ok) return auth.response
    const admin = auth.admin

    const body = await request.json().catch(() => ({}))
    const acces: unknown[] = Array.isArray(body?.acces) ? body.acces : []
    if (acces.length === 0) {
      return NextResponse.json({ error: 'Liste d’accès requise' }, { status: 400 })
    }

    const now = new Date().toISOString()
    let codesRevoques = 0
    let comptesDesactives = 0

    for (const brut of acces) {
      if (!brut || typeof brut !== 'object') continue
      const item = brut as Record<string, unknown>
      const email = typeof item.email === 'string' ? item.email.trim().toLowerCase() : ''
      if (!email) continue

      const { data: codes } = await admin
        .from('codes_acces')
        .select('id')
        .eq('code_type', 'EX')
        .eq('email', email)
        .eq('statut', 'actif')
      if (Array.isArray(codes) && codes.length > 0) {
        const ids = codes.map(c => c.id).filter(Boolean)
        if (ids.length > 0) {
          await admin.from('codes_acces').update({ statut: 'revogue' }).in('id', ids)
          codesRevoques += ids.length
        }
      }

      const { data: users } = await admin
        .from('utilisateurs')
        .select('id')
        .eq('email', email)
        .eq('type_inspecteur', 'expert_externe')
        .is('deleted_at', null)
      if (Array.isArray(users) && users.length > 0) {
        const ids = users.map(u => u.id).filter(Boolean)
        if (ids.length > 0) {
          await admin
            .from('utilisateurs')
            .update({ statut: 'inactif', deleted_at: now, updated_at: now })
            .in('id', ids)
          comptesDesactives += ids.length
        }
      }
    }

    return NextResponse.json({
      success: true,
      codes_revoques: codesRevoques,
      comptes_desactives: comptesDesactives,
    })
  } catch (error: unknown) {
    console.error('[revoke-expert-access] Erreur:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erreur serveur' },
      { status: 500 },
    )
  }
}

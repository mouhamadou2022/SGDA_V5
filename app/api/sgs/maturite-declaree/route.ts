// app/api/sgs/maturite-declaree/route.ts
// Enregistre la maturité SGS déclarée par l'exploitant (auto-évaluation
// transmise) dans aerodromes.maturite_sgs_detaille.declaree, sans toucher à
// la maturité officielle (constatée) ni au crédit SGS.
// Écriture via service_role après vérification du JWT et du périmètre.

import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { attacherMaturiteDeclaree } from '@/lib/sgs/maturiteContinue'

const ROLES_AUTORISES = ['dg_operator', 'focal_operator', 'staff_operator', 'admin', 'inspector'] as const

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ROLES_AUTORISES)
    if (!auth.ok) return auth.response
    const { ctx, admin } = auth

    const body = (await req.json()) as {
      aerodrome_id?: string
      campagne_id?: string
      titre?: string
      score_sgs?: number
      date?: string
    }
    const aerodromeId = String(body?.aerodrome_id || '').trim()
    const score = Number(body?.score_sgs)
    if (!aerodromeId || !Number.isFinite(score) || score < 0 || score > 100) {
      return NextResponse.json({ error: 'aerodrome_id et score_sgs (0-100) requis' }, { status: 400 })
    }
    const estExploitant = ['dg_operator', 'focal_operator', 'staff_operator'].includes(String(ctx.role))
    if (estExploitant && ctx.aerodromeId !== aerodromeId) {
      return NextResponse.json({ error: 'Aérodrome hors de votre périmètre' }, { status: 403 })
    }

    const { data: aero, error: readErr } = await admin
      .from('aerodromes')
      .select('maturite_sgs_detaille')
      .eq('id', aerodromeId)
      .maybeSingle()
    if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
    if (!aero) return NextResponse.json({ error: 'Aérodrome introuvable' }, { status: 404 })

    const detail = attacherMaturiteDeclaree(aero.maturite_sgs_detaille as never, {
      scoreGlobal: score,
      date: body.date || new Date().toISOString(),
      campagneId: body.campagne_id,
      titre: body.titre,
      source: 'auto_evaluation',
    })
    const { error: updErr } = await admin
      .from('aerodromes')
      .update({ maturite_sgs_detaille: detail, updated_at: new Date().toISOString() })
      .eq('id', aerodromeId)
    if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 })

    return NextResponse.json({ ok: true, declaree: detail.declaree })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur inconnue'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

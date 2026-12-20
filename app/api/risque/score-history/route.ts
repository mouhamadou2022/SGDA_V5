// app/api/risque/score-history/route.ts
// Persistance d'un point d'historique de score (score_history).
//
// La table score_history n'a pas de policy RLS d'écriture pour le client
// (l'insert direct via la clé anon renvoyait 403). On écrit ici avec la clé
// service_role — même schéma que /api/evenements — et le client reste en
// best-effort : un échec d'historisation ne bloque jamais un calcul de score.

import { NextRequest, NextResponse } from 'next/server'
import { canonicaliserHistoriqueQuotidien } from '@/lib/risque'
import { requireAuth } from '@/lib/api/serverAuth'

async function getSb() {
  const { createClient } = await import('@supabase/supabase-js')
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
}

interface ScoreHistoryPayload {
  aerodrome_id?: string
  score_global?: number
  c1?: number | null
  c2?: number | null
  c3?: number | null
  c4?: number | null
  c5?: number | null
  niveau?: string | null
  tendance?: string | null
  computed_at?: string
}

/**
 * Série canonique (un point par jour UTC) pour un aérodrome.
 * Utilisée par le store avant recalcul pour aligner ses prédictions sur le
 * cron (qui lit déjà score_history).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req)
    if (!auth.ok) return auth.response
    const aerodromeId = new URL(req.url).searchParams.get('aerodrome_id')
    if (!aerodromeId) {
      return NextResponse.json({ error: 'aerodrome_id requis' }, { status: 400 })
    }
    const sb = await getSb()
    if (!sb) return NextResponse.json({ error: 'Supabase non configuré' }, { status: 500 })
    const { data, error } = await sb
      .from('score_history')
      .select('score_global, c1, c2, c3, c4, c5, computed_at')
      .eq('aerodrome_id', aerodromeId)
      .order('computed_at', { ascending: true })
      .limit(2000)
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    const points = (data || [])
      .map((s: Record<string, unknown>) => ({
        date: String(s.computed_at || ''),
        score: Number(s.score_global),
        c1: s.c1 != null ? Number(s.c1) : undefined,
        c2: s.c2 != null ? Number(s.c2) : undefined,
        c3: s.c3 != null ? Number(s.c3) : undefined,
        c4: s.c4 != null ? Number(s.c4) : undefined,
        c5: s.c5 != null ? Number(s.c5) : undefined,
      }))
      .filter((p: { date: string; score: number }) => p.date && Number.isFinite(p.score))
    const canonique = canonicaliserHistoriqueQuotidien(points).slice(-365)
    return NextResponse.json({ ok: true, points: canonique })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req)
    if (!auth.ok) return auth.response
    const p = (await req.json()) as ScoreHistoryPayload
    if (!p?.aerodrome_id || typeof p.score_global !== 'number' || !Number.isFinite(p.score_global)) {
      return NextResponse.json({ error: 'aerodrome_id et score_global (numérique) requis' }, { status: 400 })
    }

    const sb = await getSb()
    if (!sb) return NextResponse.json({ error: 'Supabase non configuré' }, { status: 500 })

    const payload = {
      aerodrome_id: p.aerodrome_id,
      score_global: p.score_global,
      c1: p.c1 ?? null,
      c2: p.c2 ?? null,
      c3: p.c3 ?? null,
      c4: p.c4 ?? null,
      c5: p.c5 ?? null,
      niveau: p.niveau ?? null,
      tendance: p.tendance ?? null,
      computed_at: p.computed_at ?? new Date().toISOString(),
    }

    // Dédup serveur (même règle que le cron) : deux recalculs concurrents
    // (StrictMode, onglets) partaient du même « dernier score » côté client et
    // inséraient deux points identiques — bruit dans vélocité/CUSUM/HMM.
    const { data: dernier } = await sb
      .from('score_history')
      .select('score_global')
      .eq('aerodrome_id', p.aerodrome_id)
      .order('computed_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (dernier && Number(dernier.score_global) === p.score_global) {
      return NextResponse.json({ ok: true, skipped: 'same_score' })
    }

    const { error } = await sb.from('score_history').insert(payload)
    if (error) {
      console.error('[score-history] Insert refusé:', error.message)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur inconnue'
    console.error('[score-history] Exception:', message)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

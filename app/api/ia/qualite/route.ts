// app/api/ia/qualite/route.ts
// Tableau de bord qualité IA par workflow (admin / DG ANACIM) :
// logs AI Gateway agrégés (volume, succès, latence, tokens, local/cloud),
// évaluations Skills récentes, corrections et votes de feedback.
// Aucun prompt ni contenu de réponse n'est lu.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  agregerQualiteIA,
  type LogQualiteIA,
  type StatistiquesQualiteIA,
} from '@/lib/ia/qualite/statistiques'

export const dynamic = 'force-dynamic'

const CHAMPS_LOG = 'created_at,tache,agent_id,mode,statut,duree_ms,tokens_total,code_erreur'

async function chargerLogs(admin: any, debut: string, max = 5000): Promise<{ logs: LogQualiteIA[]; disponible: boolean }> {
  const logs: LogQualiteIA[] = []
  const taille = 1000
  try {
    for (let page = 0; page < Math.ceil(max / taille); page++) {
      const from = page * taille
      const { data, error } = await admin
        .from('ia_gateway_logs')
        .select(CHAMPS_LOG)
        .gte('created_at', debut)
        .order('created_at', { ascending: false })
        .range(from, from + taille - 1)
      if (error) {
        const absente = error.code === '42P01' || /ia_gateway_logs.*does not exist/i.test(error.message || '')
        return { logs, disponible: !absente }
      }
      const lignes = Array.isArray(data) ? data as LogQualiteIA[] : []
      logs.push(...lignes)
      if (lignes.length < taille) break
    }
  } catch {
    return { logs, disponible: false }
  }
  return { logs, disponible: true }
}

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin', 'dg_anacim'])
    if (!auth.ok) return auth.response

    const url = new URL(request.url)
    const joursBruts = Number(url.searchParams.get('jours') || 30)
    const jours = Number.isFinite(joursBruts) ? Math.max(1, Math.min(180, Math.floor(joursBruts))) : 30
    const debut = new Date(Date.now() - jours * 86400000).toISOString()

    const { logs, disponible } = await chargerLogs(auth.admin, debut)
    const stats: StatistiquesQualiteIA = agregerQualiteIA(logs, { jours })

    // Évaluations Skills récentes
    const evalParSkill: Array<{ skillId: string; nb: number; scoreMoyen: number | null; derniereDate: string | null }> = []
    let evalTotal = 0
    try {
      const { data: runs } = await auth.admin
        .from('ia_eval_runs')
        .select('skill_id, score_global, statut, created_at')
        .order('created_at', { ascending: false })
        .limit(200)
      const parSkill = new Map<string, { scores: number[]; nb: number; derniere: string | null }>()
      for (const r of Array.isArray(runs) ? runs as Array<Record<string, unknown>> : []) {
        const skill = String(r.skill_id || 'inconnu')
        const courant = parSkill.get(skill) || { scores: [], nb: 0, derniere: null }
        courant.nb++
        if (typeof r.score_global === 'number') courant.scores.push(r.score_global)
        if (!courant.derniere && typeof r.created_at === 'string') courant.derniere = r.created_at
        parSkill.set(skill, courant)
        evalTotal++
      }
      for (const [skillId, v] of parSkill.entries()) {
        evalParSkill.push({
          skillId,
          nb: v.nb,
          scoreMoyen: v.scores.length > 0 ? Math.round(v.scores.reduce((s, n) => s + n, 0) / v.scores.length) : null,
          derniereDate: v.derniere,
        })
      }
      evalParSkill.sort((a, b) => b.nb - a.nb)
    } catch { /* tables absentes : best-effort */ }

    // Corrections et votes de feedback
    const corrections = { total: 0, validees: 0, rejetees: 0, en_attente: 0 }
    try {
      const { data } = await auth.admin.from('ia_corrections').select('statut').limit(2000)
      for (const c of Array.isArray(data) ? data as Array<{ statut?: string }> : []) {
        corrections.total++
        if (c.statut === 'validee') corrections.validees++
        else if (c.statut === 'rejetee') corrections.rejetees++
        else corrections.en_attente++
      }
    } catch { /* table absente */ }

    const votes = { total: 0, up: 0, down: 0 }
    try {
      const { data } = await auth.admin.from('ia_training_dataset').select('vote').limit(2000)
      for (const v of Array.isArray(data) ? data as Array<{ vote?: string | null }> : []) {
        votes.total++
        if (v.vote === 'up') votes.up++
        else if (v.vote === 'down') votes.down++
      }
    } catch { /* table absente */ }

    return NextResponse.json({
      disponible,
      ...stats,
      eval: { total: evalTotal, parSkill: evalParSkill.slice(0, 20) },
      corrections,
      votes,
    })
  } catch (e) {
    console.error('[ia/qualite]', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Tableau de bord qualité IA indisponible.' }, { status: 500 })
  }
}

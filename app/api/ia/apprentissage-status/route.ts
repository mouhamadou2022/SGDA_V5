// app/api/ia/apprentissage-status/route.ts
// Lecture serveur (service_role) du tableau de bord d'apprentissage.
// Pourquoi une route : prediction_suivi est protégé par RLS sans policy de
// lecture anon, et ia_thresholds filtre par get_user_role() (l'auth applicatif
// n'est pas l'auth Supabase) → le client lisait 0 en permanence. La route
// renvoie les mêmes compteurs que lib/ia/apprentissageStatus.ts, côté serveur.

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { PLAN_APPRENTISSAGE } from '@/lib/ia/predictionLearning'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'

async function compter(
  sb: any,
  table: string,
  filtre?: (q: any) => any,
): Promise<number | null> {
  try {
    let q: any = sb.from(table).select('id', { count: 'exact', head: true })
    if (filtre) q = filtre(q)
    const { count, error } = await q
    if (error) return null
    return count ?? null
  } catch {
    return null
  }
}

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ROLES_IA_ANACIM)
    if (!auth.ok) return auth.response
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ error: 'Configuration serveur manquante' }, { status: 500 })
    }
    const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    const [exemples, paires, preuves, rapports, evalPac, suivis, ml, suivies, verifiees, thRes, logsRes] = await Promise.all([
      compter(sb, 'ia_training_dataset'),
      compter(sb, 'ia_training_dataset', (q: any) => q.eq('module', 'ecart-resolu')),
      compter(sb, 'ia_training_dataset', (q: any) => q.eq('module', 'preuve-transcrite')),
      compter(sb, 'ia_training_dataset', (q: any) => q.eq('module', 'rapport-transmis')),
      compter(sb, 'ia_training_dataset', (q: any) => q.eq('module', 'pac-mise-en-oeuvre')),
      compter(sb, 'ia_training_dataset', (q: any) => q.eq('module', 'suivi-ecart')),
      compter(sb, 'ml_samples'),
      compter(sb, 'prediction_suivi'),
      compter(sb, 'prediction_suivi', (q: any) => q.or('verifie_3m.eq.true,verifie_6m.eq.true')),
      sb.from('ia_thresholds').select('parametre, valeur').like('parametre', 'pred\\_%'),
      sb
        .from('ia_training_logs')
        .select('type, run_at, resume')
        .order('run_at', { ascending: false })
        .limit(200),
    ])

    const map = new Map(
      ((thRes?.data || []) as Array<{ parametre: string; valeur: number }>).map(r => [r.parametre, Number(r.valeur)]),
    )
    const v = (k: string) => (map.has(k) ? map.get(k)! : null)
    const precision = {
      n3m: v('pred_3m_n'), mae3m: v('pred_3m_mae'), biais3m: v('pred_3m_biais'),
      n6m: v('pred_6m_n'), mae6m: v('pred_6m_mae'), biais6m: v('pred_6m_biais'),
    }
    const dataset = {
      exemplesValides: exemples,
      pairesEcarts: paires,
      preuvesTranscrites: preuves,
      rapportsTransmis: rapports,
      evaluationsPac: evalPac,
      suivisEcarts: suivis,
      mlSamples: ml,
      predictionsSuivies: suivies,
      predictionsVerifiees: verifiees,
    }
    const parType = new Map<string, { run_at: string; resume: Record<string, unknown> | null }>()
    for (const r of ((logsRes?.data || []) as Array<{ type: string; run_at: string; resume: Record<string, unknown> | null }>)) {
      if (!parType.has(r.type)) parType.set(r.type, { run_at: r.run_at, resume: r.resume })
    }
    const runs = PLAN_APPRENTISSAGE.map(b => {
      const trouve = parType.get(b.job)
      return { job: b.job, dernierRun: trouve?.run_at || null, resume: trouve?.resume || null }
    })

    return NextResponse.json({ precision, dataset, runs, modelesLocaux: [] })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

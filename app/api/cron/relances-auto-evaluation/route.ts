// app/api/cron/relances-auto-evaluation/route.ts
// Relances quotidiennes des campagnes d'auto-évaluation exploitant :
// J-7, J-1 et retard. Notifie les rôles exploitants de l'aérodrome concerné
// (point focal + DG exploitant en information). Idempotent grâce à
// `rappels_envoyes` sur la campagne.
// Protection : CRON_SECRET (comme les autres crons).

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import {
  dateEffectiveCampagne,
  jalonRappelCampagne,
  joursRestants,
} from '@/lib/exploitant/campagnesAutoEvaluation'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization')
    let urlSecret: string | null = null
    try { urlSecret = new URL(request.url).searchParams.get('secret') } catch { /* URL relative */ }
    const cronSecret = process.env.CRON_SECRET
    if (cronSecret && authHeader !== `Bearer ${cronSecret}` && urlSecret !== cronSecret) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json({ error: 'Configuration serveur manquante' }, { status: 500 })
    }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    const { data: campagnes, error } = await admin
      .from('self_assessment_campaigns')
      .select('*')
      .in('statut', ['planifiee', 'confirmee', 'en_cours'])
      .order('date_cible', { ascending: true })
      .limit(500)
    if (error) {
      if ((error as { code?: string }).code === '42P01') {
        return NextResponse.json({ ok: true, ignore: 'table campagne absente (migration SQL 24)' })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    let envoyees = 0
    let campagnesTraitees = 0
    for (const campagne of Array.isArray(campagnes) ? campagnes : []) {
      const jalon = jalonRappelCampagne(campagne as any)
      if (!jalon) continue
      const deja = campagne.rappels_envoyes && typeof campagne.rappels_envoyes === 'object'
        ? (campagne.rappels_envoyes as Record<string, boolean>)[jalon]
        : false
      if (deja) continue

      const { data: exploitants } = await admin
        .from('utilisateurs')
        .select('id, role')
        .eq('aerodrome_id', campagne.aerodrome_id)
        .in('role', ['focal_operator', 'dg_operator'])
        .eq('statut', 'actif')
      const destinataires = Array.isArray(exploitants) ? exploitants : []
      if (destinataires.length === 0) continue

      const jours = joursRestants(dateEffectiveCampagne(campagne as any))
      const { data: aerodrome } = await admin
        .from('aerodromes')
        .select('code_oaci')
        .eq('id', campagne.aerodrome_id)
        .maybeSingle()
      const code = aerodrome?.code_oaci || ''
      const message = jalon === 'retard'
        ? `L'auto-évaluation « ${campagne.titre} » (${code}) devait être transmise le ${dateEffectiveCampagne(campagne as any).slice(0, 10)}. Elle est en retard${jours !== null ? ` de ${-jours} jour(s)` : ''}.`
        : jalon === 'j1'
          ? `Rappel : l'auto-évaluation « ${campagne.titre} » (${code}) est attendue demain ou aujourd'hui.`
          : `Rappel : l'auto-évaluation « ${campagne.titre} » (${code}) est attendue dans ${jours ?? 7} jour(s).`

      const now = new Date().toISOString()
      const lignes = destinataires.map(u => ({
        id: crypto.randomUUID(),
        user_id: u.id,
        type: jalon === 'retard' ? 'warning' : 'info',
        title: `Auto-évaluation — ${code || campagne.titre}`,
        message,
        canal: 'in_app',
        data: { module: 'operator-planning', campagne_id: campagne.id },
        sent_at: now,
      }))
      const { error: notifError } = await admin.from('notifications').insert(lignes)
      if (notifError) {
        console.warn('[cron/relances-auto-evaluation] notifications:', notifError.message)
        continue
      }
      const rappels = {
        ...(campagne.rappels_envoyes && typeof campagne.rappels_envoyes === 'object' ? campagne.rappels_envoyes : {}),
        [jalon]: true,
      }
      await admin
        .from('self_assessment_campaigns')
        .update({ rappels_envoyes: rappels, updated_at: now })
        .eq('id', campagne.id)
      envoyees += lignes.length
      campagnesTraitees++
    }

    return NextResponse.json({ ok: true, campagnes_traitees: campagnesTraitees, notifications_envoyees: envoyees })
  } catch (e) {
    console.error('[cron/relances-auto-evaluation]', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Erreur relances auto-évaluation' }, { status: 500 })
  }
}

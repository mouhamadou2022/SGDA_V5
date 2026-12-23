// app/api/cron/escalades-notifications/route.ts
// Cron serveur : escalade vers le chef SNA des alertes exigeant un accusé de
// réception et restées sans prise en compte sous délai (critique 24 h, élevé 72 h).
// Complète le contrôle client (déclenché seulement quand Écarts & PAC est ouvert).

import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import {
  messageEscaladeNotification,
  notificationsAEscalader,
  type NotificationEscaladeCandidate,
} from '@/lib/services/escaladesNotifications'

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

    const { data: candidatsBruts, error: errNotifs } = await admin
      .from('notifications')
      .select('id, title, message, sent_at, link, exige_accuse, accuse_reception, data')
      .eq('exige_accuse', true)
      .is('accuse_reception', null)
      .order('sent_at', { ascending: true })
      .limit(500)
    if (errNotifs) {
      return NextResponse.json({ error: errNotifs.message }, { status: 500 })
    }

    const candidats = (candidatsBruts || []) as NotificationEscaladeCandidate[]
    const aEscalader = notificationsAEscalader(candidats)
    if (aEscalader.length === 0) {
      return NextResponse.json({ ok: true, escaladees: 0 })
    }

    const { data: chefSna } = await admin
      .from('utilisateurs')
      .select('id')
      .eq('poste', 'chef_sna')
      .eq('statut', 'actif')
      .limit(1)
      .maybeSingle()
    if (!chefSna?.id) {
      return NextResponse.json({ ok: true, escaladees: 0, ignore: 'aucun chef SNA actif' })
    }

    let escaladees = 0
    const maintenant = new Date().toISOString()
    for (const n of aEscalader) {
      const data = n.data && typeof n.data === 'object' ? n.data : {}
      const moduleCible = typeof (data as { module?: unknown }).module === 'string'
        ? String((data as { module?: unknown }).module)
        : 'notifications'
      const { error: insertErr } = await admin.from('notifications').insert({
        id: crypto.randomUUID(),
        user_id: chefSna.id,
        type: 'danger',
        title: 'Alerte critique sans accusé - escalade',
        message: messageEscaladeNotification(n),
        canal: 'in_app',
        data: { module: moduleCible, escalade_de: n.id },
        sent_at: maintenant,
      })
      if (insertErr) {
        console.warn('[cron/escalades-notifications] insert:', insertErr.message)
        continue
      }
      const { error: updateErr } = await admin
        .from('notifications')
        .update({ data: { ...data, escaladee: true, escaladee_le: maintenant } })
        .eq('id', n.id)
      if (updateErr) {
        console.warn('[cron/escalades-notifications] update:', updateErr.message)
      }
      escaladees++
    }

    return NextResponse.json({ ok: true, escaladees })
  } catch (e) {
    console.error('[cron/escalades-notifications]', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Erreur escalades notifications' }, { status: 500 })
  }
}

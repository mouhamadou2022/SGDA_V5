// app/api/interop/v1/etat-aerodrome/route.ts
// API d'interopérabilité encadrée — état agrégé de sécurité d'un aérodrome
// (scope lecture:etat_aerodrome). Aucune donnée personnelle, aucun dossier
// détaillé, aucun contenu de rapport : uniquement des agrégats.

import { NextResponse } from 'next/server'
import { limiterRequete } from '@/lib/api/rateLimit'
import {
  authentifierConnecteur,
  journaliserAuditInterop,
  marquerAppelConnecteur,
} from '@/lib/interop/serveur'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const limite = limiterRequete(request, 'interop-etat-aerodrome', 60, 60_000)
  if (limite) return limite
  const auth = await authentifierConnecteur(request, 'lecture:etat_aerodrome')
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const { admin, connecteur } = auth
  try {
    const url = new URL(request.url)
    const codeParam = (url.searchParams.get('code') || '').trim().toUpperCase()
    let aerodrome: Record<string, unknown> | null = null
    if (connecteur.aerodrome_id) {
      const { data } = await admin
        .from('aerodromes')
        .select('id, code_oaci, nom, region, type, type_entite, statut_sgs, exploitant_nom')
        .eq('id', connecteur.aerodrome_id)
        .is('deleted_at', null)
        .maybeSingle()
      aerodrome = (data as Record<string, unknown> | null) ?? null
    } else {
      if (!codeParam) {
        return NextResponse.json({ error: 'Paramètre code (OACI) requis pour ce connecteur.' }, { status: 400 })
      }
      const { data } = await admin
        .from('aerodromes')
        .select('id, code_oaci, nom, region, type, type_entite, statut_sgs, exploitant_nom')
        .eq('code_oaci', codeParam)
        .is('deleted_at', null)
        .maybeSingle()
      aerodrome = (data as Record<string, unknown> | null) ?? null
    }
    if (!aerodrome) {
      await journaliserAuditInterop(admin, {
        connecteurId: connecteur.id, route: '/api/interop/v1/etat-aerodrome', methode: 'GET', statut: 404,
        metadata: { code: codeParam || null },
      })
      return NextResponse.json({ error: 'Aérodrome introuvable dans le périmètre du connecteur.' }, { status: 404 })
    }
    const aerodromeId = String(aerodrome.id)

    const [profilRes, ecartsRes, survRes] = await Promise.all([
      admin
        .from('profils_risque')
        .select('score_global, niveau, tendance, computed_at')
        .eq('aerodrome_id', aerodromeId)
        .order('computed_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from('ecarts')
        .select('statut, niveau_risque')
        .eq('aerodrome_id', aerodromeId)
        .limit(2000),
      admin
        .from('surveillances')
        .select('date_debut, type, statut, score_global')
        .eq('aerodrome_id', aerodromeId)
        .order('date_debut', { ascending: false })
        .limit(20),
    ])

    const ecarts = Array.isArray(ecartsRes.data) ? ecartsRes.data as Array<{ statut?: string; niveau_risque?: string }> : []
    const actifs = ecarts.filter(e => e?.statut !== 'cloture')
    const parNiveau = { critique: 0, eleve: 0, moyen: 0, faible: 0 }
    for (const e of actifs) {
      const n = String(e.niveau_risque || 'faible')
      if (n in parNiveau) parNiveau[n as keyof typeof parNiveau]++
    }
    const profil = profilRes.data as { score_global?: number; niveau?: string; tendance?: string; computed_at?: string } | null

    await marquerAppelConnecteur(admin, connecteur.id)
    await journaliserAuditInterop(admin, {
      connecteurId: connecteur.id,
      route: '/api/interop/v1/etat-aerodrome',
      methode: 'GET',
      statut: 200,
      aerodromeId,
    })
    return NextResponse.json({
      connecteur: { nom: connecteur.nom, scopes: connecteur.scopes },
      aerodrome,
      profil_risque: profil
        ? {
            score_global: profil.score_global ?? null,
            niveau: profil.niveau ?? null,
            tendance: profil.tendance ?? null,
            calcule_le: profil.computed_at ?? null,
          }
        : null,
      ecarts: {
        total: ecarts.length,
        ouverts: actifs.length,
        par_niveau: parNiveau,
      },
      surveillances_recentes: Array.isArray(survRes.data)
        ? survRes.data.map((s: Record<string, unknown>) => ({
            date: s.date_debut ?? null,
            type: s.type ?? null,
            statut: s.statut ?? null,
            score_global: s.score_global ?? null,
          }))
        : [],
      genere_le: new Date().toISOString(),
    })
  } catch (e) {
    console.error('[interop/v1/etat-aerodrome]', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Service d’interopérabilité indisponible.' }, { status: 500 })
  }
}

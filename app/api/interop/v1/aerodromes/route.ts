// app/api/interop/v1/aerodromes/route.ts
// API d'interopérabilité encadrée — lecture seule des aérodromes du périmètre
// du connecteur (scope lecture:aerodromes). Jeton Bearer hashé + audit.

import { NextResponse } from 'next/server'
import { limiterRequete } from '@/lib/api/rateLimit'
import {
  authentifierConnecteur,
  journaliserAuditInterop,
  marquerAppelConnecteur,
} from '@/lib/interop/serveur'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const limite = limiterRequete(request, 'interop-aerodromes', 60, 60_000)
  if (limite) return limite
  const auth = await authentifierConnecteur(request, 'lecture:aerodromes')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }
  const { admin, connecteur } = auth
  try {
    let requete = admin
      .from('aerodromes')
      .select('id, code_oaci, nom, region, type, type_entite, statut_sgs, exploitant_nom')
      .is('deleted_at', null)
      .order('nom', { ascending: true })
      .limit(200)
    if (connecteur.aerodrome_id) requete = requete.eq('id', connecteur.aerodrome_id)
    const { data, error } = await requete
    if (error) {
      await journaliserAuditInterop(admin, {
        connecteurId: connecteur.id, route: '/api/interop/v1/aerodromes', methode: 'GET', statut: 500,
        aerodromeId: connecteur.aerodrome_id || null,
      })
      return NextResponse.json({ error: 'Lecture des aérodromes impossible.' }, { status: 500 })
    }
    await marquerAppelConnecteur(admin, connecteur.id)
    await journaliserAuditInterop(admin, {
      connecteurId: connecteur.id,
      route: '/api/interop/v1/aerodromes',
      methode: 'GET',
      statut: 200,
      aerodromeId: connecteur.aerodrome_id || null,
      metadata: { nb_resultats: Array.isArray(data) ? data.length : 0 },
    })
    return NextResponse.json({
      connecteur: { nom: connecteur.nom, scopes: connecteur.scopes },
      perimetre: connecteur.aerodrome_id ? 'aerodrome_restreint' : 'tous',
      total: Array.isArray(data) ? data.length : 0,
      aerodromes: data ?? [],
    })
  } catch (e) {
    console.error('[interop/v1/aerodromes]', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Service d’interopérabilité indisponible.' }, { status: 500 })
  }
}

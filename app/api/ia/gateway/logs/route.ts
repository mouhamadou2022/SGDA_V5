// app/api/ia/gateway/logs/route.ts
// Consultation des logs de traçabilité du AI Gateway (admin / DG lecture seule).
// Les écritures sont faites exclusivement côté serveur par le gateway
// (service_role) ; cette route ne lit que les métadonnées, jamais les prompts.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin', 'dg_anacim'])
    if (!auth.ok) return auth.response

    const { searchParams } = new URL(request.url)
    const tache = searchParams.get('tache')?.trim()
    const statut = searchParams.get('statut')?.trim()
    const limiteBrute = Number(searchParams.get('limit') || 100)
    const limite = Number.isFinite(limiteBrute)
      ? Math.max(1, Math.min(200, Math.floor(limiteBrute)))
      : 100

    let query = auth.admin
      .from('ia_gateway_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limite)
    if (tache) query = query.eq('tache', tache)
    if (statut === 'succes' || statut === 'echec') query = query.eq('statut', statut)

    const { data, error } = await query
    if (error) {
      const absente = error.code === '42P01' || /ia_gateway_logs.*does not exist/i.test(error.message || '')
      if (absente) {
        return NextResponse.json({
          logs: [],
          disponible: false,
          message: 'Table ia_gateway_logs absente : appliquez la section IA Gateway du schéma SQL.',
        })
      }
      console.error('[ia/gateway/logs] Erreur lecture:', error)
      return NextResponse.json({ error: 'Impossible de charger les logs IA.' }, { status: 500 })
    }

    return NextResponse.json({ logs: data ?? [], disponible: true })
  } catch (error) {
    console.error('[ia/gateway/logs] Erreur:', error)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}

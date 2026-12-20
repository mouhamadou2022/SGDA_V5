// app/api/cron/ml-retrain/route.ts
// Déclencheur cron du ré-entraînement des réseaux ML serveur.
// Réutilise exactement la logique de POST /api/ia/ml { action: 'retrain_all' }
// (même protection CRON_SECRET, mêmes métriques/logs).

import { NextResponse } from 'next/server'
import { POST as mlPost } from '@/app/api/ia/ml/route'

export async function GET(request: Request) {
  try {
    const cronSecret = process.env.CRON_SECRET
    const authHeader = request.headers.get('authorization')
    const urlSecret = new URL(request.url).searchParams.get('secret')
    if (cronSecret && authHeader !== `Bearer ${cronSecret}` && urlSecret !== cronSecret) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (authHeader) headers.Authorization = authHeader
    else if (cronSecret) headers.Authorization = `Bearer ${cronSecret}`

    const res = await mlPost(new Request('http://internal/api/ia/ml', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'retrain_all' }),
    }))
    return res
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 })
  }
}

// app/api/cron/usoap-jobs/route.ts
// Traitement de la file de jobs USOAP (exports, recalculs EI, alertes).
// Protégé par CRON_SECRET comme les autres crons ; aucune donnée officielle
// n'est inventée : les jobs exécutent les mêmes services que le module.

import { NextResponse } from 'next/server'
import { getAdminClient, requireCron } from '@/lib/api/serverAuth'
import { traiterFileJobs } from '@/lib/usoap/jobs/queue'

export const maxDuration = 300

async function executer(request: Request) {
  const refus = requireCron(request)
  if (refus) return refus
  const admin = getAdminClient()
  if (!admin) {
    return NextResponse.json({ error: 'Configuration serveur manquante.' }, { status: 500 })
  }
  try {
    const resultat = await traiterFileJobs(admin, { limite: 10 })
    return NextResponse.json({ ok: true, ...resultat })
  } catch (error) {
    console.error('[cron/usoap-jobs]', error)
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Erreur cron USOAP.' },
      { status: 500 },
    )
  }
}

export async function GET(request: Request) {
  return executer(request)
}

export async function POST(request: Request) {
  return executer(request)
}

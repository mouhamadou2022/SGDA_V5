// app/api/cron/usoap-jobs/route.ts
// Boucle de surveillance continue USOAP CMA – AGA : alimente la file avec les
// tâches récurrentes (contrôle quotidien des alertes, recalcul hebdomadaire de
// rattrapage de l'EI, extraction/indexation des documents) puis traite les jobs
// avec bail, reprise et idempotence. Protégé par CRON_SECRET comme les autres crons.

import { NextResponse } from 'next/server'
import { getAdminClient, requireCron } from '@/lib/api/serverAuth'
import { assurerJobsPeriodiques, traiterFileJobs } from '@/lib/usoap/jobs/queue'

export const maxDuration = 300

async function executer(request: Request) {
  const refus = requireCron(request)
  if (refus) return refus
  const admin = getAdminClient()
  if (!admin) {
    return NextResponse.json({ error: 'Configuration serveur manquante.' }, { status: 500 })
  }
  try {
    const periodiques = await assurerJobsPeriodiques(admin)
    const resultat = await traiterFileJobs(admin, { limite: 10 })
    return NextResponse.json({ ok: true, periodiques, ...resultat })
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

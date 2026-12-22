// app/api/usoap/dg/[...chemin]/route.ts
// API du portail DG ANACIM « Pilotage stratégique USOAP CMA – AGA ».
// Lecture seule stricte (GET uniquement), rôles admin / dg_anacim, mêmes
// services et vues que le module opérationnel, ETag et audit des accès.

import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_USOAP_DG } from '@/lib/usoap/constantes'
import { acteurDepuisAuth, parametresUrl, repondreErreur } from '@/lib/usoap/api'
import { ErreurUsoap } from '@/lib/usoap/types'
import {
  dgSituation,
  dgPac,
  dgPacGraphiques,
  dgEi,
  dgEiSeries,
  dgElementsCritiques,
  dgEcDetail,
  dgChronologie,
  dgAlertes,
  dgComparaison,
} from '@/lib/usoap/dg/service'

type ParamsRoute = { params: Promise<{ chemin: string[] }> }

export async function GET(request: Request, contexteRoute: ParamsRoute) {
  const auth = await requireAuth(request, ROLES_USOAP_DG)
  if (!auth.ok) return auth.response
  try {
    const chemin = (await contexteRoute.params).chemin || []
    const [a, b, c] = chemin
    const sp = parametresUrl(request)
    const cycleId = sp.get('cycle_id') || sp.get('cycleId')
    const acteur = acteurDepuisAuth(auth.ctx)
    const admin = auth.admin

    let donnees: unknown
    if (a === 'situation') {
      donnees = await dgSituation(admin, cycleId)
    } else if (a === 'pac') {
      if (b === 'graphiques') donnees = await dgPacGraphiques(admin, cycleId)
      else donnees = await dgPac(admin, cycleId)
    } else if (a === 'ei') {
      if (b === 'series') {
        donnees = await dgEiSeries(admin, {
          cycleId,
          type: sp.get('type'),
          portee: sp.get('portee'),
          ec: sp.get('ec'),
        })
      } else {
        donnees = await dgEi(admin, cycleId)
      }
    } else if (a === 'elements-critiques') {
      donnees = await dgElementsCritiques(admin, cycleId)
    } else if ((a === 'ec') && b) {
      donnees = await dgEcDetail(admin, { cycleId, ec: b, acteur })
    } else if (a === 'chronologie') {
      donnees = await dgChronologie(admin, cycleId)
    } else if (a === 'alertes') {
      donnees = await dgAlertes(admin, cycleId)
    } else if (a === 'comparaison') {
      donnees = await dgComparaison(admin, {
        cycleId,
        missionAId: sp.get('mission_a') || sp.get('mission_a_id'),
        missionBId: sp.get('mission_b') || sp.get('mission_b_id'),
      })
    } else {
      throw new ErreurUsoap('Route DG USOAP inconnue.', 404, 'ROUTE_INCONNUE')
    }
    void c
    const corps = JSON.stringify(donnees)
    const etag = `"${crypto.createHash('sha1').update(corps).digest('hex')}"`
    if (request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'private, no-store' } })
    }
    return new NextResponse(corps, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ETag: etag,
        'Cache-Control': 'private, no-store',
        'X-Usage': 'lecture-seule',
      },
    })
  } catch (error) {
    return repondreErreur(error)
  }
}

export async function POST() {
  return NextResponse.json({ error: 'Portail DG en lecture seule.' }, { status: 405, headers: { Allow: 'GET' } })
}
export async function PATCH() {
  return NextResponse.json({ error: 'Portail DG en lecture seule.' }, { status: 405, headers: { Allow: 'GET' } })
}
export async function DELETE() {
  return NextResponse.json({ error: 'Portail DG en lecture seule.' }, { status: 405, headers: { Allow: 'GET' } })
}

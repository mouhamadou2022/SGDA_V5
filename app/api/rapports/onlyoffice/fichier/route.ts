// app/api/rapports/onlyoffice/fichier/route.ts
// Sert un DOCX au Document Server ONLYOFFICE via un jeton signé court (sans
// session utilisateur : le Document Server ne porte pas l'auth Supabase).

import { NextResponse } from 'next/server'
import { getAdminClient } from '@/lib/api/serverAuth'
import { BUCKET_RAPPORTS_WORD, lireConfigOnlyOffice } from '@/lib/onlyoffice/config'
import { verifierJwt } from '@/lib/onlyoffice/jwt'
import { normaliserNomFichierWord } from '@/lib/onlyoffice/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const config = lireConfigOnlyOffice()
    if (!config.configuree) {
      return NextResponse.json({ error: 'ONLYOFFICE non configuré.' }, { status: 503 })
    }
    const token = new URL(request.url).searchParams.get('token') || ''
    const payload = verifierJwt(token, config.jwtSecret, { exigerExpiration: true })
    if (!payload || payload.typ !== 'file' || typeof payload.path !== 'string') {
      return NextResponse.json({ error: 'Jeton fichier invalide ou expiré.' }, { status: 403 })
    }
    const admin = getAdminClient()
    if (!admin) {
      return NextResponse.json({ error: 'Stockage serveur non configuré.' }, { status: 503 })
    }
    const { data: blob, error } = await admin.storage
      .from(BUCKET_RAPPORTS_WORD)
      .download(payload.path)
    if (error || !blob) {
      return NextResponse.json({ error: error?.message || 'Document introuvable.' }, { status: 404 })
    }
    const nom = normaliserNomFichierWord(typeof payload.nom === 'string' ? payload.nom : 'Rapport_surveillance.docx')
    const octets = new Uint8Array(await blob.arrayBuffer())
    return new NextResponse(octets, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nom)}`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    console.error('[onlyoffice:fichier]', error)
    return NextResponse.json({ error: 'Erreur serveur.' }, { status: 500 })
  }
}

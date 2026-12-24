// app/api/rapports/onlyoffice/callback/route.ts
// Callback de sauvegarde ONLYOFFICE.
// Sécurité : le JWT du Document Server ET le jeton de session signé (query)
// doivent être valides. Chaque sauvegarde (status 2 ou 6) crée une nouvelle
// version Word ; un rapport signé ne peut jamais être modifié.

import { NextResponse } from 'next/server'
import { getAdminClient } from '@/lib/api/serverAuth'
import { BUCKET_RAPPORTS_WORD, estRapportSigne, lireConfigOnlyOffice } from '@/lib/onlyoffice/config'
import { extraireCallbackOnlyOfficeVerifie, reecrireUrlInterneDocumentServer } from '@/lib/onlyoffice/callback'
import { verifierJwt } from '@/lib/onlyoffice/jwt'
import {
  assurerBucketRapportsWord,
  chargerSurveillanceRapport,
  creerDocumentWord,
  estDocxValide,
  prochaineVersionWord,
  sha256Buffer,
  trouverDernierDocumentWord,
} from '@/lib/onlyoffice/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

const TAILLE_MAX_DOCX = 50 * 1024 * 1024

interface SessionCallback {
  sid: string
  key: string
  userId: string | null
  userName: string | null
  nom: string
}

export async function POST(request: Request) {
  try {
    const config = lireConfigOnlyOffice()
    if (!config.configuree) {
      return NextResponse.json({ error: 1 }, { status: 503 })
    }

    const url = new URL(request.url)
    const jetonSession = url.searchParams.get('session') || ''
    const sessionPayload = verifierJwt(jetonSession, config.jwtSecret, { exigerExpiration: true })
    if (
      !sessionPayload
      || sessionPayload.typ !== 'callback'
      || typeof sessionPayload.sid !== 'string'
      || typeof sessionPayload.key !== 'string'
    ) {
      return NextResponse.json({ error: 1 }, { status: 403 })
    }
    const session: SessionCallback = {
      sid: sessionPayload.sid,
      key: sessionPayload.key,
      userId: typeof sessionPayload.userId === 'string' ? sessionPayload.userId : null,
      userName: typeof sessionPayload.userName === 'string' ? sessionPayload.userName : null,
      nom: typeof sessionPayload.nom === 'string' ? sessionPayload.nom : 'Rapport_surveillance.docx',
    }

    const brut = await request.text()
    let corps: Record<string, unknown> = {}
    try {
      const parse = JSON.parse(brut || '{}')
      if (parse && typeof parse === 'object' && !Array.isArray(parse)) corps = parse as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 1 }, { status: 400 })
    }

    const callback = extraireCallbackOnlyOfficeVerifie(request, corps, config.jwtSecret)
    if (!callback) {
      return NextResponse.json({ error: 1 }, { status: 403 })
    }
    if (callback.key !== session.key) {
      return NextResponse.json({ error: 1 }, { status: 403 })
    }

    const status = Number(callback.status)
    // 1 = édition en cours, 4 = fermé sans modification, 3/7 = erreurs de sauvegarde.
    if (status !== 2 && status !== 6) {
      if (status === 3 || status === 7) {
        console.warn(`[onlyoffice:callback] Erreur Document Server (status ${status}) pour ${session.sid}`)
      }
      return NextResponse.json({ error: 0 })
    }

    if (typeof callback.url !== 'string' || !/^https?:\/\//i.test(callback.url)) {
      return NextResponse.json({ error: 1 }, { status: 400 })
    }

    const admin = getAdminClient()
    if (!admin) {
      return NextResponse.json({ error: 1 }, { status: 503 })
    }

    const surveillance = await chargerSurveillanceRapport(admin, session.sid)
    if (!surveillance) {
      return NextResponse.json({ error: 1 }, { status: 404 })
    }
    if (estRapportSigne(surveillance.statut)) {
      console.warn(`[onlyoffice:callback] Sauvegarde refusée : rapport signé (${session.sid})`)
      return NextResponse.json({ error: 1 }, { status: 409 })
    }

    const controleur = new AbortController()
    const minuteur = setTimeout(() => controleur.abort(), 60_000)
    let buffer: Buffer
    try {
      const reponse = await fetch(reecrireUrlInterneDocumentServer(callback.url, config.internalUrl), {
        cache: 'no-store',
        signal: controleur.signal,
      })
      if (!reponse.ok) {
        throw new Error(`Téléchargement du document édité impossible (HTTP ${reponse.status}).`)
      }
      const longueur = Number(reponse.headers.get('content-length') || 0)
      if (longueur > TAILLE_MAX_DOCX) {
        throw new Error('Document édité trop volumineux.')
      }
      buffer = Buffer.from(await reponse.arrayBuffer())
    } finally {
      clearTimeout(minuteur)
    }
    if (buffer.length <= 0 || buffer.length > TAILLE_MAX_DOCX || !estDocxValide(buffer)) {
      throw new Error('Le fichier renvoyé par ONLYOFFICE est invalide.')
    }

    const sha256 = sha256Buffer(buffer)
    const dernier = await trouverDernierDocumentWord(admin, session.sid)
    // Callback idempotent : ne recrée pas une version si le contenu n'a pas changé.
    if (dernier?.sha256 === sha256) {
      return NextResponse.json({ error: 0 })
    }

    const erreurBucket = await assurerBucketRapportsWord(admin)
    if (erreurBucket) throw new Error(`Stockage des documents Word : ${erreurBucket}`)

    const version = await prochaineVersionWord(admin, session.sid)
    const horodatage = Date.now()
    const storagePath = `${session.sid}/v${version}-onlyoffice-${horodatage}.docx`
    const { error: erreurUpload } = await admin.storage
      .from(BUCKET_RAPPORTS_WORD)
      .upload(storagePath, buffer, {
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        upsert: false,
      })
    if (erreurUpload) throw new Error(`Stockage du document édité : ${erreurUpload.message}`)

    try {
      await creerDocumentWord(admin, {
        surveillanceId: session.sid,
        version,
        storagePath,
        nomFichier: session.nom,
        tailleOctets: buffer.length,
        sha256,
        auteurId: session.userId,
        auteurNom: session.userName,
        source: 'onlyoffice',
        statut: 'enregistre',
        cleOnlyOffice: session.key,
      })
    } catch (error) {
      await admin.storage.from(BUCKET_RAPPORTS_WORD).remove([storagePath]).catch(() => null)
      throw error
    }

    return NextResponse.json({ error: 0 })
  } catch (error) {
    console.error('[onlyoffice:callback]', error)
    return NextResponse.json({ error: 1 }, { status: 500 })
  }
}

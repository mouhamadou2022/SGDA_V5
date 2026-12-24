// app/api/rapports/onlyoffice/route.ts
// Prépare une session d'édition Word avancée ONLYOFFICE :
//   1. reçoit le DOCX généré par AERORISQ (client -> serveur),
//   2. stocke ce DOCX dans le bucket privé `rapport-documents`,
//   3. crée la version initiale dans `rapport_documents_word`,
//   4. renvoie la configuration DocsAPI signée (JWT) au navigateur.
// GET liste les versions Word existantes pour une surveillance.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import {
  BUCKET_RAPPORTS_WORD,
  construireConfigurationEditeur,
  estRapportSigne,
  lireConfigOnlyOffice,
  resoudreUrlApp,
} from '@/lib/onlyoffice/config'
import { creerJetonJwtInterne } from '@/lib/onlyoffice/jwt'
import {
  assurerBucketRapportsWord,
  chargerSurveillanceRapport,
  creerDocumentWord,
  estDocxValide,
  listerDocumentsWord,
  normaliserNomFichierWord,
  prochaineVersionWord,
  sha256Buffer,
  utilisateurAutoriseEditionRapport,
} from '@/lib/onlyoffice/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

const TAILLE_MAX_DOCX = 50 * 1024 * 1024
const DUREE_JETON_FICHIER_S = 24 * 60 * 60
const DUREE_JETON_CALLBACK_S = 7 * 24 * 60 * 60

function estErreurSchemaWord(message: string): boolean {
  return /rapport_documents_word|relation .* does not exist|Could not find the table/i.test(message)
}

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin', 'inspector', 'dg_anacim'])
    if (!auth.ok) return auth.response
    const url = new URL(request.url)
    const surveillanceId = String(url.searchParams.get('surveillanceId') || '').trim()
    if (!surveillanceId) {
      return NextResponse.json({ error: 'surveillanceId manquant.' }, { status: 400 })
    }
    const config = lireConfigOnlyOffice()
    try {
      const documents = await listerDocumentsWord(auth.admin, surveillanceId)
      const versions = documents.map(({ storage_path: _ignorePath, cle_onlyoffice: _ignoreCle, ...doc }) => doc)
      return NextResponse.json({
        configure: config.configuree,
        documentServerUrl: config.configuree ? config.documentServerUrl : null,
        versions,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erreur inconnue'
      if (estErreurSchemaWord(message)) {
        return NextResponse.json({
          configure: config.configuree,
          documentServerUrl: config.configuree ? config.documentServerUrl : null,
          versions: [],
          schemaManquant: true,
        })
      }
      throw error
    }
  } catch (error) {
    console.error('[onlyoffice:GET]', error)
    return NextResponse.json({ error: (error as Error)?.message || 'Erreur serveur.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin', 'inspector'])
    if (!auth.ok) return auth.response

    const configOnlyOffice = lireConfigOnlyOffice()
    if (!configOnlyOffice.configuree) {
      return NextResponse.json(
        {
          error: "Le serveur ONLYOFFICE n'est pas configuré (ONLYOFFICE_DOCUMENT_SERVER_URL et ONLYOFFICE_JWT_SECRET).",
          code: 'ONLYOFFICE_NON_CONFIGURE',
        },
        { status: 503 },
      )
    }

    let formulaire: FormData
    try {
      formulaire = await request.formData()
    } catch {
      return NextResponse.json({ error: 'Formulaire multipart invalide.' }, { status: 400 })
    }

    const surveillanceId = String(formulaire.get('surveillanceId') || '').trim()
    if (!surveillanceId) {
      return NextResponse.json({ error: 'surveillanceId manquant.' }, { status: 400 })
    }
    const fichier = formulaire.get('fichier')
    if (!fichier || typeof fichier === 'string' || typeof (fichier as Blob).arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'Fichier DOCX manquant.' }, { status: 400 })
    }

    const surveillance = await chargerSurveillanceRapport(auth.admin, surveillanceId)
    if (!surveillance) {
      return NextResponse.json({ error: 'Surveillance introuvable.' }, { status: 404 })
    }
    if (estRapportSigne(surveillance.statut)) {
      return NextResponse.json(
        { error: 'Rapport signé : toute modification est interdite.', code: 'RAPPORT_SIGNE' },
        { status: 409 },
      )
    }
    const autorise = await utilisateurAutoriseEditionRapport(auth.admin, surveillance, auth.ctx.userId)
    if (!autorise) {
      return NextResponse.json(
        { error: "Vous n'êtes pas autorisé à modifier le rapport de cette surveillance.", code: 'NON_AUTORISE' },
        { status: 403 },
      )
    }

    const blob = fichier as Blob
    if (blob.size <= 0 || blob.size > TAILLE_MAX_DOCX) {
      return NextResponse.json({ error: 'Fichier DOCX vide ou trop volumineux (max 50 Mo).' }, { status: 400 })
    }
    const buffer = Buffer.from(await blob.arrayBuffer())
    if (!estDocxValide(buffer)) {
      return NextResponse.json({ error: 'Le fichier transmis n’est pas un DOCX valide.' }, { status: 400 })
    }

    const nomFichier = normaliserNomFichierWord(String(formulaire.get('nomFichier') || ''))
    const { data: profil } = await auth.admin
      .from('utilisateurs')
      .select('prenom, nom, email')
      .eq('id', auth.ctx.userId)
      .maybeSingle()
    const auteurNom = [profil?.prenom, profil?.nom].filter(Boolean).join(' ').trim()
      || profil?.email
      || auth.ctx.email
      || 'Inspecteur'
    const auteurId = auth.ctx.userId || auth.ctx.authId

    const erreurBucket = await assurerBucketRapportsWord(auth.admin)
    if (erreurBucket) {
      return NextResponse.json({ error: `Stockage des documents Word : ${erreurBucket}` }, { status: 503 })
    }

    let version: number
    try {
      version = await prochaineVersionWord(auth.admin, surveillanceId)
    } catch (error) {
      const message = (error as Error)?.message || ''
      if (estErreurSchemaWord(message)) {
        return NextResponse.json(
          {
            error: "Schéma Word ONLYOFFICE absent en base : exécutez le lot SQL 04_evolutions_metier.sql dans Supabase.",
            code: 'SCHEMA_WORD_MANQUANT',
          },
          { status: 503 },
        )
      }
      throw error
    }

    const horodatage = Date.now()
    const storagePath = `${surveillanceId}/v${version}-aerorisq-${horodatage}.docx`
    const sha256 = sha256Buffer(buffer)
    const { error: erreurUpload } = await auth.admin.storage
      .from(BUCKET_RAPPORTS_WORD)
      .upload(storagePath, buffer, {
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        upsert: false,
      })
    if (erreurUpload) {
      return NextResponse.json({ error: `Stockage du document Word : ${erreurUpload.message}` }, { status: 500 })
    }

    const cleDocument = `oo_${surveillanceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}_v${version}_${horodatage.toString(36)}`

    try {
      await creerDocumentWord(auth.admin, {
        surveillanceId,
        version,
        storagePath,
        nomFichier,
        tailleOctets: buffer.length,
        sha256,
        auteurId,
        auteurNom,
        source: 'aerorisq',
        statut: 'brouillon',
        cleOnlyOffice: cleDocument,
      })
    } catch (error) {
      // Nettoyage best-effort du fichier orphelin si l'insertion échoue.
      await auth.admin.storage.from(BUCKET_RAPPORTS_WORD).remove([storagePath]).catch(() => null)
      const message = (error as Error)?.message || ''
      if (estErreurSchemaWord(message)) {
        return NextResponse.json(
          {
            error: "Schéma Word ONLYOFFICE absent en base : exécutez le lot SQL 04_evolutions_metier.sql dans Supabase.",
            code: 'SCHEMA_WORD_MANQUANT',
          },
          { status: 503 },
        )
      }
      throw error
    }

    const baseApp = resoudreUrlApp(request, configOnlyOffice)
    if (!baseApp) {
      return NextResponse.json({ error: "URL publique de l'application introuvable pour le callback ONLYOFFICE." }, { status: 500 })
    }

    const jetonFichier = creerJetonJwtInterne(
      { typ: 'file', sid: surveillanceId, path: storagePath, nom: nomFichier, key: cleDocument },
      configOnlyOffice.jwtSecret,
      DUREE_JETON_FICHIER_S,
    )
    const jetonSession = creerJetonJwtInterne(
      { typ: 'callback', sid: surveillanceId, key: cleDocument, userId: auteurId, userName: auteurNom, nom: nomFichier },
      configOnlyOffice.jwtSecret,
      DUREE_JETON_CALLBACK_S,
    )

    const urlFichier = `${baseApp}/api/rapports/onlyoffice/fichier?token=${encodeURIComponent(jetonFichier)}`
    const urlCallback = `${baseApp}/api/rapports/onlyoffice/callback?session=${encodeURIComponent(jetonSession)}`

    const { config } = construireConfigurationEditeur({
      secretJwt: configOnlyOffice.jwtSecret,
      cleDocument,
      titreDocument: nomFichier,
      urlDocument: urlFichier,
      urlCallback,
      utilisateur: { id: auteurId, name: auteurNom },
    })

    return NextResponse.json({
      documentServerUrl: configOnlyOffice.documentServerUrl,
      config,
      version,
    })
  } catch (error) {
    console.error('[onlyoffice:POST]', error)
    return NextResponse.json({ error: (error as Error)?.message || 'Erreur serveur.' }, { status: 500 })
  }
}

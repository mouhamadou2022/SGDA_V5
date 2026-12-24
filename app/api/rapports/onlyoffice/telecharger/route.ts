// app/api/rapports/onlyoffice/telecharger/route.ts
// Téléchargement authentifié d'une version Word stockée dans Supabase Storage.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { BUCKET_RAPPORTS_WORD } from '@/lib/onlyoffice/config'
import { normaliserNomFichierWord } from '@/lib/onlyoffice/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin', 'inspector', 'dg_anacim'])
    if (!auth.ok) return auth.response
    const id = new URL(request.url).searchParams.get('id') || ''
    if (!id) return NextResponse.json({ error: 'Identifiant du document manquant.' }, { status: 400 })

    const { data: document, error: erreurLecture } = await auth.admin
      .from('rapport_documents_word')
      .select('storage_path, nom_fichier')
      .eq('id', id)
      .maybeSingle()
    if (erreurLecture) {
      return NextResponse.json({ error: `Lecture du document impossible : ${erreurLecture.message}` }, { status: 500 })
    }
    if (!document?.storage_path) {
      return NextResponse.json({ error: 'Document introuvable.' }, { status: 404 })
    }
    const { data: blob, error: erreurDownload } = await auth.admin.storage
      .from(BUCKET_RAPPORTS_WORD)
      .download(document.storage_path)
    if (erreurDownload || !blob) {
      return NextResponse.json({ error: erreurDownload?.message || 'Fichier introuvable dans le stockage.' }, { status: 404 })
    }
    const nom = normaliserNomFichierWord(document.nom_fichier)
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
    console.error('[onlyoffice:telecharger]', error)
    return NextResponse.json({ error: 'Erreur serveur.' }, { status: 500 })
  }
}

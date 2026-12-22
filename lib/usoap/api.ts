// lib/usoap/api.ts
// Utilitaires HTTP et lecture de corps pour les routes USOAP.

import { NextResponse } from 'next/server'
import { ErreurUsoap } from '@/lib/usoap/types'

export function repondreErreur(error: unknown): NextResponse {
  if (error instanceof ErreurUsoap) {
    return NextResponse.json(
      { error: error.message, code: error.code, details: error.details ?? null },
      { status: error.statut },
    )
  }
  console.error('[api/usoap]', error)
  const message = error instanceof Error ? error.message : 'Erreur interne USOAP.'
  return NextResponse.json({ error: message }, { status: 500 })
}

export function texteObligatoire(valeur: unknown, champ: string, max = 5000): string {
  const t = typeof valeur === 'string' ? valeur.trim() : ''
  if (!t) throw new ErreurUsoap(`Champ obligatoire manquant : ${champ}`, 400, 'CHAMP_OBLIGATOIRE')
  if (t.length > max) throw new ErreurUsoap(`Champ trop long : ${champ}`, 400, 'CHAMP_TROP_LONG')
  return t
}

export function texteOptionnel(valeur: unknown, max = 5000): string | null {
  if (valeur === null || valeur === undefined) return null
  const t = typeof valeur === 'string' ? valeur.trim() : String(valeur)
  if (!t) return null
  return t.slice(0, max)
}

export function dateOptionnelle(valeur: unknown): string | null {
  if (!valeur) return null
  const t = String(valeur).trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null
}

export function nombreOptionnel(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === '') return null
  const n = Number(valeur)
  return Number.isFinite(n) ? n : null
}

export function booleen(valeur: unknown, defaut = false): boolean {
  if (typeof valeur === 'boolean') return valeur
  if (valeur === 'true' || valeur === '1') return true
  if (valeur === 'false' || valeur === '0') return false
  return defaut
}

export function parametresUrl(request: Request): URLSearchParams {
  try {
    return new URL(request.url).searchParams
  } catch {
    return new URLSearchParams()
  }
}

export function pagination(request: Request, defautLimite = 50, maxLimite = 500): { limite: number; offset: number } {
  const sp = parametresUrl(request)
  const limite = Math.max(1, Math.min(maxLimite, Number(sp.get('limite') || sp.get('limit') || defautLimite) || defautLimite))
  const offset = Math.max(0, Number(sp.get('offset') || 0) || 0)
  return { limite, offset }
}

export async function lireCorps(request: Request): Promise<Record<string, any>> {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ErreurUsoap('Corps JSON invalide.', 400, 'CORPS_INVALIDE')
  }
  return body as Record<string, any>
}

export interface FichierCourt {
  buffer: Uint8Array
  nom: string
  mime: string
  champs: Record<string, any>
}

/** Extrait un fichier d'une requête multipart ou d'un JSON { base64, fichier_nom }. */
export async function extraireFichierRequete(
  request: Request,
  champFichier = 'fichier',
): Promise<FichierCourt> {
  const contentType = request.headers.get('content-type') || ''
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData()
    const champs: Record<string, any> = {}
    let fichier: File | null = null
    for (const [cle, valeur] of form.entries()) {
      if (typeof valeur === 'string') {
        champs[cle] = valeur
      } else if (!fichier && (cle === champFichier || cle === 'file' || cle === 'document')) {
        fichier = valeur as File
      }
    }
    if (!fichier) throw new ErreurUsoap('Fichier manquant.', 400, 'FICHIER_MANQUANT')
    const buffer = new Uint8Array(await fichier.arrayBuffer())
    if (buffer.length === 0) throw new ErreurUsoap('Fichier vide.', 400, 'FICHIER_VIDE')
    return {
      buffer,
      nom: fichier.name || String(champs.fichier_nom || 'document'),
      mime: fichier.type || String(champs.fichier_mime || 'application/octet-stream'),
      champs,
    }
  }
  const body = await lireCorps(request)
  const base64 = typeof body.base64 === 'string' ? body.base64 : ''
  if (!base64) throw new ErreurUsoap('Fichier manquant (multipart ou base64 attendu).', 400, 'FICHIER_MANQUANT')
  const buffer = new Uint8Array(Buffer.from(base64.replace(/^data:[^;]+;base64,/, ''), 'base64'))
  if (buffer.length === 0) throw new ErreurUsoap('Fichier vide.', 400, 'FICHIER_VIDE')
  return {
    buffer,
    nom: String(body.fichier_nom || body.nom || 'document'),
    mime: String(body.fichier_mime || body.mime || 'application/octet-stream'),
    champs: body,
  }
}

/** Extrait plusieurs fichiers d'une requête multipart (champs `fichiers`, `fichier`, `file`, `document`). */
export async function extraireFichiersRequete(
  request: Request,
  champsFichier: string[] = ['fichiers', 'fichier', 'file', 'document'],
): Promise<{ fichiers: Array<{ buffer: Uint8Array; nom: string; mime: string }>; champs: Record<string, any> }> {
  const contentType = request.headers.get('content-type') || ''
  if (!contentType.includes('multipart/form-data')) {
    const body = await lireCorps(request)
    const liste: any[] = Array.isArray(body.fichiers) ? body.fichiers : (Array.isArray(body.files) ? body.files : [])
    const fichiers: Array<{ buffer: Uint8Array; nom: string; mime: string }> = []
    for (const f of liste) {
      const base64 = typeof f?.base64 === 'string' ? f.base64 : ''
      if (!base64) continue
      const buffer = new Uint8Array(Buffer.from(base64.replace(/^data:[^;]+;base64,/, ''), 'base64'))
      if (buffer.length === 0) continue
      fichiers.push({
        buffer,
        nom: String(f.fichier_nom || f.nom || 'document'),
        mime: String(f.fichier_mime || f.mime || 'application/octet-stream'),
      })
    }
    if (fichiers.length === 0) {
      throw new ErreurUsoap('Aucun fichier reçu (multipart ou liste base64 attendue).', 400, 'FICHIER_MANQUANT')
    }
    return { fichiers, champs: body }
  }
  const form = await request.formData()
  const champs: Record<string, any> = {}
  const fichiers: Array<{ buffer: Uint8Array; nom: string; mime: string }> = []
  for (const [cle, valeur] of form.entries()) {
    if (typeof valeur === 'string') {
      champs[cle] = valeur
    } else if (champsFichier.includes(cle)) {
      const file = valeur as File
      const buffer = new Uint8Array(await file.arrayBuffer())
      if (buffer.length > 0) {
        fichiers.push({
          buffer,
          nom: file.name || 'document',
          mime: file.type || 'application/octet-stream',
        })
      }
    }
  }
  if (fichiers.length === 0) throw new ErreurUsoap('Aucun fichier reçu.', 400, 'FICHIER_MANQUANT')
  return { fichiers, champs }
}

export function acteurDepuisAuth(ctx: { userId: string | null; role: string | null; email: string }) {
  return {
    userId: ctx.userId as string,
    role: ctx.role as string,
    email: ctx.email,
  }
}

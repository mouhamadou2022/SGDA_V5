// lib/documents/rapportIA/logo.ts
// Chargement du logo officiel ANACIM pour les rapports PDF et Word.
// Priorité au logo configuré dans les paramètres de marque (data URL), sinon
// logo public embarqué (/logo-anacim.png). Cache mémoire par session.

'use client'

import { lireBrandingPdf } from '@/lib/parametres/branding'

export interface LogoAnacim {
  dataUrl: string
  bytes: Uint8Array
  /** Format compris par jsPDF et docx. */
  format: 'PNG' | 'JPEG'
}

export type LogoAerorisq = LogoAnacim

let cache: Promise<LogoAnacim | null> | null = null
let cacheAerorisq: Promise<LogoAerorisq | null> | null = null
let cacheDrapeau: Promise<LogoAnacim | null> | null = null

function detecterFormat(bytes: Uint8Array): 'PNG' | 'JPEG' {
  if (bytes.length >= 3 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) return 'PNG'
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'JPEG'
  return 'PNG'
}

function dataUrlVersBytes(dataUrl: string): Uint8Array | null {
  const m = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/.exec(dataUrl)
  if (!m) return null
  try {
    if (typeof atob === 'function') {
      const binaire = atob(m[1])
      const octets = new Uint8Array(binaire.length)
      for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i)
      return octets
    }
    return new Uint8Array(Buffer.from(m[1], 'base64'))
  } catch {
    return null
  }
}

function bytesVersDataUrl(bytes: Uint8Array, format: 'PNG' | 'JPEG'): string {
  const mime = format === 'JPEG' ? 'image/jpeg' : 'image/png'
  let binaire = ''
  const pas = 0x8000
  for (let i = 0; i < bytes.length; i += pas) {
    binaire += String.fromCharCode(...bytes.subarray(i, i + pas))
  }
  try {
    return `data:${mime};base64,${btoa(binaire)}`
  } catch {
    return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
  }
}

export async function chargerLogoAnacim(): Promise<LogoAnacim | null> {
  if (cache) return cache
  cache = (async (): Promise<LogoAnacim | null> => {
    try {
      const branding = lireBrandingPdf()
      if (branding.logoDataUrl) {
        const octets = dataUrlVersBytes(branding.logoDataUrl)
        if (octets && octets.length > 0) {
          const format = branding.logoDataUrl.startsWith('data:image/jpeg')
            ? 'JPEG'
            : branding.logoDataUrl.startsWith('data:image/png')
              ? 'PNG'
              : detecterFormat(octets)
          return { dataUrl: branding.logoDataUrl, bytes: octets, format }
        }
      }
      if (typeof fetch !== 'function') return null
      const reponse = await fetch('/logo-anacim.png')
      if (!reponse || !reponse.ok) return null
      const bytes = new Uint8Array(await reponse.arrayBuffer())
      if (bytes.length === 0) return null
      const format = detecterFormat(bytes)
      return { dataUrl: bytesVersDataUrl(bytes, format), bytes, format }
    } catch {
      return null
    }
  })()
  return cache
}

/**
 * Charge l'emblème AERORISQ (PNG carré) pour le co-branding discret des
 * rapports (pied de garde et pied de page). Retourne null si indisponible :
 * le rapport reste généré sans bloquer.
 */
export async function chargerLogoAerorisq(): Promise<LogoAerorisq | null> {
  if (cacheAerorisq) return cacheAerorisq
  cacheAerorisq = (async (): Promise<LogoAerorisq | null> => {
    try {
      if (typeof fetch !== 'function') return null
      const reponse = await fetch('/icon-192.png')
      if (!reponse || !reponse.ok) return null
      const bytes = new Uint8Array(await reponse.arrayBuffer())
      if (bytes.length === 0) return null
      const format = detecterFormat(bytes)
      return { dataUrl: bytesVersDataUrl(bytes, format), bytes, format }
    } catch {
      return null
    }
  })()
  return cacheAerorisq
}

/** Drapeau du Sénégal pour la page de garde institutionnelle (PDF/Word). */
export async function chargerDrapeauSenegal(): Promise<LogoAnacim | null> {
  if (cacheDrapeau) return cacheDrapeau
  cacheDrapeau = (async (): Promise<LogoAnacim | null> => {
    try {
      if (typeof fetch !== 'function') return null
      const reponse = await fetch('/drapeau_SN.png')
      if (!reponse || !reponse.ok) return null
      const bytes = new Uint8Array(await reponse.arrayBuffer())
      if (bytes.length === 0) return null
      const format = detecterFormat(bytes)
      return { dataUrl: bytesVersDataUrl(bytes, format), bytes, format }
    } catch {
      return null
    }
  })()
  return cacheDrapeau
}

/** Utilisé par les tests pour forcer un rechargement du logo. */
export function reinitialiserCacheLogoAnacim(): void {
  cache = null
  cacheAerorisq = null
  cacheDrapeau = null
}

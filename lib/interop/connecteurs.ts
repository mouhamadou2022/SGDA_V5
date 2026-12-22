// lib/interop/connecteurs.ts
// Connecteurs d'interopérabilité encadrés : jetons aléatoires remis une seule
// fois, stockés hashés, avec scopes, expiration et restriction aérodrome.

import { createHash, randomBytes } from 'crypto'

export const SCOPES_INTEROP = ['lecture:aerodromes', 'lecture:etat_aerodrome'] as const
export type ScopeInterop = typeof SCOPES_INTEROP[number]

export const LIBELLES_SCOPES_INTEROP: Record<ScopeInterop, string> = {
  'lecture:aerodromes': 'Lecture de la liste des aérodromes (périmètre restreint si défini)',
  'lecture:etat_aerodrome': 'Lecture agrégée de l’état de sécurité d’un aérodrome (sans données personnelles)',
}

export interface ConnecteurInterop {
  id: string
  nom: string
  description: string
  aerodrome_id?: string | null
  scopes: string[]
  jeton_prefixe: string
  actif: boolean
  expire_le?: string | null
  dernier_appel_le?: string | null
  created_by?: string | null
  created_at?: string
  updated_at?: string
}

export function genererJetonInterop(): string {
  return `sgda_live_${randomBytes(32).toString('base64url')}`
}

export function hacherJetonInterop(jeton: string): string {
  return createHash('sha256').update(String(jeton || '')).digest('hex')
}

export function prefixeJetonInterop(jeton: string): string {
  const j = String(jeton || '')
  return j.slice(0, 18)
}

export function connecteurEstValide(
  connecteur: Pick<ConnecteurInterop, 'actif' | 'expire_le'>,
  now = Date.now(),
): boolean {
  if (!connecteur?.actif) return false
  if (!connecteur.expire_le) return true
  const ts = new Date(connecteur.expire_le).getTime()
  return Number.isFinite(ts) && ts > now
}

export function connecteurAutoriseScope(
  connecteur: Pick<ConnecteurInterop, 'scopes'>,
  scope: ScopeInterop,
): boolean {
  return Array.isArray(connecteur?.scopes) && connecteur.scopes.includes(scope)
}

export function scopesValides(scopes: unknown): string[] {
  if (!Array.isArray(scopes)) return []
  return [...new Set(scopes.filter((s): s is string => typeof s === 'string' && (SCOPES_INTEROP as readonly string[]).includes(s)))]
}

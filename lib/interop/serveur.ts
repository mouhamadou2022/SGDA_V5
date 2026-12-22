// lib/interop/serveur.ts — authentification et audit des connecteurs
// d'interopérabilité externes (jeton Bearer hashé, scopes, expiration).

import type { SupabaseClient } from '@supabase/supabase-js'
import { getAdminClient } from '@/lib/api/serverAuth'
import {
  connecteurAutoriseScope,
  connecteurEstValide,
  hacherJetonInterop,
  type ConnecteurInterop,
  type ScopeInterop,
} from './connecteurs'

export interface ConnecteurAuthentifie extends ConnecteurInterop {
  jeton_hash?: string
}

export type AuthInteropResult =
  | { ok: true; admin: SupabaseClient; connecteur: ConnecteurAuthentifie }
  | { ok: false; status: number; error: string }

export async function authentifierConnecteur(
  request: Request,
  scope: ScopeInterop,
): Promise<AuthInteropResult> {
  const header = request.headers.get('authorization') || ''
  const jeton = header.replace(/^Bearer\s+/i, '').trim()
  if (!jeton || !jeton.startsWith('sgda_live_')) {
    return { ok: false, status: 401, error: 'Jeton de connecteur requis.' }
  }
  const admin = getAdminClient()
  if (!admin) return { ok: false, status: 500, error: 'Configuration serveur manquante.' }
  try {
    const { data, error } = await admin
      .from('interop_connecteurs')
      .select('*')
      .eq('jeton_hash', hacherJetonInterop(jeton))
      .maybeSingle()
    if (error) {
      const absente = error.code === '42P01' || /interop_connecteurs.*does not exist/i.test(error.message || '')
      return {
        ok: false,
        status: absente ? 503 : 500,
        error: absente ? 'Interopérabilité non configurée (migration SQL 26 requise).' : 'Erreur d’authentification du connecteur.',
      }
    }
    if (!data) return { ok: false, status: 401, error: 'Jeton de connecteur invalide.' }
    const connecteur = data as unknown as ConnecteurAuthentifie
    if (!connecteurEstValide(connecteur)) {
      return { ok: false, status: 403, error: 'Connecteur inactif ou expiré.' }
    }
    if (!connecteurAutoriseScope(connecteur, scope)) {
      return { ok: false, status: 403, error: `Scope requis : ${scope}.` }
    }
    return { ok: true, admin, connecteur }
  } catch {
    return { ok: false, status: 500, error: 'Erreur d’authentification du connecteur.' }
  }
}

export async function journaliserAuditInterop(
  admin: SupabaseClient,
  entree: {
    connecteurId: string | null
    route: string
    methode: string
    statut: number
    aerodromeId?: string | null
    metadata?: Record<string, unknown>
  },
): Promise<void> {
  try {
    await admin.from('interop_audit').insert({
      connecteur_id: entree.connecteurId,
      route: entree.route,
      methode: entree.methode,
      statut: entree.statut,
      aerodrome_id: entree.aerodromeId ?? null,
      metadata: entree.metadata ?? null,
    })
  } catch { /* audit best-effort */ }
}

export async function marquerAppelConnecteur(admin: SupabaseClient, connecteurId: string): Promise<void> {
  try {
    await admin
      .from('interop_connecteurs')
      .update({ dernier_appel_le: new Date().toISOString() })
      .eq('id', connecteurId)
  } catch { /* best-effort */ }
}

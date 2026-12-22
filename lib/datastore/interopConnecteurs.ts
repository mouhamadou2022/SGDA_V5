// lib/datastore/interopConnecteurs.ts — CRUD admin des connecteurs
// d'interopérabilité (table SQL 26). Le jeton brut n'est jamais stocké ni
// relu : seule l'empreinte SHA-256 est en base.

import { supabase } from '../supabase'
import { DatastoreResult } from './_shared'
import {
  genererJetonInterop,
  hacherJetonInterop,
  prefixeJetonInterop,
  scopesValides,
  type ConnecteurInterop,
} from '@/lib/interop/connecteurs'

function estTableAbsente(message: string | undefined): boolean {
  if (!message) return false
  return /interop_connecteurs|interop_audit/i.test(message)
    || /42P01/i.test(message)
    || /PGRST205/i.test(message)
    || /Could not find the table/i.test(message)
}

function erreurLisible(error: { message?: string } | null): string | null {
  if (!error) return null
  return estTableAbsente(error.message) ? 'TABLE_ABSENTE' : (error.message || 'Erreur')
}

export async function listerConnecteursInterop(): Promise<DatastoreResult<ConnecteurInterop[]>> {
  try {
    const { data, error } = await supabase
      .from('interop_connecteurs')
      .select('id, nom, description, aerodrome_id, scopes, jeton_prefixe, actif, expire_le, dernier_appel_le, created_by, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: (Array.isArray(data) ? data : []) as unknown as ConnecteurInterop[], error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function creerConnecteurInterop(payload: {
  nom: string
  description?: string
  aerodrome_id?: string | null
  scopes: unknown
  expire_le?: string | null
  created_by?: string | null
}): Promise<DatastoreResult<{ connecteur: ConnecteurInterop; jeton: string }>> {
  try {
    const nom = String(payload.nom || '').trim()
    if (nom.length < 3) return { data: null, error: 'Nom requis (3 caractères minimum).' }
    const scopes = scopesValides(payload.scopes)
    if (scopes.length === 0) return { data: null, error: 'Au moins un scope est requis.' }
    const jeton = genererJetonInterop()
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('interop_connecteurs')
      .insert({
        nom: nom.slice(0, 120),
        description: String(payload.description || '').trim().slice(0, 500),
        aerodrome_id: payload.aerodrome_id || null,
        scopes,
        jeton_hash: hacherJetonInterop(jeton),
        jeton_prefixe: prefixeJetonInterop(jeton),
        actif: true,
        expire_le: payload.expire_le || null,
        created_by: payload.created_by || null,
        created_at: now,
        updated_at: now,
      })
      .select('id, nom, description, aerodrome_id, scopes, jeton_prefixe, actif, expire_le, dernier_appel_le, created_by, created_at, updated_at')
      .single()
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: { connecteur: data as unknown as ConnecteurInterop, jeton }, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function modifierConnecteurInterop(
  id: string,
  patch: { nom?: string; description?: string; scopes?: unknown; actif?: boolean; expire_le?: string | null; aerodrome_id?: string | null },
): Promise<DatastoreResult<ConnecteurInterop>> {
  try {
    const maj: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof patch.nom === 'string') maj.nom = patch.nom.trim().slice(0, 120)
    if (typeof patch.description === 'string') maj.description = patch.description.trim().slice(0, 500)
    if (patch.scopes !== undefined) {
      const scopes = scopesValides(patch.scopes)
      if (scopes.length === 0) return { data: null, error: 'Au moins un scope est requis.' }
      maj.scopes = scopes
    }
    if (typeof patch.actif === 'boolean') maj.actif = patch.actif
    if (patch.expire_le !== undefined) maj.expire_le = patch.expire_le || null
    if (patch.aerodrome_id !== undefined) maj.aerodrome_id = patch.aerodrome_id || null
    const { data, error } = await supabase
      .from('interop_connecteurs')
      .update(maj)
      .eq('id', id)
      .select('id, nom, description, aerodrome_id, scopes, jeton_prefixe, actif, expire_le, dernier_appel_le, created_by, created_at, updated_at')
      .maybeSingle()
    if (error) return { data: null, error: erreurLisible(error) }
    if (!data) return { data: null, error: 'INTROUVABLE' }
    return { data: data as unknown as ConnecteurInterop, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function supprimerConnecteurInterop(id: string): Promise<DatastoreResult<null>> {
  try {
    const { error } = await supabase.from('interop_connecteurs').delete().eq('id', id)
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: null, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

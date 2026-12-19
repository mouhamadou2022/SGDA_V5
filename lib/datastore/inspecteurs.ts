// lib/datastore/inspecteurs.ts — Domaine inspecteurs (extrait de lib/datastore.ts, zero changement).
// Point d'entree public : lib/datastore.ts (hub, re-export).

import { supabase } from '../supabase';
import type { Inspecteur } from '../store';
import { DatastoreResult, normalizeInspecteurCompetences } from './_shared';

// ─────────────────────────────────────────────────────────────
// INSPECTEURS
// ─────────────────────────────────────────────────────────────

export async function fetchInspecteurs(): Promise<DatastoreResult<Inspecteur[]>> {
  const { data, error } = await supabase.from('inspecteurs').select('*').order('nom')
  return { data: (data)?.map(normalizeInspecteurCompetences) ?? null, error: error?.message ?? null }
}

export async function checkMatriculeExists(matricule: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('inspecteurs')
    .select('id')
    .eq('matricule', matricule.trim())
    .is('deleted_at', null)
    .maybeSingle()
  return !error && data !== null
}

export async function checkEmailExists(email: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('inspecteurs')
    .select('id')
    .eq('email', email)
    .is('deleted_at', null)
    .maybeSingle()
  return !error && data !== null
}

export async function createInspecteur(payload: unknown): Promise<DatastoreResult<Inspecteur>> {
  const now = new Date().toISOString()
  // Payload hétérogène volontaire (appelants store) : whitelist stricte
  // vers les colonnes valides avant envoi.
  const src = payload as Record<string, unknown>

  // Nettoyer le payload pour n'envoyer que les colonnes valides
  const validColumns = [
    'id', 'matricule', 'prenom', 'nom', 'email', 'telephone',
    'type', 'service', 'domaine_principal', 'photo',
    'statut', 'competences', 'user_id', 'created_at', 'deleted_at', 'deleted_by'
  ]

  const cleanPayload: Record<string, unknown> = { created_at: now }

  for (const key of validColumns) {
    if (src[key] !== undefined) {
      // competences : colonne jsonb — stocker les objets complets
      if (key === 'competences') {
        cleanPayload[key] = Array.isArray(src[key]) ? src[key] : []
      } else {
        cleanPayload[key] = src[key]
      }
    }
  }


  const { data, error } = await supabase
    .from('inspecteurs')
    .insert(cleanPayload)
    .select()
    .single()
    
  return { data: data as Inspecteur | null, error: error?.message ?? null }
}

export async function updateInspecteur(id: string, payload: Partial<Inspecteur>): Promise<DatastoreResult<Inspecteur>> {
  const lancer = (p: Record<string, unknown>) => supabase
    .from('inspecteurs')
    .update(p)
    .eq('id', id)
    .select()
    .single()

  let { data, error } = await lancer(payload as Record<string, unknown>)

  // Filet de sécurité tant que la section SQL « carrière inspecteur » n'est pas
  // exécutée : on réessaie sans les colonnes optionnelles de carrière pour ne
  // jamais bloquer une mise à jour d'inspecteur (grade, domaine, etc.).
  if (error && /date_nomination_grade|historique_carriere/i.test(error.message || '')) {
    const { date_nomination_grade: _d, historique_carriere: _h, ...rest } = payload as Record<string, unknown>
    if (Object.keys(rest).length === 0) return { data: null, error: null }
    const retry = await lancer(rest)
    data = retry.data
    error = retry.error
  }

  return { data: data as Inspecteur | null, error: error?.message ?? null }
}

export async function deleteInspecteur(id: string): Promise<DatastoreResult<null>> {
  const { error } = await supabase.from('inspecteurs').delete().eq('id', id)
  return { data: null, error: error?.message ?? null }
}

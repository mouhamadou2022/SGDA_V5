// lib/datastore/regulatoryUpdates.ts — Mises à jour réglementaires et suivi
// par aérodrome (table SQL 25). Repli explicite si la migration n'est pas
// exécutée (code TABLE_ABSENTE).

import { supabase } from '../supabase'
import { DatastoreResult } from './_shared'
import type {
  MiseAJourReglementaire,
  PartieAmendee,
  SuiviMiseAJourReglementaire,
} from '@/lib/reglementaire/misesAJour'

function estTableAbsente(message: string | undefined): boolean {
  if (!message) return false
  return /regulatory_updates|regulatory_update_suivi/i.test(message)
    || /42P01/i.test(message)
    || /PGRST205/i.test(message)
    || /Could not find the table/i.test(message)
}

function erreurLisible(error: { message?: string } | null): string | null {
  if (!error) return null
  return estTableAbsente(error.message) ? 'TABLE_ABSENTE' : (error.message || 'Erreur')
}

function normaliserUpdate(row: Record<string, unknown>): MiseAJourReglementaire {
  return {
    ...(row as unknown as MiseAJourReglementaire),
    parties_amendees: Array.isArray(row.parties_amendees)
      ? row.parties_amendees as PartieAmendee[]
      : [],
    shared_aerodrome_ids: Array.isArray(row.shared_aerodrome_ids)
      ? row.shared_aerodrome_ids as string[]
      : [],
    impact: (row.impact === 'majeur' || row.impact === 'mineur') ? row.impact : 'modere',
    statut: row.statut === 'archive' ? 'archive' : 'publie',
  }
}

export async function listerRegulatoryUpdates(
  filtres: { documentId?: string; includeArchives?: boolean } = {},
): Promise<DatastoreResult<MiseAJourReglementaire[]>> {
  try {
    let requete = supabase
      .from('regulatory_updates')
      .select('*')
      .order('date_publication', { ascending: false })
      .limit(200)
    if (filtres.documentId) requete = requete.eq('document_id', filtres.documentId)
    if (!filtres.includeArchives) requete = requete.eq('statut', 'publie')
    const { data, error } = await requete
    if (error) return { data: null, error: erreurLisible(error) }
    return {
      data: (Array.isArray(data) ? data : []).map(r => normaliserUpdate(r as Record<string, unknown>)),
      error: null,
    }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function creerRegulatoryUpdate(payload: {
  document_id: string
  titre: string
  version_precedente?: string | null
  version_nouvelle?: string | null
  impact?: 'majeur' | 'modere' | 'mineur'
  resume?: string
  parties_amendees?: PartieAmendee[]
  echeance?: string | null
  shared_aerodrome_ids?: string[]
  formation_requise?: boolean
  formation_titre?: string | null
  formation_description?: string | null
  formation_duree_heures?: number | null
  created_by?: string | null
}): Promise<DatastoreResult<MiseAJourReglementaire>> {
  try {
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('regulatory_updates')
      .insert({
        document_id: payload.document_id,
        titre: payload.titre,
        version_precedente: payload.version_precedente ?? null,
        version_nouvelle: payload.version_nouvelle ?? null,
        impact: payload.impact ?? 'modere',
        resume: payload.resume ?? '',
        parties_amendees: payload.parties_amendees ?? [],
        date_publication: now,
        echeance: payload.echeance ?? null,
        shared_aerodrome_ids: payload.shared_aerodrome_ids ?? [],
        formation_requise: payload.formation_requise === true,
        formation_titre: payload.formation_titre ?? null,
        formation_description: payload.formation_description ?? null,
        formation_duree_heures: payload.formation_duree_heures ?? null,
        statut: 'publie',
        created_by: payload.created_by ?? null,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single()
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: normaliserUpdate(data as Record<string, unknown>), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function mettreAJourRegulatoryUpdate(
  id: string,
  patch: Partial<Pick<MiseAJourReglementaire, 'statut' | 'titre' | 'resume' | 'impact' | 'echeance' | 'shared_aerodrome_ids'>>,
): Promise<DatastoreResult<MiseAJourReglementaire>> {
  if (!id) return { data: null, error: 'Mise à jour manquante' }
  try {
    const { data, error } = await supabase
      .from('regulatory_updates')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .maybeSingle()
    if (error) return { data: null, error: erreurLisible(error) }
    if (!data) return { data: null, error: 'INTROUVABLE' }
    return { data: normaliserUpdate(data as Record<string, unknown>), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function listerSuivisRegulatoryUpdates(
  aerodromeId?: string,
): Promise<DatastoreResult<SuiviMiseAJourReglementaire[]>> {
  try {
    let requete = supabase
      .from('regulatory_update_suivi')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(500)
    if (aerodromeId) requete = requete.eq('aerodrome_id', aerodromeId)
    const { data, error } = await requete
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: (Array.isArray(data) ? data : []) as unknown as SuiviMiseAJourReglementaire[], error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function enregistrerSuiviRegulatoryUpdate(
  updateId: string,
  aerodromeId: string,
  patch: Partial<Omit<SuiviMiseAJourReglementaire, 'id' | 'update_id' | 'aerodrome_id'>>,
  userId?: string | null,
): Promise<DatastoreResult<SuiviMiseAJourReglementaire>> {
  if (!updateId || !aerodromeId) return { data: null, error: 'Paramètres manquants' }
  try {
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('regulatory_update_suivi')
      .upsert(
        {
          update_id: updateId,
          aerodrome_id: aerodromeId,
          ...patch,
          updated_by: userId ?? null,
          updated_at: now,
        },
        { onConflict: 'update_id,aerodrome_id' },
      )
      .select('*')
      .maybeSingle()
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: data as unknown as SuiviMiseAJourReglementaire, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

// lib/datastore/userModules.ts — Modules désactivés par utilisateur.
// Table user_modules : RLS lecture admin ou propriétaire, écriture admin.
// Complète user_preferences (préférences d'affichage) sans mélanger les concepts.

import { supabase } from '../supabase';
import type { DatastoreResult } from './_shared';

export interface UserModuleOverrideRow {
  user_id: string;
  modules_desactives: string[];
  updated_at?: string;
  updated_by?: string | null;
}

export async function fetchUserModuleOverride(
  userId: string,
): Promise<DatastoreResult<UserModuleOverrideRow | null>> {
  const { data, error } = await supabase
    .from('user_modules')
    .select('user_id, modules_desactives, updated_at, updated_by')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { data: null, error: error.message ?? 'Erreur chargement modules utilisateur' };
  return { data: (data as UserModuleOverrideRow | null) ?? null, error: null };
}

export async function fetchAllUserModuleOverrides(): Promise<DatastoreResult<UserModuleOverrideRow[]>> {
  const { data, error } = await supabase
    .from('user_modules')
    .select('user_id, modules_desactives, updated_at, updated_by')
    .order('updated_at', { ascending: false });
  if (error) return { data: null, error: error.message ?? 'Erreur chargement modules utilisateurs' };
  return { data: (data as UserModuleOverrideRow[] | null) ?? [], error: null };
}

export async function saveUserModuleOverride(
  userId: string,
  modulesDesactives: string[],
  updatedBy?: string | null,
): Promise<DatastoreResult<null>> {
  const { error } = await supabase
    .from('user_modules')
    .upsert(
      {
        user_id: userId,
        modules_desactives: modulesDesactives,
        updated_at: new Date().toISOString(),
        updated_by: updatedBy || null,
      },
      { onConflict: 'user_id' },
    );
  return { data: null, error: error?.message ?? null };
}

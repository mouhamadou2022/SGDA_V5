// lib/datastore/appSettings.ts — Paramètres d'organisation & préférences utilisateur.
// app_settings : clé/valeur JSON, lecture authentifiée, écriture admin (RLS).
// user_preferences : une ligne par utilisateur, RLS owner.

import { supabase } from '../supabase';
import type { DatastoreResult } from './_shared';
import type { OrganisationAppearance, UserPreferences } from '../preferences';

export interface AppSettingRow {
  key: string;
  value: unknown;
  updated_at?: string;
  updated_by?: string | null;
}

export async function fetchAllAppSettings(): Promise<DatastoreResult<AppSettingRow[]>> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value, updated_at, updated_by')
    .order('key', { ascending: true });
  if (error) return { data: null, error: error.message ?? 'Erreur chargement paramètres' };
  return { data: (data as AppSettingRow[] | null) ?? [], error: null };
}

export async function fetchAppSetting<T = unknown>(key: string): Promise<DatastoreResult<T | null>> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', key)
    .maybeSingle();
  if (error) return { data: null, error: error.message ?? 'Erreur chargement paramètre' };
  if (!data) return { data: null, error: null };
  return { data: ((data as { value?: T }).value ?? null) as T | null, error: null };
}

export async function saveAppSetting(
  key: string,
  value: unknown,
  updatedBy?: string | null,
): Promise<DatastoreResult<null>> {
  const { error } = await supabase
    .from('app_settings')
    .upsert(
      {
        key,
        value,
        updated_at: new Date().toISOString(),
        updated_by: updatedBy || null,
      },
      { onConflict: 'key' },
    );
  return { data: null, error: error?.message ?? null };
}

export async function enregistrerApparenceOrganisation(
  apparence: OrganisationAppearance,
  updatedBy?: string | null,
): Promise<DatastoreResult<null>> {
  return saveAppSetting('appearance', apparence, updatedBy);
}

export async function fetchUserPreferences(
  userId: string,
): Promise<DatastoreResult<UserPreferences | null>> {
  const { data, error } = await supabase
    .from('user_preferences')
    .select('preferences')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { data: null, error: error.message ?? 'Erreur chargement préférences' };
  if (!data) return { data: null, error: null };
  return { data: ((data as { preferences?: UserPreferences }).preferences ?? null) as UserPreferences | null, error: null };
}

export async function enregistrerUserPreferences(
  userId: string,
  prefs: UserPreferences,
): Promise<DatastoreResult<null>> {
  const { error } = await supabase
    .from('user_preferences')
    .upsert(
      {
        user_id: userId,
        preferences: prefs,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
  return { data: null, error: error?.message ?? null };
}

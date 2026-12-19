// lib/services/serverAppSettings.ts — Lecture serveur des paramètres d'organisation.
// Utilisé par les routes API (email/SMS) avec la clé service_role, en best-effort :
// toute erreur (table absente, Supabase indisponible) laisse le comportement par défaut.

import { createClient } from '@supabase/supabase-js'

export async function lireParametreServeur<T = unknown>(key: string): Promise<T | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return null
  try {
    const supabaseAdmin = createClient(url, serviceKey, { auth: { persistSession: false } })
    const { data, error } = await supabaseAdmin
      .from('app_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle()
    if (error || !data) return null
    return ((data as { value?: T }).value ?? null) as T | null
  } catch {
    return null
  }
}

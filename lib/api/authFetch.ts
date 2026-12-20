// lib/api/authFetch.ts
// Appel API client avec injection automatique du JWT Supabase courant.
// Les routes serveur utilisant service_role vérifient ce jeton via requireAuth.

import { supabase } from '../supabase'

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers || {})
  try {
    if (typeof window !== 'undefined') {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`)
      }
    }
  } catch { /* pas de session : la route répondra 401 */ }
  return fetch(input, { ...init, headers })
}

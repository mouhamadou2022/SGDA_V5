// lib/api/exemptions.ts
// Client-side wrapper pour l'API exemptions (contourne RLS via service_role).
// Miroir de lib/api/homologations.ts — la route vérifie la session et le rôle.

import { supabase } from '../supabase'
import type { Exemption } from '@/lib/store'

async function entetes(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  try {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (token) headers.Authorization = `Bearer ${token}`
  } catch {
    /* session absente : la route répondra 401 */
  }
  return headers
}

export async function createExemptionApi(data: Partial<Exemption>): Promise<{ data?: Exemption; error?: string }> {
  try {
    const res = await fetch('/api/exemptions', {
      method: 'POST',
      headers: await entetes(),
      body: JSON.stringify(data),
    })
    const json = await res.json()
    if (!res.ok) return { error: json.error || `HTTP ${res.status}` }
    return { data: json.data as Exemption }
  } catch (err) {
    return { error: String(err) }
  }
}

export async function updateExemptionApi(id: string, data: Partial<Exemption>): Promise<{ data?: Exemption; error?: string }> {
  try {
    const res = await fetch('/api/exemptions', {
      method: 'PUT',
      headers: await entetes(),
      body: JSON.stringify({ id, ...data }),
    })
    const json = await res.json()
    if (!res.ok) return { error: json.error || `HTTP ${res.status}` }
    return { data: json.data as Exemption }
  } catch (err) {
    return { error: String(err) }
  }
}

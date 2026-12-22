// lib/usoap/audit.ts
// Traçabilité USOAP : journal d'audit et journal d'événements (insertion seule).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { ActeurUsoap } from '@/lib/usoap/types'

export interface EntreeAudit {
  acteur?: ActeurUsoap | null
  action: string
  entiteType: string
  entiteId?: string | null
  avant?: unknown
  apres?: unknown
  motif?: string | null
}

export async function journaliserAudit(client: SupabaseClient, entree: EntreeAudit): Promise<void> {
  try {
    await client.from('usoap_audit_log').insert({
      acteur_id: entree.acteur?.userId ?? null,
      acteur_role: entree.acteur?.role ?? null,
      action: entree.action,
      entite_type: entree.entiteType,
      entite_id: entree.entiteId ?? null,
      avant: entree.avant ?? null,
      apres: entree.apres ?? null,
      motif: entree.motif ?? null,
    })
  } catch (error) {
    console.error('[usoap/audit] échec journalisation', error)
  }
}

export interface EntreeEvenement {
  cycleId?: string | null
  typeEvenement: string
  entiteType: string
  entiteId?: string | null
  payload?: Record<string, unknown>
  acteur?: ActeurUsoap | null
}

export async function emettreEvenement(client: SupabaseClient, entree: EntreeEvenement): Promise<void> {
  try {
    await client.from('usoap_evenements').insert({
      cycle_id: entree.cycleId ?? null,
      type_evenement: entree.typeEvenement,
      entite_type: entree.entiteType,
      entite_id: entree.entiteId ?? null,
      payload: entree.payload ?? {},
      acteur_id: entree.acteur?.userId ?? null,
      acteur_role: entree.acteur?.role ?? null,
    })
  } catch (error) {
    console.error('[usoap/event] échec émission', error)
  }
}

export async function journaliserPacEvenement(
  client: SupabaseClient,
  params: {
    pacId: string
    typeEvenement: string
    acteur?: ActeurUsoap | null
    avant?: unknown
    apres?: unknown
    motif?: string | null
  },
): Promise<void> {
  try {
    await client.from('usoap_pac_evenements').insert({
      pac_id: params.pacId,
      type_evenement: params.typeEvenement,
      acteur_id: params.acteur?.userId ?? null,
      acteur_role: params.acteur?.role ?? null,
      avant: params.avant ?? null,
      apres: params.apres ?? null,
      motif: params.motif ?? null,
    })
  } catch (error) {
    console.error('[usoap/pac-event] échec journalisation', error)
  }
}

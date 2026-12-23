// lib/registreFocus.ts
// Navigation profonde vers le Registre officiel depuis les vues « Terminés »
// (Planning, Surveillance, Écarts & PAC) et construction d'une entrée minimale
// pour l'explication IA à la demande.

import type { RegistreEntry } from '@/lib/store'

export type RegistreFocusType = 'surveillance' | 'ecart'

export interface RegistreFocus {
  sourceType: RegistreFocusType
  sourceId: string
  label?: string | null
}

const CLE_FOCUS = 'sgda_registre_focus'

export function enregistrerFocusRegistre(focus: RegistreFocus): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(CLE_FOCUS, JSON.stringify(focus))
  } catch {
    // stockage indisponible : le registre s'ouvrira simplement sur son tableau de bord
  }
}

export function consommerFocusRegistre(): RegistreFocus | null {
  if (typeof window === 'undefined') return null
  try {
    const brut = window.sessionStorage.getItem(CLE_FOCUS)
    if (!brut) return null
    window.sessionStorage.removeItem(CLE_FOCUS)
    const parsed = JSON.parse(brut)
    if (parsed && (parsed.sourceType === 'surveillance' || parsed.sourceType === 'ecart') && typeof parsed.sourceId === 'string' && parsed.sourceId) {
      return parsed as RegistreFocus
    }
  } catch {
    return null
  }
  return null
}

export function construireEntreeExplication(params: {
  type: RegistreFocusType
  sourceId: string
  reference: string
  titre: string
  description?: string | null
  dateEntree?: string | null
  aerodromeId?: string | null
  fichiers?: Array<{ nom: string; url: string }>
  timeline?: Array<{ id: string; etape: string; date: string; acteur: string; acteur_role: string; details?: string; fichiers?: Array<{ nom: string; url: string }> }>
}): RegistreEntry {
  const date = params.dateEntree || new Date().toISOString()
  return {
    id: `focus-${params.type}-${params.sourceId}`,
    type: params.type,
    reference: params.reference || params.sourceId,
    titre: params.titre || params.reference || params.sourceId,
    description: params.description || '',
    date_entree: date,
    aerodrome_id: params.aerodromeId || undefined,
    fichiers: params.fichiers || [],
    timeline: params.timeline || [],
    statut: 'archive',
    auto_generated: true,
    source_id: params.sourceId,
    source_type: params.type,
    created_at: date,
    created_by: 'systeme',
  }
}

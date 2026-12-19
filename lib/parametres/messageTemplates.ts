// lib/parametres/messageTemplates.ts — Gabarits des messages métier.
// Permet à l'admin de surcharger titre/message des notifications centrales
// (notificationService) sans redéploiement. Vide = message par défaut inchangé.
// Variables disponibles : {{nom_variable}}.

import type { EventType } from '../services/notificationService'

export interface GabaritMessage {
  title?: string
  message?: string
}

export type GabaritsMessages = Partial<Record<EventType, GabaritMessage>>

export interface ModeleMessageEditable {
  event: EventType
  label: string
  variables: string[]
}

export const MESSAGE_TEMPLATES_SETTING_KEY = 'message_templates'
export const MESSAGE_TEMPLATES_STORAGE_KEY = 'sgda-message-templates'

export const MODELES_MESSAGES: readonly ModeleMessageEditable[] = [
  { event: 'surveillance_planifiee', label: 'Surveillance planifiée', variables: ['type_surveillance', 'date_debut'] },
  { event: 'surveillance_transmise', label: 'Rapport de surveillance transmis', variables: ['date_fin'] },
  { event: 'surveillance_terminee', label: 'Surveillance terminée', variables: ['date_debut'] },
  { event: 'checklist_deleguee', label: 'Checklist déléguée', variables: ['delegue_par'] },
  { event: 'ecart_ouvert', label: 'Nouvel écart relevé', variables: ['niveau_risque', 'reference'] },
  { event: 'ecart_ferme', label: 'Écart clôturé', variables: ['reference'] },
  { event: 'ecart_en_retard', label: 'Écart en retard', variables: ['reference', 'jours_retard'] },
  { event: 'pac_soumis', label: 'PAC soumis', variables: ['soumis_par', 'reference_ecart'] },
  { event: 'pac_accepte', label: 'PAC accepté', variables: ['reference_ecart'] },
  { event: 'pac_refuse', label: 'PAC refusé', variables: ['motif', 'reference_ecart'] },
  { event: 'pac_en_retard', label: 'PAC en retard', variables: ['jours_retard', 'reference_ecart'] },
  { event: 'preuves_soumises', label: 'Preuves soumises', variables: ['soumis_par', 'reference_pac'] },
  { event: 'preuves_acceptees', label: 'Preuves acceptées', variables: ['reference_ecart'] },
  { event: 'preuves_refusees', label: 'Preuves refusées', variables: ['motif', 'reference_ecart'] },
  { event: 'profil_risque_alerte', label: 'Alerte profil de risque', variables: ['niveau', 'score'] },
  { event: 'profil_risque_ameliore', label: 'Profil de risque amélioré', variables: ['score'] },
  { event: 'evenement_securite', label: 'Événement de sécurité', variables: ['aerodrome_id', 'critique'] },
  { event: 'code_expiration', label: 'Code d’accès expiré', variables: ['date_expiration'] },
  { event: 'dossier_impute', label: 'Dossier imputé', variables: ['nom_dossier', 'impute_par'] },
  { event: 'charge_travail_elevee', label: 'Charge de travail élevée', variables: ['nombre_dossiers', 'taux_occupation'] },
  { event: 'document_partage', label: 'Document partagé', variables: ['nom_document', 'partage_par', 'message'] },
]

const EVENEMENTS_VALIDES = new Set<string>(MODELES_MESSAGES.map(m => m.event))

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* défauts */ }
  }
  return {}
}

function borneTexte(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : ''
}

export function normaliserGabaritsMessages(raw: unknown): GabaritsMessages {
  const r = asRecord(raw)
  const out: GabaritsMessages = {}
  for (const [event, val] of Object.entries(r)) {
    if (!EVENEMENTS_VALIDES.has(event)) continue
    const v = asRecord(val)
    const title = borneTexte(v.title, 200)
    const message = borneTexte(v.message, 1200)
    if (title || message) out[event as EventType] = { ...(title ? { title } : {}), ...(message ? { message } : {}) }
  }
  return out
}

function copieDefauts(): GabaritsMessages {
  return {}
}

export function lireGabaritsMessagesCache(): GabaritsMessages {
  if (typeof window === 'undefined') return copieDefauts()
  try {
    const raw = window.localStorage.getItem(MESSAGE_TEMPLATES_STORAGE_KEY)
    if (!raw) return copieDefauts()
    return normaliserGabaritsMessages(JSON.parse(raw))
  } catch { return copieDefauts() }
}

let courant: GabaritsMessages = lireGabaritsMessagesCache()

export function ecrireGabaritsMessagesCache(gabarits: GabaritsMessages): GabaritsMessages {
  const next = normaliserGabaritsMessages(gabarits)
  courant = next
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(MESSAGE_TEMPLATES_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  return next
}

export function appliquerGabaritsMessages(raw: unknown): GabaritsMessages {
  const next = normaliserGabaritsMessages(raw)
  courant = next
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(MESSAGE_TEMPLATES_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  return next
}

export function lireGabaritsMessages(): GabaritsMessages {
  return courant
}

export function interpolerModele(modele: string, ctx: Record<string, unknown>): string {
  return modele.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, cle: string) => {
    const valeur = ctx[cle]
    if (valeur == null) return ''
    if (typeof valeur === 'string' || typeof valeur === 'number' || typeof valeur === 'boolean') return String(valeur)
    return ''
  })
}

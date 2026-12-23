// lib/notificationsInbox.ts
// Boîte de réception in-app : filtrage, regroupement des doublons, tri par
// importance puis date. Fonctions pures et testées, sans dépendance UI.

import type { Notification } from './store/notificationsSlice'

export type FiltreNiveauNotification = 'tous' | Notification['type']

export interface FiltreNotificationsOptions {
  recherche?: string
  visibilite?: 'toutes' | 'non_lues'
  niveau?: FiltreNiveauNotification
  module?: string
}

export interface GroupeNotification {
  cle: string
  derniere: Notification
  ids: string[]
  occurrences: number
  nonLues: number
}

const POIDS_IMPORTANCE: Record<Notification['type'], number> = {
  danger: 0,
  warning: 1,
  info: 2,
  success: 3,
}

export function normaliserTexteNotification(valeur: unknown): string {
  return String(valeur ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function moduleDeNotification(n: Notification): string | null {
  if (!n.data || typeof n.data !== 'object') return null
  const module = (n.data as { module?: unknown }).module
  return typeof module === 'string' && module.trim() ? module.trim() : null
}

function signatureNotification(n: Notification): string {
  return `${n.type}|${n.title || ''}|${n.message}|${moduleDeNotification(n) || ''}`
}

export function filtrerNotifications(
  notifications: Notification[],
  options: FiltreNotificationsOptions = {},
): Notification[] {
  const { recherche = '', visibilite = 'toutes', niveau = 'tous', module = 'tous' } = options
  const mots = normaliserTexteNotification(recherche).split(/\s+/).filter(Boolean)
  return (notifications || []).filter((n) => {
    if (visibilite === 'non_lues' && n.read_at) return false
    if (niveau !== 'tous' && n.type !== niveau) return false
    if (module !== 'tous' && (moduleDeNotification(n) || '') !== module) return false
    if (mots.length > 0) {
      const haystack = normaliserTexteNotification(`${n.title || ''} ${n.message || ''}`)
      if (!mots.every((mot) => haystack.includes(mot))) return false
    }
    return true
  })
}

/** Regroupe les doublons (même type, titre, message et module). */
export function grouperNotifications(notifications: Notification[]): GroupeNotification[] {
  const groupes = new Map<string, GroupeNotification>()
  for (const n of notifications || []) {
    const cle = signatureNotification(n)
    const existant = groupes.get(cle)
    if (!existant) {
      groupes.set(cle, {
        cle,
        derniere: n,
        ids: [n.id],
        occurrences: 1,
        nonLues: n.read_at ? 0 : 1,
      })
      continue
    }
    existant.occurrences++
    existant.ids.push(n.id)
    if (!n.read_at) existant.nonLues++
    if (new Date(n.sent_at).getTime() > new Date(existant.derniere.sent_at).getTime()) {
      existant.derniere = n
    }
  }
  return [...groupes.values()]
}

/** Trie : non-lues d'abord, puis danger > warning > info > success, puis date. */
export function trierGroupesNotifications(groupes: GroupeNotification[]): GroupeNotification[] {
  return [...groupes].sort((a, b) => {
    const aLue = a.nonLues > 0 ? 0 : 1
    const bLue = b.nonLues > 0 ? 0 : 1
    if (aLue !== bLue) return aLue - bLue
    const poids = POIDS_IMPORTANCE[a.derniere.type] - POIDS_IMPORTANCE[b.derniere.type]
    if (poids !== 0) return poids
    const dateA = new Date(a.derniere.sent_at).getTime() || 0
    const dateB = new Date(b.derniere.sent_at).getTime() || 0
    if (dateA !== dateB) return dateB - dateA
    return b.occurrences - a.occurrences
  })
}

export function compterNonLuesParNiveau(notifications: Notification[]): {
  danger: number
  warning: number
  info: number
  success: number
  total: number
} {
  const compteurs = { danger: 0, warning: 0, info: 0, success: 0, total: 0 }
  for (const n of notifications || []) {
    if (n.read_at) continue
    compteurs.total++
    if (n.type in compteurs) compteurs[n.type as keyof typeof compteurs]++
  }
  return compteurs
}

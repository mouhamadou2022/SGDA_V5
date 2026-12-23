// lib/services/escaladesNotifications.ts
// Logique pure d'escalade des alertes exigeant un accusé de réception (R4).
// Partagée entre le contrôle client (notificationsSlice) et le cron serveur.

export interface NotificationEscaladeCandidate {
  id: string
  title?: string | null
  message: string
  sent_at: string
  link?: string | null
  exige_accuse?: boolean | null
  accuse_reception?: unknown
  data?: Record<string, unknown> | null
}

export const DELAI_ESCALADE_HEURES: Record<string, number> = {
  critique: 24,
  eleve: 72,
}

export function delaiEscaladeHeures(niveau?: unknown): number {
  return typeof niveau === 'string' && DELAI_ESCALADE_HEURES[niveau] !== undefined
    ? DELAI_ESCALADE_HEURES[niveau]
    : DELAI_ESCALADE_HEURES.eleve
}

/** Retourne les notifications exigeant un accusé qui ont dépassé leur délai. */
export function notificationsAEscalader<T extends NotificationEscaladeCandidate>(
  notifications: readonly T[],
  maintenant: number = Date.now(),
): T[] {
  return (notifications || []).filter((n) => {
    if (!n.exige_accuse || n.accuse_reception) return false
    const data = n.data && typeof n.data === 'object' ? n.data : {}
    if (data.escaladee) return false
    const niveau = (data as { niveau?: unknown }).niveau
    const delaiH = delaiEscaladeHeures(niveau)
    const ageH = (maintenant - new Date(n.sent_at).getTime()) / 3600000
    return Number.isFinite(ageH) && ageH >= delaiH
  })
}

export function messageEscaladeNotification(n: NotificationEscaladeCandidate): string {
  const data = n.data && typeof n.data === 'object' ? n.data : {}
  const delaiH = delaiEscaladeHeures((data as { niveau?: unknown }).niveau)
  return `« ${n.title || n.message.slice(0, 80)} » non pris en compte sous ${delaiH} h. Intervention requise.`
}

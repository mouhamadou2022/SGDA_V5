// lib/services/emailNotificationClient.ts
// Petit helper client pour déclencher un email métier (route centralisée
// /api/notifications/email : personnalisation AERORISQ + signature SGDA/AERORISQ).

import { authFetch } from '@/lib/api/authFetch'

export interface UtilisateurEmailPrefs {
  email?: string | null
  notification_email?: string | null
  notifications_email?: boolean | null
}

export interface EmailUtilisateurParams {
  user?: UtilisateurEmailPrefs | null
  subject: string
  message?: string
  template?: string
  data?: Record<string, unknown>
  link?: string
  context?: Record<string, unknown>
}

/** Renvoie true si un email a été déclenché (best-effort, non bloquant). */
export function envoyerEmailUtilisateur(params: EmailUtilisateurParams): boolean {
  const user = params.user
  if (!user || user.notifications_email === false) return false
  const to = (user.notification_email || user.email || '').trim()
  if (!to) return false
  authFetch('/api/notifications/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to,
      subject: params.subject,
      message: params.message,
      template: params.template,
      data: params.data,
      link: params.link,
      context: params.context,
    }),
  }).catch(() => {})
  return true
}

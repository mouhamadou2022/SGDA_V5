// lib/messagerieOutlook.ts
// Pont « Ouvrir dans Outlook » : prépare un email (mailto:) à partir d'un
// fil de messagerie. Fonctionne avec Outlook desktop, Outlook web et tout
// client mail par défaut. Aucun secret, aucune dépendance externe.

export interface EmailOutlookParams {
  to?: string | null
  cc?: string[]
  subject: string
  body: string
}

export interface UtilisateurEmailLike {
  email?: string | null
  notification_email?: string | null
}

export function emailUtilisateur(u: UtilisateurEmailLike | null | undefined): string {
  if (!u) return ''
  return String(u.notification_email || u.email || '').trim()
}

export function construireMailtoOutlook(params: EmailOutlookParams): string {
  const to = String(params.to || '').trim()
  const parts: string[] = []
  if (params.cc && params.cc.length > 0) {
    parts.push(`cc=${encodeURIComponent(params.cc.join(','))}`)
  }
  parts.push(`subject=${encodeURIComponent(params.subject || '')}`)
  parts.push(`body=${encodeURIComponent(params.body || '')}`)
  return `mailto:${encodeURIComponent(to)}?${parts.join('&')}`
}

export function construireCorpsEmailDepuisFil(params: {
  sujet: string
  contexte?: { label: string; reference: string; titre: string } | null
  dernierMessage?: { auteur: string; date: string; corps: string } | null
}): string {
  const lignes: string[] = ['Bonjour,', '']
  if (params.contexte) {
    lignes.push(`Contexte ${params.contexte.label} : ${params.contexte.reference} — ${params.contexte.titre}`, '')
  }
  if (params.dernierMessage) {
    lignes.push(
      `Dernier message (${params.dernierMessage.auteur} — ${params.dernierMessage.date}) :`,
      params.dernierMessage.corps,
      '',
    )
  }
  lignes.push('---', 'Réponse préparée depuis la messagerie SGDA ANACIM.')
  return lignes.join('\n')
}

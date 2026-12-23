import { authFetch } from '@/lib/api/authFetch'
// lib/notifications.ts - Système de notifications pour suppressions en cascade

import type { AppStore } from './store'
import { formatDateHeure } from './utils'

let _getState: (() => AppStore) | null = null
async function getState(): Promise<AppStore> {
  if (!_getState) {
    const { useAppStore } = await import('./store')
    _getState = () => useAppStore.getState()
  }
  return _getState!()
}

export interface CascadeResult {
  type: string
  count: number
  status?: string
  kept?: boolean
}

// Cache du mode sandbox Resend : on ne log que la première fois pour éviter
// de spammer la console tant que le domaine n'est pas vérifié.
let _sandboxWarned = false

function htmlEnTexteEmail(html: string): string {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function sendEmail(notification: { to: string; subject: string; html: string }): Promise<void> {
  try {
    const res = await authFetch('/api/notifications/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: notification.to,
        subject: notification.subject,
        message: htmlEnTexteEmail(notification.html),
      }),
    })
    if (!res.ok) {
      let sandbox = false
      let message = ''
      try {
        const body = await res.json()
        sandbox = /only send testing emails|restricted to only send emails|not verified/i.test(body?.error || body?.detail?.message || '')
        message = body?.error || body?.detail?.message || res.statusText
      } catch {
        message = await res.text()
      }
      if (sandbox && !_sandboxWarned) {
        _sandboxWarned = true
        console.warn('[notifications.ts] Email non envoyé : la clé Resend est en mode test (sandbox). Les notifications in-app restent actives. Vérifiez le domaine sur https://resend.com/domains puis utilisez une clé de production.')
      } else if (!sandbox) {
        console.error('[notifications.ts] Échec envoi email:', message)
      }
    }
  } catch (err) {
    console.error('[notifications.ts] Erreur envoi email:', err)
  }
}

/**
 * Notifie les administrateurs d'une suppression en cascade
 */
export async function notifyDeletionCascade(
  entityType: 'aerodrome' | 'inspecteur',
  entityName: string,
  cascadeResults: CascadeResult[],
  deletedBy: string
): Promise<void> {
  const state = await getState()
  
  // 1. Récupérer les admins
  const admins = state.utilisateurs.filter(u => 
    ['dg_anacim', 'admin'].includes(u.role)
  )
  
  // 2. Créer le contenu de l'email
  const itemsToDelete = cascadeResults.filter(r => !r.kept)
  const itemsKept = cascadeResults.filter(r => r.kept)
  
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #bd3434;">⚠️ Suppression en cascade</h2>
      <p>Un <strong>${entityType}</strong> a été supprimé avec cascade.</p>
      
      <div style="background: #fbf0f0; border: 1px solid #efd0d0; padding: 15px; border-radius: 8px; margin: 20px 0;">
        <p><strong>Élément supprimé :</strong> ${entityName}</p>
        <p><strong>Supprimé par :</strong> ${deletedBy}</p>
        <p><strong>Date :</strong> ${formatDateHeure(new Date())}</p>
      </div>
      
      ${itemsToDelete.length > 0 ? `
        <h3 style="color: #bd3434;">Éléments supprimés en cascade :</h3>
        <ul>
          ${itemsToDelete.map(item => `
            <li>${item.type} (${item.status || 'N/A'}) : ${item.count} élément(s)</li>
          `).join('')}
        </ul>
      ` : ''}
      
      ${itemsKept.length > 0 ? `
        <h3 style="color: #0b7a54;">Éléments conservés (archivés/terminés) :</h3>
        <ul>
          ${itemsKept.map(item => `
            <li>${item.type} (${item.status || 'N/A'}) : ${item.count} élément(s)</li>
          `).join('')}
        </ul>
      ` : ''}
      
      <p style="margin-top: 30px; font-size: 12px; color: #48566e;">
        Ceci est une notification automatique du système SGDA.
      </p>
    </div>
  `
  
  // 3. Envoyer aux admins
  for (const admin of admins) {
    if (!admin.email) continue;
    await sendEmail({
      to: admin.email,
      subject: `[SGDA] Suppression ${entityType} - ${entityName}`,
      html
    })
  }
  
  // 4. Créer notification in-app + email pour chaque admin
  for (const admin of admins) {
    state.addNotification({
      user_id: admin.id,
      type: 'warning',
      title: `Suppression ${entityType}`,
      message: `${entityName} supprimé avec cascade par ${deletedBy}`,
      link: '/historique',
      canal: 'email_sms'
    })
  }
}

/**
 * Notifie un inspecteur de la suppression d'une formation
 */
export async function notifyFormationDeleted(
  formationTitle: string,
  inspecteurId: string
): Promise<void> {
  const state = await getState()
  const inspecteur = state.inspecteurs.find(i => i.id === inspecteurId)
  
  if (!inspecteur) return
  
  await sendEmail({
    to: inspecteur.email,
    subject: `[SGDA] Formation annulée - ${formationTitle}`,
    html: `
      <p>Bonjour ${inspecteur.prenom},</p>
      <p>La formation <strong>${formationTitle}</strong> a été supprimée.</p>
      <p>Vos compétences associées seront mises à jour.</p>
    `
  })
  
  state.addNotification({
    user_id: inspecteurId,
    type: 'info',
    title: 'Formation supprimée',
    message: `La formation ${formationTitle} a été supprimée`,
    canal: 'email_sms'
  })
}

/**
 * Notifie l'équipe d'une surveillance supprimée
 */
export async function notifySurveillanceDeleted(
  surveillanceDate: string,
  equipeIds: string[]
): Promise<void> {
  const state = await getState()
  
  for (const userId of equipeIds) {
    const user = state.utilisateurs.find(u => u.id === userId)
    if (!user?.email) continue
    
    await sendEmail({
      to: user.email,
      subject: `[SGDA] Surveillance annulée - ${surveillanceDate}`,
      html: `
        <p>Bonjour ${user.prenom},</p>
        <p>La surveillance prévue le <strong>${surveillanceDate}</strong> a été supprimée.</p>
        <p>Vos plannings ont été mis à jour.</p>
      `
    })
    
    state.addNotification({
      user_id: userId,
      type: 'warning',
      title: 'Surveillance annulée',
      message: `Surveillance du ${surveillanceDate} supprimée`,
      canal: 'email_sms'
    })
  }
}

/**
 * Notifie le DG et le point focal de la suppression d'un aérodrome
 */
export async function notifyAerodromeDeleted(
  aerodromeNom: string,
  aerodromeCodeOaci: string,
  deletedBy: string
): Promise<void> {
  const state = await getState()
  
  // Récupérer les utilisateurs liés à cet aérodrome (DG, focal)
  const aerodromeUsers = state.utilisateurs.filter(u =>
    ['dg_operator', 'focal_operator'].includes(u.role) &&
    u.aerodrome_id &&
    (u.notification_email || u.email)
  )

  // Aussi notifier les admins
  const admins = state.utilisateurs.filter(u =>
    ['admin', 'dg_anacim'].includes(u.role) && u.email
  )

  const allRecipients = [...new Map([...aerodromeUsers, ...admins].map(u => [u.notification_email || u.email, u])).values()]
  
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #bd3434;">⚠️ Aérodrome supprimé</h2>
      <p>L'aérodrome <strong>${aerodromeNom}</strong> (${aerodromeCodeOaci}) a été supprimé du système SGDA.</p>
      
      <div style="background: #fbf0f0; border: 1px solid #efd0d0; padding: 15px; border-radius: 8px; margin: 20px 0;">
        <p><strong>Aérodrome :</strong> ${aerodromeNom} (${aerodromeCodeOaci})</p>
        <p><strong>Supprimé par :</strong> ${deletedBy}</p>
        <p><strong>Date :</strong> ${formatDateHeure(new Date())}</p>
      </div>
      
      <h3 style="color: #bd3434;">Éléments supprimés en cascade :</h3>
      <ul>
        <li>Surveillances associées</li>
        <li>Certifications et homologations</li>
        <li>Écarts et plans d'action</li>
        <li>Plannings</li>
        <li>Codes d'accès révoqués</li>
        <li>Profils de risque</li>
      </ul>
      
      <p style="margin-top: 30px; font-size: 12px; color: #48566e;">
        Ceci est une notification automatique du système SGDA.
      </p>
    </div>
  `
  
  for (const user of allRecipients) {
    const emailTo = user.notification_email || user.email
    if (!emailTo) continue;
    await sendEmail({
      to: emailTo,
      subject: `[SGDA] Aérodrome supprimé - ${aerodromeNom} (${aerodromeCodeOaci})`,
      html
    })
    
    state.addNotification({
      user_id: user.id,
      type: 'warning',
      title: 'Aérodrome supprimé',
      message: `L'aérodrome ${aerodromeNom} (${aerodromeCodeOaci}) a été supprimé`,
      link: '/aerodromes',
      canal: 'email_sms'
    })
  }
}

/**
 * Notifie un inspecteur de la suppression de son compte
 */
export async function notifyInspecteurDeleted(
  inspecteurPrenom: string,
  inspecteurNom: string,
  inspecteurEmail: string,
  deletedBy: string
): Promise<void> {
  if (!inspecteurEmail) return
  
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #bd3434;">⚠️ Compte inspecteur supprimé</h2>
      <p>Bonjour ${inspecteurPrenom},</p>
      <p>Votre compte inspecteur <strong>${inspecteurPrenom} ${inspecteurNom}</strong> a été supprimé du système SGDA.</p>
      
      <div style="background: #fbf0f0; border: 1px solid #efd0d0; padding: 15px; border-radius: 8px; margin: 20px 0;">
        <p><strong>Supprimé par :</strong> ${deletedBy}</p>
        <p><strong>Date :</strong> ${formatDateHeure(new Date())}</p>
      </div>
      
      <p>Vos participations aux formations et surveillances en cours ont été annulées.</p>
      
      <p style="margin-top: 30px; font-size: 12px; color: #48566e;">
        Ceci est une notification automatique du système SGDA.
      </p>
    </div>
  `
  
  await sendEmail({
    to: inspecteurEmail,
    subject: '[SGDA] Votre compte inspecteur a été supprimé',
    html
  })
}

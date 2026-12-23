import { authFetch } from '@/lib/api/authFetch'
// lib/store/notificationsSlice.ts — Phase 2 (monolithe modulaire)
// Tranche Notifications extraite du store monolithique, comportement identique.
// Lit getUtilisateur via get() (store composé) ; throttle email local au slice.

import type { StateCreator } from 'zustand'
import type { AppStore } from '../store'

// ─────────────────────────────────────────────────────────────
// Types (source unique — réexportés par lib/store.ts)
// ─────────────────────────────────────────────────────────────

export interface AccuseReception {
  par: string
  le: string
  commentaire?: string
}

export interface Notification {
  id: string
  user_id: string
  type: 'info' | 'success' | 'warning' | 'danger'
  title?: string
  message: string
  link?: string
  canal: 'in_app' | 'email' | 'sms' | 'email_sms'
  sent_at: string
  read_at?: string
  data?: Record<string, unknown>
  /**
   * R4 — alerte exigeante (ex. signalement critique délégué → chef) : « lu »
   * ne suffit pas, le destinataire doit accuser réception (pris en compte).
   * Sans accusé sous délai → escalade au chef SNA (verifierEscaladesNotifications).
   */
  exige_accuse?: boolean
  accuse_reception?: AccuseReception
}

// ─────────────────────────────────────────────────────────────
// Interface publique du slice
// ─────────────────────────────────────────────────────────────

export interface NotificationSlice {
  notifications: Notification[]
  unreadCount: number
  setNotifications: (notifications: Notification[]) => void
  addNotification: (notification: Omit<Notification, 'id' | 'sent_at'>) => void
  markAsRead: (id: string) => void
  markAsUnread: (id: string) => void
  markAllAsRead: () => void
  /** Supprime définitivement des notifications (uniquement les siennes). */
  deleteNotifications: (ids: string[]) => void
  /** Accuse réception d'une alerte exigeante (vaut lecture + prise en compte). */
  accuserReceptionNotification: (id: string, commentaire?: string) => void
  /**
   * Vigie horaire : alertes exigeantes non accusées sous délai
   * (critique 24 h, élevé 72 h, défaut 72 h) → escalade au chef SNA, une fois.
   */
  verifierEscaladesNotifications: () => void
  envoyerNotificationMultiCanal: (userId: string, notification: Omit<Notification, 'id' | 'sent_at' | 'user_id'>, canaux: Notification['canal'][]) => Promise<void>
}

// Throttle email : max 1 email/30s par utilisateur (déplacé avec le slice).
const emailThrottle = new Map<string, number>()

// ─────────────────────────────────────────────────────────────
// Créateur (composé dans lib/store.ts via ...createNotificationsSlice)
// ─────────────────────────────────────────────────────────────

export const createNotificationsSlice: StateCreator<AppStore, [], [], NotificationSlice> = (set, get) => ({
  notifications: [],
  unreadCount: 0,

  setNotifications: (notifications) => set({
    notifications,
    unreadCount: notifications.filter((n) => !n.read_at).length,
  }),

  addNotification: (notification) => {
    const currentUser = get().user
    // Un appelant peut notifier un autre utilisateur (relance admin, workflow
    // multi-destinataires) : la ligne est persistée côté serveur et livrée par
    // realtime au bon destinataire, mais elle ne doit PAS apparaître dans la
    // cloche locale de l'émetteur.
    const cible = notification.user_id || currentUser?.id || ''
    const estPourMoi = !currentUser || !cible || cible === currentUser.id
    const newNotification: Notification = {
      id: crypto.randomUUID(),
      sent_at: new Date().toISOString(),
      ...notification,
      user_id: cible,
    }
    if (estPourMoi) {
      set((state) => ({
        notifications: [newNotification, ...state.notifications],
        unreadCount: state.unreadCount + 1,
      }))
    }
    // Persister dans Supabase (fire & forget) - on envoie l'objet complet
    // (même id que la copie locale) pour que markAsRead/accusé ciblent la
    // bonne ligne distante.
    import('@/lib/datastore').then(({ sendNotification }) => {
      sendNotification(newNotification).catch(() => {})
    }).catch(() => {})
    const utilisateur = get().getUtilisateur?.(cible)
    // Email - throttle: max 1 email/30s par utilisateur
    if (
      (notification.canal === 'email' || notification.canal === 'email_sms') &&
      utilisateur &&
      utilisateur.notifications_email !== false
    ) {
      const now = Date.now()
      const lastSent = emailThrottle.get(cible) || 0
      if (now - lastSent >= 30000) {
        const emailTo = utilisateur.notification_email || utilisateur.email
        if (emailTo) {
          emailThrottle.set(cible, now)
          authFetch('/api/notifications/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: emailTo,
              subject: `SGDA - ${notification.title || 'Notification'}`,
              message: notification.message,
              link: notification.link,
              context: notification.data,
            })
          })
          .catch(() => {})
        }
      }
    }
    // SMS - uniquement si l'utilisateur a explicitement activé le SMS
    // (opt-in, coût externe) et possède un numéro.
    if (
      (notification.canal === 'sms' || notification.canal === 'email_sms') &&
      utilisateur?.notifications_sms === true &&
      utilisateur.telephone
    ) {
      authFetch('/api/notifications/sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: utilisateur.telephone,
          message: `SGDA: ${notification.message}`
        })
      })
      .catch(error => console.error('[Notification] Erreur sms:', error))
    }
  },

  envoyerNotificationMultiCanal: async (userId, notification, canaux) => {
    // `in_app` est toujours disponible ; `canal` décrit les canaux externes
    // réellement demandés (évite d'envoyer un SMS quand seul l'email l'est).
    const wantsEmail = canaux.includes('email') || canaux.includes('email_sms')
    const wantsSms = canaux.includes('sms') || canaux.includes('email_sms')
    const canalFinal: Notification['canal'] =
      wantsEmail && wantsSms ? 'email_sms'
        : wantsEmail ? 'email'
          : wantsSms ? 'sms'
            : 'in_app'
    get().addNotification({
      user_id: userId,
      ...notification,
      canal: canalFinal
    })
  },

  markAsRead: (id) => {
    set((state) => {
      const updated = state.notifications.map((n) =>
        n.id === id ? { ...n, read_at: new Date().toISOString() } : n
      )
      return {
        notifications: updated,
        unreadCount: updated.filter((n) => !n.read_at).length
      }
    })
    import('@/lib/datastore').then(({ markNotificationRead }) => {
      markNotificationRead(id).catch(() => {})
    }).catch(() => {})
  },

  markAsUnread: (id) => {
    set((state) => {
      const updated = state.notifications.map((n) =>
        n.id === id ? { ...n, read_at: undefined } : n
      )
      return {
        notifications: updated,
        unreadCount: updated.filter((n) => !n.read_at).length,
      }
    })
    import('@/lib/datastore').then(({ markNotificationUnread }) => {
      markNotificationUnread(id).catch(() => {})
    }).catch(() => {})
  },

  markAllAsRead: () => {
    const unreadIds = get().notifications.filter((n) => !n.read_at).map((n) => n.id)
    set((state) => ({
      notifications: state.notifications.map((n) => ({
        ...n,
        read_at: n.read_at || new Date().toISOString(),
      })),
      unreadCount: 0,
    }))
    import('@/lib/datastore').then(({ markNotificationRead }) => {
      unreadIds.forEach((id) => markNotificationRead(id).catch(() => {}))
    }).catch(() => {})
  },

  deleteNotifications: (ids) => {
    const uniques = [...new Set((ids || []).filter((id) => typeof id === 'string' && id.length > 0))]
    if (uniques.length === 0) return
    const setIds = new Set(uniques)
    set((state) => {
      const restantes = state.notifications.filter((n) => !setIds.has(n.id))
      return {
        notifications: restantes,
        unreadCount: restantes.filter((n) => !n.read_at).length,
      }
    })
    authFetch('/api/notifications/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: uniques }),
    }).catch(() => {})
  },

  accuserReceptionNotification: (id, commentaire) => {
    const state = get()
    const notif = state.notifications.find(n => n.id === id)
    if (!notif || notif.accuse_reception) return
    const accuse: AccuseReception = {
      par: state.user?.id || 'system',
      le: new Date().toISOString(),
      commentaire,
    }
    set((s) => {
      const updated = s.notifications.map((n) =>
        n.id === id ? { ...n, accuse_reception: accuse, read_at: n.read_at || accuse.le } : n
      )
      return {
        notifications: updated,
        unreadCount: updated.filter((n) => !n.read_at).length,
      }
    })
    import('@/lib/datastore').then(({ accuseNotification }) => {
      accuseNotification(id, accuse).catch(() => {})
    }).catch(() => {})
  },

  verifierEscaladesNotifications: () => {
    const state = get()
    const maintenant = Date.now()
    const delaiParNiveau: Record<string, number> = { critique: 24, eleve: 72 }
    for (const notif of state.notifications) {
      if (!notif.exige_accuse || notif.accuse_reception) continue
      if ((notif.data as { escaladee?: boolean } | undefined)?.escaladee) continue
      const niveau = String((notif.data as { niveau?: string } | undefined)?.niveau || 'eleve')
      const delaiH = delaiParNiveau[niveau] ?? 72
      const ageH = (maintenant - new Date(notif.sent_at).getTime()) / 3600000
      if (!(ageH >= delaiH)) continue
      const chefSna = state.utilisateurs.find(u => u.poste === 'chef_sna')
      if (!chefSna) continue
      set((s) => ({
        notifications: s.notifications.map((n) =>
          n.id === notif.id ? { ...n, data: { ...(n.data || {}), escaladee: true } } : n
        ),
      }))
      state.addNotification({
        user_id: chefSna.id,
        type: 'danger',
        title: 'Alerte critique sans accusé — escalade',
        message: `« ${notif.title || notif.message.slice(0, 80)} » non pris en compte sous ${delaiH} h. Intervention requise.`,
        link: notif.link,
        canal: 'in_app',
      })
    }
  },
})

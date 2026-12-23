// lib/__tests__/notificationsMulticanal.test.ts
// Vérifie l'isolation de la cloche locale, les préférences email/SMS et le
// routage multicanal (sans appel réseau réel).

import { createStore, type StoreApi } from 'zustand/vanilla'
import type { StateCreator } from 'zustand'
import { createNotificationsSlice, type NotificationSlice } from '../store/notificationsSlice'

jest.mock('../datastore', () => ({
  sendNotification: jest.fn(async () => ({ data: null, error: null })),
  markNotificationRead: jest.fn(async () => ({ data: null, error: null })),
  markNotificationUnread: jest.fn(async () => ({ data: null, error: null })),
  accuseNotification: jest.fn(async () => ({ data: null, error: null })),
}))

jest.mock('@/lib/api/authFetch', () => ({
  authFetch: jest.fn(async () => ({ ok: true, json: async () => ({}) })),
}))

import * as datastore from '../datastore'
import { authFetch } from '@/lib/api/authFetch'

const sendNotification = datastore.sendNotification as jest.Mock
const authFetchMock = authFetch as jest.Mock

function isolated<T>(creator: unknown) {
  return createStore<T>()(creator as StateCreator<T, [], [], T>)
}

const UTILISATEURS = [
  {
    id: 'admin-1', role: 'admin', email: 'admin@anacim.sn', prenom: 'Admin', nom: 'ANACIM',
    notifications_email: true, notifications_sms: false,
  },
  {
    id: 'insp-1', role: 'inspector', email: 'insp@anacim.sn', prenom: 'Insp', nom: 'Un',
    telephone: '+221770000000', notifications_email: true, notifications_sms: false,
  },
  {
    id: 'insp-2', role: 'inspector', email: 'insp2@anacim.sn', prenom: 'Insp', nom: 'Deux',
    telephone: '+221770000001', notifications_email: false, notifications_sms: true,
  },
]

function preparer(slice: StoreApi<NotificationSlice>) {
  slice.setState({
    user: { id: 'admin-1', role: 'admin' },
    utilisateurs: UTILISATEURS,
    getUtilisateur: (id: string) => UTILISATEURS.find(u => u.id === id),
  } as never)
}

beforeEach(() => {
  sendNotification.mockClear()
  authFetchMock.mockClear()
})

describe('addNotification — isolation de la cloche locale', () => {
  test('une notification pour un autre utilisateur est persistée mais pas ajoutée localement', async () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)

    s.getState().addNotification({
      user_id: 'insp-1', type: 'warning', title: 'Relance',
      message: 'Merci de traiter le PAC', canal: 'in_app',
    })
    await new Promise(r => setTimeout(r, 0))

    expect(s.getState().notifications).toHaveLength(0)
    expect(s.getState().unreadCount).toBe(0)
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(sendNotification.mock.calls[0][0]).toMatchObject({ user_id: 'insp-1', title: 'Relance' })
  })

  test('markAsUnread remet la notification dans les non-lues', () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)
    s.setState({
      notifications: [{
        id: 'n1', user_id: 'admin-1', type: 'warning', title: 'T', message: 'M',
        canal: 'in_app', sent_at: new Date().toISOString(), read_at: new Date().toISOString(),
      }],
      unreadCount: 0,
    } as never)

    s.getState().markAsUnread('n1')
    expect(s.getState().notifications[0].read_at).toBeUndefined()
    expect(s.getState().unreadCount).toBe(1)
  })

  test('deleteNotifications retire localement et appelle l’API de suppression', () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)
    s.setState({
      notifications: [
        { id: 'n1', user_id: 'admin-1', type: 'warning', title: 'T', message: 'M', canal: 'in_app', sent_at: new Date().toISOString() },
        { id: 'n2', user_id: 'admin-1', type: 'info', title: 'T2', message: 'M2', canal: 'in_app', sent_at: new Date().toISOString(), read_at: new Date().toISOString() },
      ],
      unreadCount: 1,
    } as never)

    s.getState().deleteNotifications(['n1', 'n1', 'n2'])
    expect(s.getState().notifications).toHaveLength(0)
    expect(s.getState().unreadCount).toBe(0)
    expect(authFetchMock).toHaveBeenCalledWith('/api/notifications/delete', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ ids: ['n1', 'n2'] }),
    }))
  })

  test('user_id vide = utilisateur courant, normalisé et affiché', () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)

    s.getState().addNotification({
      user_id: '', type: 'info', message: 'Action locale', canal: 'in_app',
    })

    expect(s.getState().notifications).toHaveLength(1)
    expect(s.getState().notifications[0].user_id).toBe('admin-1')
    expect(s.getState().unreadCount).toBe(1)
  })
})

describe('addNotification — préférences de canaux', () => {
  test('SMS désactivé : aucun appel SMS même avec canal email_sms ; email envoyé', () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)

    s.getState().addNotification({
      user_id: 'insp-1', type: 'danger', title: 'Urgent', message: 'À traiter', canal: 'email_sms',
    })

    const urls = authFetchMock.mock.calls.map((c) => String(c[0]))
    expect(urls).toContain('/api/notifications/email')
    expect(urls).not.toContain('/api/notifications/sms')
  })

  test('SMS activé + email désactivé : seul le SMS part', () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)

    s.getState().addNotification({
      user_id: 'insp-2', type: 'danger', title: 'Urgent', message: 'À traiter', canal: 'email_sms',
    })

    const urls = authFetchMock.mock.calls.map((c) => String(c[0]))
    expect(urls).toContain('/api/notifications/sms')
    expect(urls).not.toContain('/api/notifications/email')
  })
})

describe('envoyerNotificationMultiCanal', () => {
  test('mappe correctement les canaux demandés (sans transformer sms en email_sms)', async () => {
    const s = isolated<NotificationSlice>(createNotificationsSlice)
    preparer(s)
    const base = { type: 'info' as const, title: 'T', message: 'M', canal: 'in_app' as const }

    await s.getState().envoyerNotificationMultiCanal('admin-1', base, ['sms'])
    await s.getState().envoyerNotificationMultiCanal('admin-1', base, ['email'])
    await s.getState().envoyerNotificationMultiCanal('admin-1', base, ['email', 'sms'])
    await s.getState().envoyerNotificationMultiCanal('admin-1', base, ['in_app'])

    expect(s.getState().notifications.map(n => n.canal)).toEqual(['in_app', 'email_sms', 'email', 'sms'])
  })
})

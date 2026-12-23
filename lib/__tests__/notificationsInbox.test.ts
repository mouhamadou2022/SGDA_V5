// lib/__tests__/notificationsInbox.test.ts
import {
  compterNonLuesParNiveau,
  filtrerNotifications,
  grouperNotifications,
  trierGroupesNotifications,
} from '../notificationsInbox'
import { notificationsAEscalader, delaiEscaladeHeures, messageEscaladeNotification } from '../services/escaladesNotifications'
import type { Notification } from '../store/notificationsSlice'

const base = (over: Partial<Notification> = {}): Notification => ({
  id: over.id || Math.random().toString(36).slice(2),
  user_id: 'u1',
  type: 'info',
  title: 'Titre',
  message: 'Message',
  canal: 'in_app',
  sent_at: new Date().toISOString(),
  ...over,
})

describe('boîte de réception in-app', () => {
  test('regroupe les doublons et compte les occurrences / non-lues', () => {
    const groupes = grouperNotifications([
      base({ id: 'a1', type: 'warning', title: 'Planning dépassé', message: 'GOBD en retard', data: { module: 'planning' }, read_at: '2026-01-01' }),
      base({ id: 'a2', type: 'warning', title: 'Planning dépassé', message: 'GOBD en retard', data: { module: 'planning' } }),
      base({ id: 'a3', type: 'warning', title: 'Planning dépassé', message: 'GOBD en retard', data: { module: 'planning' } }),
      base({ id: 'b1', type: 'danger', title: 'Écart critique', message: 'AIBD', data: { module: 'plans-actions' } }),
    ])
    expect(groupes).toHaveLength(2)
    const plan = groupes.find(g => g.derniere.title === 'Planning dépassé')!
    expect(plan.occurrences).toBe(3)
    expect(plan.nonLues).toBe(2)
  })

  test('trie non-lues dabord, puis danger > warning > info > success, puis date', () => {
    const maintenant = Date.parse('2026-12-23T12:00:00Z')
    const groupes = grouperNotifications([
      base({ id: 's', type: 'success', title: 'Succès', sent_at: '2026-12-23T11:00:00Z' }),
      base({ id: 'i', type: 'info', title: 'Info lue', sent_at: '2026-12-23T11:30:00Z', read_at: '2026-12-23T11:40:00Z' }),
      base({ id: 'w', type: 'warning', title: 'Warning', sent_at: '2026-12-23T10:00:00Z' }),
      base({ id: 'd1', type: 'danger', title: 'Danger ancien', sent_at: '2026-12-22T10:00:00Z' }),
      base({ id: 'd2', type: 'danger', title: 'Danger récent', sent_at: '2026-12-23T10:30:00Z' }),
    ])
    const tries = trierGroupesNotifications(groupes)
    expect(tries.map(g => g.derniere.title)).toEqual([
      'Danger récent', 'Danger ancien', 'Warning', 'Succès', 'Info lue',
    ])
    expect(maintenant).toBeGreaterThan(0)
  })

  test('filtre par recherche (accents/casse), niveau et module', () => {
    const list = [
      base({ id: '1', type: 'warning', title: 'Écart en retard', message: 'Aérodrome GOBD', data: { module: 'plans-actions' } }),
      base({ id: '2', type: 'danger', title: 'Incident critique', message: 'GOOY', data: { module: 'evenements' } }),
    ]
    expect(filtrerNotifications(list, { recherche: 'ecart gobd' }).map(n => n.id)).toEqual(['1'])
    expect(filtrerNotifications(list, { niveau: 'danger' }).map(n => n.id)).toEqual(['2'])
    expect(filtrerNotifications(list, { module: 'plans-actions' }).map(n => n.id)).toEqual(['1'])
  })

  test('compte les non-lues par niveau', () => {
    const compteurs = compterNonLuesParNiveau([
      base({ type: 'danger' }),
      base({ type: 'danger' }),
      base({ type: 'warning' }),
      base({ type: 'info' }),
      base({ type: 'success', read_at: '2026-01-01' }),
    ])
    expect(compteurs).toEqual({ danger: 2, warning: 1, info: 1, success: 0, total: 4 })
  })
})

describe('escalade serveur des accusés (R4)', () => {
  const maintenant = Date.parse('2026-12-23T12:00:00Z')
  test('délais : critique 24 h, élevé/défaut 72 h', () => {
    expect(delaiEscaladeHeures('critique')).toBe(24)
    expect(delaiEscaladeHeures('eleve')).toBe(72)
    expect(delaiEscaladeHeures(undefined)).toBe(72)
  })
  test('sélectionne uniquement les non acquittées hors délai et non déjà escaladées', () => {
    const list = [
      { id: 'n1', title: 'Critique 30h', message: 'm', sent_at: '2026-12-22T06:00:00Z', exige_accuse: true, data: { niveau: 'critique' } },
      { id: 'n2', title: 'Critique 10h', message: 'm', sent_at: '2026-12-23T02:00:00Z', exige_accuse: true, data: { niveau: 'critique' } },
      { id: 'n3', title: 'Déjà escaladée', message: 'm', sent_at: '2026-12-20T00:00:00Z', exige_accuse: true, data: { niveau: 'critique', escaladee: true } },
      { id: 'n4', title: 'Acquittée', message: 'm', sent_at: '2026-12-20T00:00:00Z', exige_accuse: true, accuse_reception: { par: 'u' }, data: { niveau: 'critique' } },
      { id: 'n5', title: 'Sans accusé requis', message: 'm', sent_at: '2026-12-20T00:00:00Z', exige_accuse: false },
    ]
    const res = notificationsAEscalader(list as never, maintenant)
    expect(res.map(n => n.id)).toEqual(['n1'])
    expect(messageEscaladeNotification(list[0])).toContain('24 h')
  })
})

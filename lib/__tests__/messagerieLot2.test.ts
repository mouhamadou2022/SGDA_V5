// lib/__tests__/messagerieLot2.test.ts
// Lecture par destinataire, suppression par utilisateur, indicateurs,
// modèles de demande d'avis et pont Outlook.

import {
  estMessageLuPar,
  estMessageNonLuPour,
  estMessageSupprimePour,
  marqueurSuppressionUtilisateur,
} from '../messagerieLecture'
import { calculerIndicateursMessagerie } from '../messagerieIndicateurs'
import {
  construireCorpsEmailDepuisFil,
  construireMailtoOutlook,
  emailUtilisateur,
} from '../messagerieOutlook'
import { construireConversationIdContexte, modelesDemandeAvis } from '../messagerieDemandeAvis'

describe('messagerie — lecture par destinataire', () => {
  test('read_by est prioritaire et read_at sert de repli legacy', () => {
    expect(estMessageLuPar({ read_at: '2026-01-01', read_by: ['u2'] }, 'u1')).toBe(false)
    expect(estMessageLuPar({ read_at: '2026-01-01', read_by: ['u2'] }, 'u2')).toBe(true)
    expect(estMessageLuPar({ read_at: '2026-01-01' }, 'u1')).toBe(true)
    expect(estMessageNonLuPour({ read_at: null }, 'u1')).toBe(true)
    expect(estMessageLuPar({ read_by: [] }, 'u1')).toBe(false)
  })

  test('suppression par utilisateur stockée dans archived_by sans toucher les autres', () => {
    const msg = { read_at: null, archived_by: [marqueurSuppressionUtilisateur('u1')] }
    expect(estMessageSupprimePour(msg, 'u1')).toBe(true)
    expect(estMessageSupprimePour(msg, 'u2')).toBe(false)
    expect(estMessageSupprimePour({ archived_by: ['u1'] }, 'u1')).toBe(false)
  })
})

describe('messagerie — indicateurs des demandes d’avis', () => {
  const base = {
    from_nom: 'Awa',
    subject: 'Avis — Dossier DOS-1 : Test',
  }
  test('calcule totales, répondues, en attente, souffrance, taux et délai moyen', () => {
    const conv1 = construireConversationIdContexte('dossier', 'd1')
    const conv2 = construireConversationIdContexte('ecart', 'e1')
    const conv3 = construireConversationIdContexte('document', 'doc1')
    const t0 = Date.UTC(2026, 0, 1, 8, 0)
    const messages = [
      { ...base, id: 'm1', conversation_id: conv1, from_id: 'u1', to_id: 'u2', created_at: new Date(t0).toISOString() },
      { ...base, id: 'm2', conversation_id: conv1, from_id: 'u2', to_id: 'u1', created_at: new Date(t0 + 4 * 3600000).toISOString() },
      { ...base, id: 'm3', conversation_id: conv2, from_id: 'u1', to_id: 'u2', created_at: new Date(t0).toISOString() },
      { ...base, id: 'm4', conversation_id: conv3, from_id: 'u1', to_id: 'u3', created_at: new Date(t0).toISOString() },
    ]
    const ind = calculerIndicateursMessagerie(messages, 'u1', t0 + 5 * 86400000)
    expect(ind.demandesAvis).toBe(3)
    expect(ind.repondues).toBe(1)
    expect(ind.enAttente).toBe(2)
    expect(ind.enSouffrance).toBe(2)
    expect(ind.tauxReponse).toBe(33)
    expect(ind.delaiMoyenHeures).toBe(4)
  })

  test('ignore les messages supprimés et les fils sans contexte', () => {
    const messages = [
      { id: 'x', conversation_id: 'conv-1', from_id: 'u1', to_id: 'u2', created_at: new Date().toISOString() },
      { id: 'y', conversation_id: construireConversationIdContexte('dossier', 'd'), from_id: 'u1', to_id: 'u2', created_at: new Date().toISOString(), archived_by: [marqueurSuppressionUtilisateur('u1')] },
    ]
    const ind = calculerIndicateursMessagerie(messages, 'u1')
    expect(ind.demandesAvis).toBe(0)
    expect(ind.tauxReponse).toBeNull()
    expect(ind.delaiMoyenHeures).toBeNull()
  })
})

describe('messagerie — Outlook et modèles', () => {
  test('construit un mailto encodé et récupère l’email préféré', () => {
    expect(emailUtilisateur({ email: 'a@anacim.sn', notification_email: 'pref@anacim.sn' })).toBe('pref@anacim.sn')
    expect(emailUtilisateur({ email: 'a@anacim.sn' })).toBe('a@anacim.sn')
    const url = construireMailtoOutlook({ to: 'a@anacim.sn', subject: 'Avis — Dossier', body: 'Bonjour\nMerci' })
    expect(url.startsWith('mailto:a%40anacim.sn?')).toBe(true)
    expect(url).toContain('subject=Avis%20%E2%80%94%20Dossier')
    expect(url).toContain('body=Bonjour%0AMerci')
  })

  test('construit le corps Outlook avec contexte', () => {
    const body = construireCorpsEmailDepuisFil({
      sujet: 'Avis — Dossier DOS-1',
      contexte: { label: 'Dossier', reference: 'DOS-1', titre: 'Test' },
      dernierMessage: { auteur: 'Awa', date: '01/01/2026', corps: 'Merci de vérifier' },
    })
    expect(body).toContain('Contexte Dossier : DOS-1 — Test')
    expect(body).toContain('Merci de vérifier')
    expect(body).toContain('Réponse préparée depuis la messagerie SGDA ANACIM.')
  })

  test('fournit des modèles de demande d’avis par contexte', () => {
    expect(modelesDemandeAvis('dossier').length).toBeGreaterThan(0)
    expect(modelesDemandeAvis('ecart').map(m => m.label)).toContain('Les preuves couvrent-elles l’écart ?')
    expect(modelesDemandeAvis('document').length).toBeGreaterThan(0)
  })
})

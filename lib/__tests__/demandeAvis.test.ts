// lib/__tests__/demandeAvis.test.ts
// Helpers de la demande d'avis contextualisée (fil, objet, corps).

import {
  construireConversationIdContexte,
  construireCorpsDemandeAvis,
  construireObjetDemandeAvis,
  parserContexteConversation,
  prefixePriorite,
  type ContexteDemandeAvis,
} from '../messagerieDemandeAvis'

const contexte: ContexteDemandeAvis = {
  type: 'dossier',
  id: 'd-123',
  reference: 'DOS-2026-001',
  titre: 'Demande d’avis technique — GOBD',
  aerodromeId: 'aero-1',
  extrait: 'Vérifier la conformité de la piste.',
}

describe('demande d’avis contextualisée', () => {
  test('construit et parse le fil contextuel', () => {
    const id = construireConversationIdContexte('dossier', 'd-123')
    expect(id).toBe('ctx-dossier-d-123')
    expect(parserContexteConversation(id)).toEqual({ type: 'dossier', id: 'd-123' })
    expect(parserContexteConversation('conv-abc')).toBeNull()
    expect(parserContexteConversation(undefined)).toBeNull()
  })

  test('objet prérempli avec référence, titre et priorité', () => {
    expect(construireObjetDemandeAvis(contexte)).toBe('Avis — Dossier DOS-2026-001 : Demande d’avis technique — GOBD')
    expect(construireObjetDemandeAvis(contexte, 'urgente')).toBe('[URGENT] Avis — Dossier DOS-2026-001 : Demande d’avis technique — GOBD')
    expect(prefixePriorite('haute')).toBe('[Priorité haute] ')
    expect(prefixePriorite('normale')).toBe('')
  })

  test('corps du message contient le contexte, le point précis et l’extrait', () => {
    const corps = construireCorpsDemandeAvis(contexte, 'La justification couvre-t-elle la hauteur de bande ?')
    expect(corps).toContain('« Demande d’avis technique — GOBD » (DOS-2026-001)')
    expect(corps).toContain('La justification couvre-t-elle la hauteur de bande ?')
    expect(corps).toContain('Contexte : Vérifier la conformité de la piste.')
    expect(corps).toContain('Merci d’avance')
  })

  test('gère les autres types de contexte', () => {
    expect(construireObjetDemandeAvis({ type: 'ecart', reference: 'EC-014', titre: 'Balisage' })).toBe('Avis — Écart EC-014 : Balisage')
    expect(construireConversationIdContexte('ecart', 'e-1')).toBe('ctx-ecart-e-1')
  })
})

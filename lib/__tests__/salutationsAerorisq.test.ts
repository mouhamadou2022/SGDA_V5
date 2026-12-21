// lib/__tests__/salutationsAerorisq.test.ts
// Les messages simples (bonjour, comment ça va…) passent par un chemin IA
// léger : réponse produite par le modèle, jamais un message prédéfini.

import { aiClient } from '../ia/aiClient'
import { copiloteAgent } from '../ia/agents/copiloteAgent'
import { estSalutationSimple } from '../ia/capacites/salutations'
import { PROMPT_CONVERSATION_LEGERE } from '../ia/capacites/iaLegere'

jest.mock('../ia/aiClient', () => ({
  aiClient: { call: jest.fn() },
  erreurIaEnClair: (m?: string) => m || 'Réponse indisponible.',
}))
const appelIA = aiClient.call as jest.Mock

beforeEach(() => {
  appelIA.mockReset()
  ;(copiloteAgent as any).cacheReponses?.clear?.()
})

describe('estSalutationSimple', () => {
  test('détecte les messages de conversation simples', () => {
    for (const t of ['bonjour', 'Bonsoir !', 'comment ça va ?', 'comment tu vas', 'merci beaucoup', 'au revoir']) {
      expect(estSalutationSimple(t)).toBe(true)
    }
  })

  test('ne détecte pas une vraie demande métier', () => {
    for (const t of [
      'bonjour, donne-moi le profil de GOBD',
      'comment ça va ? Analyse le PAC de GOTT',
      'merci de rédiger le rapport',
      '',
    ]) {
      expect(estSalutationSimple(t)).toBe(false)
    }
  })
})

describe('copiloteAgent — messages simples par IA légère', () => {
  test('« bonsoir » est confié au modèle (chat_interne, sans RAG ni outils)', async () => {
    appelIA.mockResolvedValue({
      content: 'Bonsoir ! Ravi de vous retrouver. Sur quoi puis-je vous aider ?',
      ok: true,
      usage: { completion_tokens: 14 },
    })
    const reponse = await copiloteAgent.repondre({ question: 'bonsoir', historique: [] })
    expect(reponse).toBe('Bonsoir ! Ravi de vous retrouver. Sur quoi puis-je vous aider ?')
    expect(appelIA).toHaveBeenCalledTimes(1)
    const options = appelIA.mock.calls[0][0]
    expect(options.tache).toBe('chat_interne')
    expect(options.maxTokens).toBeLessThanOrEqual(200)
    expect(options.systemPrompt).toBe(PROMPT_CONVERSATION_LEGERE)
    expect(options.userMessage).toBe('bonsoir')
    expect(options.stream).toBeUndefined()
  })

  test('« comment tu vas » est aussi formulé librement par le modèle', async () => {
    appelIA.mockResolvedValue({ content: 'Je vais bien, merci ! Prêt à aider.', ok: true })
    const reponse = await copiloteAgent.repondre({ question: 'comment tu vas ?', historique: [] })
    expect(reponse).toBe('Je vais bien, merci ! Prêt à aider.')
    expect(appelIA).toHaveBeenCalledTimes(1)
  })

  test('si le provider échoue, l’erreur réelle remonte (pas de message prédéfini)', async () => {
    appelIA.mockResolvedValue({ content: '', ok: false, error: 'Délai dépassé' })
    await expect(
      copiloteAgent.repondre({ question: 'bonjour', historique: [] }),
    ).rejects.toThrow(/Délai dépassé/)
  })

  test('sans pièce jointe, une demande normale utilise chat_interne (cloud autorisé)', async () => {
    appelIA.mockResolvedValue({ content: 'Réponse normale.', ok: true })
    const reponse = await copiloteAgent.repondre({
      question: 'Quel est le rôle de l’inspecteur ?',
      historique: [],
    })
    expect(reponse).toBe('Réponse normale.')
    expect(appelIA.mock.calls[0][0].tache).toBe('chat_interne')
  })
})

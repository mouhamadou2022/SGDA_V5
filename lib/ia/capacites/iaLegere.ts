// lib/ia/capacites/iaLegere.ts
// Chemin IA léger pour les messages conversationnels simples (bonjour,
// comment ça va, merci…) : pas de RAG, pas d'outils, historique court,
// budget de sortie réduit. La réponse est produite par le modèle — jamais
// remplacée par un message prédéfini — et la conversation reste journalisée
// par l'AI Gateway pour l'apprentissage continu.

import { aiClient } from '@/lib/ia/aiClient'
import type { ProgressionIA } from '@/lib/ia/gateway/types'
import { extraireDemande } from './salutations'

export const PROMPT_CONVERSATION_LEGERE = `Tu es AERORISQ, le copilote IA de l'ANACIM (aviation civile du Sénégal).
L'inspecteur (ou l'utilisateur autorisé) t'adresse un message de conversation simple : salutation, politesse, small talk ou prise de contact.
Réponds naturellement, brièvement (1 à 2 phrases maximum), avec un ton professionnel, chaleureux et sobre.
Ne cite aucune référence réglementaire, n'invente aucune donnée et ne prétends pas avoir consulté un document.
Tu peux terminer en proposant spontanément ton aide sur les missions d'inspection, de surveillance, d'écarts/PAC ou de rédaction.`

export interface ReponseLegere {
  content: string
  ok: boolean
  error?: string
}

export async function repondreConversationLegere(params: {
  texte: string
  signal?: AbortSignal
  onToken?: (texte: string) => void
  onProgression?: (progression: ProgressionIA) => void
}): Promise<ReponseLegere> {
  const message = extraireDemande(params.texte).trim()
  if (!message) return { content: '', ok: false, error: 'Message vide.' }

  const result = await aiClient.call({
    tache: 'chat_interne',
    agentId: 'copilote',
    systemPrompt: PROMPT_CONVERSATION_LEGERE,
    userMessage: message,
    temperature: 0.45,
    maxTokens: 160,
    responseFormat: 'text',
    timeoutMs: 25000,
    signal: params.signal,
    ...(params.onToken
      ? { stream: true, onToken: params.onToken, onProgression: params.onProgression }
      : {}),
  })

  if (result.annule || params.signal?.aborted) {
    return { content: '', ok: false, error: 'Requête annulée' }
  }
  const contenu = (result.content || '').trim()
  if (!result.ok || !contenu) {
    return { content: '', ok: false, error: result.error || 'Réponse IA indisponible.' }
  }
  return { content: contenu, ok: true }
}

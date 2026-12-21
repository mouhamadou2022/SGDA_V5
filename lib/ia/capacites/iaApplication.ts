// lib/ia/capacites/iaApplication.ts
// Réponse rapide sur les données réelles de l'application (aérodromes,
// profils de risque, écarts, surveillances…) : contexte factuel injecté,
// aucune pièce jointe requise, pas de boucle d'outils locale lente.

import { aiClient } from '@/lib/ia/aiClient'
import type { ProgressionIA } from '@/lib/ia/gateway/types'
import { construireContexteApplicationDepuisStore } from './contexteApplicationStore'
import { extraireDemande } from './salutations'

export const PROMPT_APPLICATION = `Tu es AERORISQ, le copilote IA de l'ANACIM (aviation civile du Sénégal).
La question porte sur les données réelles de l'application SGDA fournies dans le bloc DONNÉES RÉELLES DE L'APPLICATION SGDA.
Règles impératives :
- Réponds uniquement à partir de ces données ; n'invente aucun chiffre, score, code OACI, référence ou statut.
- Cite les codes OACI, scores, niveaux et références exacts présents dans les données.
- Si une information demandée n'est pas dans les données, dis-le clairement et indique ce qui manque.
- Ne demande jamais de pièce jointe pour une question sur les données de l'application.
- Réponds en français, de façon structurée et concise (tableau ou liste si utile), sans LaTeX.`

export interface ReponseApplication {
  ok: boolean
  content: string
  error?: string
  sources: string[]
  intention?: string
}

export async function repondreQuestionApplication(params: {
  question: string
  historique?: Array<{ role: 'user' | 'assistant'; content: string }>
  signal?: AbortSignal
  onToken?: (texte: string) => void
  onProgression?: (progression: ProgressionIA) => void
}): Promise<ReponseApplication> {
  const question = extraireDemande(params.question).trim()
  const contexte = construireContexteApplicationDepuisStore(question)
  if (!contexte.utilise || !contexte.texte) {
    return { ok: false, content: '', error: 'Aucune donnée de l’application ne correspond à la question.', sources: [] }
  }

  const result = await aiClient.call({
    tache: 'chat_interne',
    agentId: 'copilote',
    systemPrompt: PROMPT_APPLICATION,
    userMessage: `=== DONNÉES RÉELLES DE L'APPLICATION SGDA ===\n${contexte.texte}\n=== FIN DONNÉES APPLICATION ===\n\n=== QUESTION ===\n${question}`,
    history: (params.historique || []).slice(-4).map(m => ({ role: m.role, content: m.content })),
    temperature: 0.2,
    maxTokens: 1200,
    responseFormat: 'text',
    timeoutMs: 45000,
    signal: params.signal,
    ...(params.onToken
      ? { stream: true, onToken: params.onToken, onProgression: params.onProgression }
      : {}),
  })

  if (result.annule || params.signal?.aborted) {
    return { ok: false, content: '', error: 'Requête annulée', sources: contexte.sources, intention: contexte.intention }
  }
  const content = (result.content || '').trim()
  if (!result.ok || !content) {
    return {
      ok: false,
      content: '',
      error: result.error || 'Réponse IA indisponible.',
      sources: contexte.sources,
      intention: contexte.intention,
    }
  }
  return { ok: true, content, sources: contexte.sources, intention: contexte.intention }
}

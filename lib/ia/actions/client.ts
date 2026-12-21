// lib/ia/actions/client.ts
// Appel client de la décision d'action serveur (/api/ia/actions).

'use client'

import { authFetch } from '@/lib/api/authFetch'
import type { ReponseDecisionActionAPI } from './types'

export async function demanderDecisionAction(params: {
  question: string
  historique?: Array<{ role: 'user' | 'assistant'; content: string }>
  aerodromeNom?: string
  contexte?: string
  signal?: AbortSignal
}): Promise<ReponseDecisionActionAPI> {
  try {
    const res = await authFetch('/api/ia/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: params.question,
        historique: (params.historique || []).slice(-6).map(m => ({ role: m.role, content: m.content })),
        ...(params.aerodromeNom ? { aerodromeNom: params.aerodromeNom } : {}),
        ...(params.contexte ? { contexte: params.contexte } : {}),
      }),
      signal: params.signal,
    })
    const data = await res.json().catch(() => null) as ReponseDecisionActionAPI | null
    if (!data) {
      return {
        ok: false,
        code: 'REPONSE_ILLISIBLE',
        error: `Décision indisponible (HTTP ${res.status}).`,
      }
    }
    if (!res.ok) return { ...data, ok: false }
    return data
  } catch (erreur) {
    if ((erreur as Error)?.name === 'AbortError') {
      return { ok: false, code: 'ANNULE', error: 'Requête annulée.' }
    }
    return {
      ok: false,
      code: 'RESEAU',
      error: (erreur as Error)?.message || 'Réseau indisponible.',
    }
  }
}

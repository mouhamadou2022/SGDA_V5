// lib/ia/orchestrateur/client.ts
// Client navigateur du point d'entrée canonique `/api/ia/orchestrator/run`.
// Gère le mode flux NDJSON (plan / token / done / error) avec annulation.

'use client'

import { authFetch } from '@/lib/api/authFetch'
import type { PlanOrchestrationIA, ResultatOrchestrationIA } from './typesTaches'

export interface DemandeOrchestrateurClient {
  requete: string
  intention?: string
  aerodromeId?: string
  aerodromeNom?: string
  profil?: unknown
  domaines?: string[]
  historique?: Array<{ role: 'user' | 'assistant'; content: string }>
  contexte?: Record<string, unknown>
  utiliserRag?: boolean
  maxTokens?: number
}

export interface CallbacksOrchestrateurFlux {
  onPlan?: (plan: PlanOrchestrationIA) => void
  onProgress?: (libelle: string) => void
  onToken?: (texte: string) => void
  signal?: AbortSignal
}

type EvenementFlux =
  | { type: 'plan'; plan: PlanOrchestrationIA }
  | { type: 'progress'; label?: string; phase?: string }
  | { type: 'token'; delta?: string }
  | { type: 'done'; resultat: ResultatOrchestrationIA }
  | { type: 'error'; error?: string; code?: string }

function creerErreurAnnulation(): Error {
  const err = new Error('Requête annulée')
  err.name = 'AbortError'
  return err
}

export async function appelerOrchestrateurFlux(
  demande: DemandeOrchestrateurClient,
  callbacks: CallbacksOrchestrateurFlux = {},
): Promise<ResultatOrchestrationIA> {
  if (callbacks.signal?.aborted) throw creerErreurAnnulation()
  const res = await authFetch('/api/ia/orchestrator/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...demande, stream: true }),
    signal: callbacks.signal,
  })

  const typeContenu = (res.headers?.get('content-type') || '').toLowerCase()
  if (!res.ok) {
    const data = await res.json().catch(() => ({})) as { error?: string; code?: string }
    const err = new Error(data.error || `Orchestrateur indisponible (HTTP ${res.status}).`)
    ;(err as Error & { code?: string }).code = data.code
    throw err
  }

  // Repli JSON classique si le serveur (ou un proxy) renvoie un objet unique.
  if (!res.body || typeof res.body.getReader !== 'function' || typeContenu.includes('application/json')) {
    const resultat = await res.json() as ResultatOrchestrationIA | { error?: string }
    if ('error' in resultat && resultat.error) throw new Error(resultat.error)
    if (!('reponse' in resultat)) throw new Error('Réponse de l’orchestrateur invalide.')
    callbacks.onPlan?.(resultat.plan)
    callbacks.onToken?.(resultat.reponse || '')
    return resultat
  }

  const lecteur = res.body.getReader()
  const decodeur = new TextDecoder()
  let tampon = ''
  let resultatFinal: ResultatOrchestrationIA | null = null
  let erreurFinale: string | null = null

  const traiterLigne = (ligne: string) => {
    const texte = ligne.trim()
    if (!texte) return
    let ev: EvenementFlux
    try {
      ev = JSON.parse(texte) as EvenementFlux
    } catch {
      return
    }
    if (ev.type === 'plan') {
      callbacks.onPlan?.(ev.plan)
      const premiere = ev.plan?.etapes?.[0]?.libelle
      if (premiere) callbacks.onProgress?.(premiere)
    } else if (ev.type === 'progress') {
      callbacks.onProgress?.(ev.label || ev.phase || 'Traitement en cours…')
    } else if (ev.type === 'token' && ev.delta) {
      callbacks.onToken?.(ev.delta)
    } else if (ev.type === 'done') {
      resultatFinal = ev.resultat
    } else if (ev.type === 'error') {
      erreurFinale = ev.error || 'Orchestrateur indisponible.'
    }
  }

  try {
    while (true) {
      if (callbacks.signal?.aborted) throw creerErreurAnnulation()
      const { done, value } = await lecteur.read()
      if (done) break
      tampon += decodeur.decode(value, { stream: true })
      let index = tampon.indexOf('\n')
      while (index >= 0) {
        traiterLigne(tampon.slice(0, index))
        tampon = tampon.slice(index + 1)
        index = tampon.indexOf('\n')
      }
    }
    if (tampon.trim()) traiterLigne(tampon)
  } finally {
    try { lecteur.releaseLock() } catch { /* déjà libéré */ }
  }

  if (callbacks.signal?.aborted) throw creerErreurAnnulation()
  if (erreurFinale && !resultatFinal) throw new Error(erreurFinale)
  if (!resultatFinal) throw new Error('Flux orchestrateur interrompu avant la réponse complète.')
  return resultatFinal
}

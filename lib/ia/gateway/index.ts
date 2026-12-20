// lib/ia/gateway/index.ts
// AI Gateway souverain AERORISQ — point d'entrée unique des appels LLM.
//
// Responsabilités :
//  1. routage par tâche (`TacheIA`) avec politique de confidentialité ;
//  2. local-first par défaut (Ollama / AERORISQ local avant le cloud) ;
//  3. blocage du cloud pour les tâches confidentielles sans autorisation explicite ;
//  4. kill switches global / par tâche / par agent (retour au mode sans IA) ;
//  5. traçabilité : empreinte de requête (sans contenu), provider, modèle, mode,
//     durée, tokens, statut et erreur dans `ia_gateway_logs` + logs serveur.

import { createHash } from 'crypto'
import {
  callWithFallback,
  estErreurAnnulation,
  estProviderLocal,
  type DiagnosticFallback,
  type LLMFallbackOptions,
  type LLMRequest,
  type LLMResult,
} from '../providers'
import { journaliserAppelIA, type EntreeJournalIA } from './journal'
import { resoudrePolitiqueTache } from './politique'
import {
  GatewayIABloqueeError,
  type NiveauConfidentialite,
  type TacheIA,
} from './types'

export { GatewayIABloqueeError } from './types'
export type { NiveauConfidentialite, TacheIA } from './types'
export { CATALOGUE_TACHES_IA, TACHES_IA, estTacheIA, normaliserTache, resoudrePolitiqueTache, tacheDepuisRequete } from './politique'
export { journaliserAppelIA } from './journal'

export interface ContexteExecutionIA {
  userId?: string | null
  userRole?: string | null
  aerodromeId?: string | null
  agentId?: string
  metadata?: Record<string, unknown>
  /** Signal d'annulation propagé jusqu'au fetch provider. */
  signal?: AbortSignal
  /**
   * Streaming opt-in : chaque fragment est transmis dès réception (fallback
   * provider uniquement avant le premier fragment). La politique de
   * confidentialité/routage reste strictement la même qu'en mode classique.
   */
  onToken?: (texte: string) => void
  /** Temps de préparation côté route (auth, parsing, contexte) en ms. */
  preparationMs?: number
}

function extraireDiagnostic(err: unknown, result?: LLMResult): DiagnosticFallback | undefined {
  if (result?.diagnostic) return result.diagnostic
  if (err && typeof err === 'object' && 'diagnostic' in err) {
    return (err as { diagnostic?: DiagnosticFallback }).diagnostic
  }
  return undefined
}

function construireMetadataPhases(
  base: Record<string, unknown>,
  diagnostic: DiagnosticFallback | undefined,
  preparationMs: number | undefined,
  usage?: LLMResult['usage'],
  streaming = false,
): Record<string, unknown> {
  const tentatives = diagnostic?.tentatives ?? []
  const generationMs = tentatives.reduce((s, t) => s + (t.dureeMs ?? 0), 0)
  const tokensCompletion = usage?.completion_tokens
  const tokensParSeconde = tokensCompletion && generationMs > 0
    ? Number(((tokensCompletion * 1000) / generationMs).toFixed(2))
    : null
  // Latence du premier fragment de la tentative gagnante (TTFT).
  const tentativeAvecTTFT = [...tentatives].reverse().find(t => typeof t.premierTokenMs === 'number')
  const premierTokenMs = tentativeAvecTTFT?.premierTokenMs ?? null
  return {
    ...base,
    phases: {
      preparation_ms: preparationMs ?? null,
      routage_ms: diagnostic?.routageMs ?? null,
      generation_ms: generationMs > 0 ? generationMs : null,
      tentatives,
      tokens_par_seconde: tokensParSeconde,
      cache_hit: false,
      streaming,
      premier_token_ms: premierTokenMs,
      jetons_sortie: tokensCompletion ?? null,
    },
  }
}

export interface ResultatGatewayIA extends LLMResult {
  tache: TacheIA
  confidentialite: NiveauConfidentialite
  local: boolean
  dureeMs: number
}

/** Empreinte SHA-256 non réversible de la requête (jamais le prompt en clair). */
export function calculerEmpreinteRequete(requete: LLMRequest): string {
  try {
    const payload = JSON.stringify({
      messages: requete.messages,
      temperature: requete.temperature,
      max_tokens: requete.max_tokens,
      response_format: requete.response_format,
    })
    return createHash('sha256').update(payload).digest('hex')
  } catch {
    return 'indisponible'
  }
}

function extraireUsage(result?: LLMResult): Pick<EntreeJournalIA, 'tokensPrompt' | 'tokensCompletion' | 'tokensTotal'> {
  const usage = result?.usage
  return {
    tokensPrompt: usage?.prompt_tokens,
    tokensCompletion: usage?.completion_tokens,
    tokensTotal: usage?.total_tokens,
  }
}

export async function executerTacheIA(
  tache: TacheIA,
  requete: LLMRequest,
  contexte: ContexteExecutionIA = {},
): Promise<ResultatGatewayIA> {
  const politique = resoudrePolitiqueTache(tache, { agentId: contexte.agentId })
  const empreinteRequete = calculerEmpreinteRequete(requete)
  const baseJournal: Omit<EntreeJournalIA, 'statut'> = {
    tache,
    agentId: contexte.agentId ?? null,
    userId: contexte.userId ?? null,
    userRole: contexte.userRole ?? null,
    aerodromeId: contexte.aerodromeId ?? null,
    confidentialite: politique.confidentialite,
    empreinteRequete,
    metadata: {
      ...(contexte.metadata ?? {}),
      politique: {
        localFirst: politique.localFirst,
        cloudAutorise: politique.cloudAutorise,
        providersAutorises: politique.providersAutorises ?? null,
        motifCloud: politique.motifCloud,
      },
    },
  }

  if (politique.desactivee) {
    const message = politique.motifDesactivation
      || `Exécution IA refusée pour la tâche ${tache}.`
    await journaliserAppelIA({
      ...baseJournal,
      statut: 'echec',
      codeErreur: 'IA_DESACTIVEE',
      messageErreur: message,
    })
    throw new GatewayIABloqueeError('IA_DESACTIVEE', message)
  }

  const debut = Date.now()
  try {
    // N'ajouter `signal` que s'il est fourni : conserve la forme d'appel
    // historique (tests/consommateurs) tout en propageant l'annulation réelle.
    const optionsFallback: LLMFallbackOptions = {
      localFirst: politique.localFirst,
      autoriserCloud: politique.cloudAutorise,
      providersAutorises: politique.providersAutorises,
    }
    if (contexte.signal) optionsFallback.signal = contexte.signal
    const streaming = typeof contexte.onToken === 'function'
    if (streaming) optionsFallback.onToken = contexte.onToken
    const result = await callWithFallback(requete, optionsFallback)
    const dureeMs = Date.now() - debut
    const local = estProviderLocal(result.provider)
    const diagnostic = extraireDiagnostic(undefined, result)
    await journaliserAppelIA({
      ...baseJournal,
      fournisseur: result.provider,
      modele: result.model,
      mode: local ? 'local' : 'cloud',
      statut: 'succes',
      dureeMs,
      ...extraireUsage(result),
      metadata: construireMetadataPhases(
        baseJournal.metadata ?? {},
        diagnostic,
        contexte.preparationMs,
        result.usage,
        streaming,
      ),
    })
    return {
      ...result,
      tache,
      confidentialite: politique.confidentialite,
      local,
      dureeMs,
    }
  } catch (err) {
    const dureeMs = Date.now() - debut
    const message = err instanceof Error ? err.message : String(err)
    const annule = contexte.signal?.aborted === true || estErreurAnnulation(err)
    const blocageConfidentiel = !annule && !politique.cloudAutorise && politique.confidentialite === 'confidentiel'
    const codeErreur = annule
      ? 'ANNULE'
      : blocageConfidentiel
        ? 'IA_CONFIDENTIALITE'
        : err instanceof GatewayIABloqueeError
          ? err.code
          : 'ALL_PROVIDERS_FAILED'
    const messageFinal = blocageConfidentiel
      ? `${politique.motifCloud}. Détail : ${message}`
      : message
    const diagnostic = extraireDiagnostic(err)

    await journaliserAppelIA({
      ...baseJournal,
      statut: 'echec',
      dureeMs,
      codeErreur,
      messageErreur: messageFinal,
      metadata: construireMetadataPhases(
        baseJournal.metadata ?? {},
        diagnostic,
        contexte.preparationMs,
        undefined,
        typeof contexte.onToken === 'function',
      ),
    })

    if (annule) {
      const erreurAnnulee = new Error('Requête IA annulée')
      erreurAnnulee.name = 'AbortError'
      throw erreurAnnulee
    }
    if (blocageConfidentiel) {
      throw new GatewayIABloqueeError(
        'IA_CONFIDENTIALITE',
        `Politique de confidentialité IA : ${politique.motifCloud}. Détail : ${message}`,
      )
    }
    throw err
  }
}

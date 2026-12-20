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
import { callWithFallback, estProviderLocal, type LLMRequest, type LLMResult } from '../providers'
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
    const result = await callWithFallback(requete, {
      localFirst: politique.localFirst,
      autoriserCloud: politique.cloudAutorise,
      providersAutorises: politique.providersAutorises,
    })
    const dureeMs = Date.now() - debut
    const local = estProviderLocal(result.provider)
    await journaliserAppelIA({
      ...baseJournal,
      fournisseur: result.provider,
      modele: result.model,
      mode: local ? 'local' : 'cloud',
      statut: 'succes',
      dureeMs,
      ...extraireUsage(result),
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
    const blocageConfidentiel = !politique.cloudAutorise && politique.confidentialite === 'confidentiel'
    const codeErreur = blocageConfidentiel
      ? 'IA_CONFIDENTIALITE'
      : err instanceof GatewayIABloqueeError
        ? err.code
        : 'ALL_PROVIDERS_FAILED'
    const messageFinal = blocageConfidentiel
      ? `${politique.motifCloud}. Détail : ${message}`
      : message

    await journaliserAppelIA({
      ...baseJournal,
      statut: 'echec',
      dureeMs,
      codeErreur,
      messageErreur: messageFinal,
    })

    if (blocageConfidentiel) {
      throw new GatewayIABloqueeError(
        'IA_CONFIDENTIALITE',
        `Politique de confidentialité IA : ${politique.motifCloud}. Détail : ${message}`,
      )
    }
    throw err
  }
}

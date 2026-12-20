// lib/ia/gateway/journal.ts
// Journalisation de traçabilité du AI Gateway (serveur uniquement).
// Écrit toujours une ligne structurée dans les logs serveur, puis tente un
// insert best-effort dans `ia_gateway_logs` (service_role). Si la table n'est
// pas encore créée en base, l'appel IA n'est jamais bloqué.

import type { ModeExecutionIA, NiveauConfidentialite, StatutAppelIA, TacheIA } from './types'

export interface EntreeJournalIA {
  tache: TacheIA
  agentId?: string | null
  userId?: string | null
  userRole?: string | null
  aerodromeId?: string | null
  fournisseur?: string | null
  modele?: string | null
  mode?: ModeExecutionIA | null
  confidentialite: NiveauConfidentialite
  statut: StatutAppelIA
  dureeMs?: number
  tokensPrompt?: number
  tokensCompletion?: number
  tokensTotal?: number
  empreinteRequete?: string | null
  codeErreur?: string | null
  messageErreur?: string | null
  metadata?: Record<string, unknown>
}

let tableAbsenteSignalee = false
let erreurInsertionSignalee = false

function tronquer(v: string | null | undefined, max = 500): string | null {
  if (!v) return null
  return v.length > max ? `${v.slice(0, max)}…` : v
}

/** Écrit dans la console + dans `ia_gateway_logs` (best-effort). */
export async function journaliserAppelIA(entree: EntreeJournalIA): Promise<void> {
  const ligne = {
    tache: entree.tache,
    agent_id: entree.agentId ?? null,
    user_id: entree.userId ?? null,
    user_role: entree.userRole ?? null,
    aerodrome_id: entree.aerodromeId ?? null,
    fournisseur: entree.fournisseur ?? null,
    modele: entree.modele ?? null,
    mode: entree.mode ?? null,
    confidentialite: entree.confidentialite,
    statut: entree.statut,
    duree_ms: entree.dureeMs ?? null,
    tokens_prompt: entree.tokensPrompt ?? null,
    tokens_completion: entree.tokensCompletion ?? null,
    tokens_total: entree.tokensTotal ?? null,
    empreinte_requete: entree.empreinteRequete ?? null,
    code_erreur: entree.codeErreur ?? null,
    message_erreur: tronquer(entree.messageErreur),
    metadata: entree.metadata ?? null,
  }

  try {
    console.info('[AI-GATEWAY]', JSON.stringify(ligne))
  } catch {
    // console indisponible : jamais bloquant
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return
  if ((process.env.IA_GATEWAY_LOG_DB || '').trim().toLowerCase() === 'false') return

  try {
    const { createClient } = await import('@supabase/supabase-js')
    const sb = createClient(url, serviceKey, { auth: { persistSession: false } })
    const { error } = await sb.from('ia_gateway_logs').insert({
      ...ligne,
      metadata: entree.metadata ?? null,
    })
    if (!error) return
    const message = error.message || ''
    const tableAbsente = error.code === '42P01' || /relation .*ia_gateway_logs.* does not exist/i.test(message)
    if (tableAbsente) {
      if (!tableAbsenteSignalee) {
        tableAbsenteSignalee = true
        console.warn(
          '[AI-GATEWAY] Table ia_gateway_logs absente : journalisation DB inactive. '
          + 'Appliquez le schéma SQL (section IA Gateway).',
        )
      }
    } else if (!erreurInsertionSignalee) {
      erreurInsertionSignalee = true
      console.warn('[AI-GATEWAY] Journalisation DB impossible:', message.slice(0, 200))
    }
  } catch (err) {
    if (!erreurInsertionSignalee) {
      erreurInsertionSignalee = true
      console.warn(
        '[AI-GATEWAY] Journalisation DB en échec:',
        err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200),
      )
    }
  }
}

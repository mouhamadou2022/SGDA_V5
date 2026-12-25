// lib/messagerieIndicateurs.ts
// Indicateurs purs des demandes d'avis contextualisées :
// totales, répondues, en attente, en souffrance (> 3 jours), taux de réponse
// et délai moyen de première réponse. Fonctionne sur les messages du store.

import { parserContexteConversation } from './messagerieDemandeAvis'
import { estMessageSupprimePour } from './messagerieLecture'

export interface MessageIndicateurLike {
  id: string
  conversation_id?: string
  from_id: string
  from_nom?: string
  to_id?: string | string[]
  cc_id?: string[]
  subject?: string
  body?: string
  created_at: string
  read_at?: string | null
  read_by?: string[] | null
  archived_by?: string[] | null
}

export interface IndicateursMessagerie {
  demandesAvis: number
  repondues: number
  enAttente: number
  enSouffrance: number
  tauxReponse: number | null
  delaiMoyenHeures: number | null
}

function estConcerne(msg: MessageIndicateurLike, userId: string): boolean {
  const to = msg.to_id
  const vise = to === userId || (Array.isArray(to) && to.includes(userId))
  return vise || (msg.cc_id || []).includes(userId)
}

/**
 * Indicateurs des demandes d'avis contextuelles initiées par l'utilisateur
 * (premier message du fil envoyé par lui). Seuils : souffrance >= 3 jours.
 */
export function calculerIndicateursMessagerie(
  messages: MessageIndicateurLike[],
  userId: string,
  maintenant: number = Date.now(),
): IndicateursMessagerie {
  const fils = new Map<string, MessageIndicateurLike[]>()
  for (const msg of messages || []) {
    if (!userId) continue
    if (estMessageSupprimePour(msg, userId)) continue
    if (!parserContexteConversation(msg.conversation_id)) continue
    if (msg.from_id !== userId && !estConcerne(msg, userId)) continue
    const key = msg.conversation_id || msg.id
    const liste = fils.get(key)
    if (liste) liste.push(msg)
    else fils.set(key, [msg])
  }

  let demandesAvis = 0
  let repondues = 0
  let enAttente = 0
  let enSouffrance = 0
  let totalDelaiMs = 0
  let nbDelais = 0
  const SEUIL_SOUFFRANCE_MS = 3 * 86400000

  for (const liste of fils.values()) {
    const tries = [...liste].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    const premier = tries[0]
    if (!premier || premier.from_id !== userId) continue
    demandesAvis++
    const dernier = tries[tries.length - 1]
    const dateDemande = new Date(premier.created_at).getTime()
    if (dernier.from_id === userId) {
      enAttente++
      if (maintenant - dateDemande >= SEUIL_SOUFFRANCE_MS) enSouffrance++
      continue
    }
    repondues++
    const premiereReponse = tries.find((m) => m.from_id !== userId && new Date(m.created_at).getTime() >= dateDemande)
    if (premiereReponse) {
      const delta = new Date(premiereReponse.created_at).getTime() - dateDemande
      if (Number.isFinite(delta) && delta >= 0) {
        totalDelaiMs += delta
        nbDelais++
      }
    }
  }

  return {
    demandesAvis,
    repondues,
    enAttente,
    enSouffrance,
    tauxReponse: demandesAvis > 0 ? Math.round((repondues / demandesAvis) * 100) : null,
    delaiMoyenHeures: nbDelais > 0 ? Math.max(0, Math.round(totalDelaiMs / nbDelais / 3600000)) : null,
  }
}

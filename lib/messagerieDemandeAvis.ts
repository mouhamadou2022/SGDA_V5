// lib/messagerieDemandeAvis.ts
// Helpers purs pour les demandes d'avis contextualisées (Dossier, Écart,
// Surveillance, Document) et le fil de conversation associé.
// Aucun accès réseau ni store.

export type TypeContexteMessage = 'dossier' | 'ecart' | 'surveillance' | 'document' | 'autre'
export type PrioriteDemandeAvis = 'normale' | 'haute' | 'urgente'

export interface ContexteDemandeAvis {
  type: TypeContexteMessage
  id: string
  reference: string
  titre: string
  aerodromeId?: string
  extrait?: string
}

export const LIBELLES_CONTEXTE_MESSAGE: Record<TypeContexteMessage, string> = {
  dossier: 'Dossier',
  ecart: 'Écart',
  surveillance: 'Surveillance',
  document: 'Document',
  autre: 'Élément',
}

export const PRIORITES_DEMANDE_AVIS: PrioriteDemandeAvis[] = ['normale', 'haute', 'urgente']

export function construireConversationIdContexte(type: TypeContexteMessage, id: string): string {
  return `ctx-${type}-${id}`
}

export function parserContexteConversation(
  conversationId?: string | null,
): { type: TypeContexteMessage; id: string } | null {
  if (!conversationId) return null
  const m = conversationId.match(/^ctx-(dossier|ecart|surveillance|document|autre)-(.+)$/)
  if (!m) return null
  return { type: m[1] as TypeContexteMessage, id: m[2] }
}

export function prefixePriorite(priorite: PrioriteDemandeAvis): string {
  if (priorite === 'urgente') return '[URGENT] '
  if (priorite === 'haute') return '[Priorité haute] '
  return ''
}

export function construireObjetDemandeAvis(
  contexte: Pick<ContexteDemandeAvis, 'type' | 'reference' | 'titre'>,
  priorite: PrioriteDemandeAvis = 'normale',
): string {
  const label = LIBELLES_CONTEXTE_MESSAGE[contexte.type] || 'Élément'
  const ref = contexte.reference?.trim()
  const titre = contexte.titre?.trim()
  const base = `Avis — ${label}${ref ? ` ${ref}` : ''}${titre ? ` : ${titre}` : ''}`
  return `${prefixePriorite(priorite)}${base}`.trim()
}

export function construireCorpsDemandeAvis(
  contexte: ContexteDemandeAvis,
  point: string,
): string {
  const label = (LIBELLES_CONTEXTE_MESSAGE[contexte.type] || 'Élément').toLowerCase()
  const lignes = [
    'Bonjour,',
    '',
    `Dans le cadre du ${label} « ${contexte.titre} » (${contexte.reference}), j’ai besoin d’un avis sur le point suivant :`,
    '',
    point.trim(),
  ]
  if (contexte.extrait?.trim()) {
    lignes.push('', `Contexte : ${contexte.extrait.trim().slice(0, 600)}`)
  }
  lignes.push('', 'Merci d’avance pour votre retour.')
  return lignes.join('\n')
}

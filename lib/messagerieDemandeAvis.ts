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

export interface ModeleDemandeAvis {
  id: string
  label: string
  texte: string
}

export const MODELES_DEMANDE_AVIS: Record<TypeContexteMessage, ModeleDemandeAvis[]> = {
  dossier: [
    {
      id: 'dossier-conformite',
      label: 'Vérifier la conformité du dossier',
      texte: 'Peux-tu vérifier si les pièces du dossier couvrent bien l’ensemble des exigences applicables et signaler les manques éventuels ?',
    },
    {
      id: 'dossier-avis-technique',
      label: 'Avis technique sur un point précis',
      texte: 'Quel est ton avis technique sur le point suivant du dossier : ',
    },
  ],
  ecart: [
    {
      id: 'ecart-preuves',
      label: 'Les preuves couvrent-elles l’écart ?',
      texte: 'Les preuves fournies couvrent-elles bien l’écart et sa référence réglementaire ? Merci d’indiquer les éléments manquants le cas échéant.',
    },
    {
      id: 'ecart-pac',
      label: 'Le PAC est-il suffisant ?',
      texte: 'Le plan d’actions correctives te paraît-il suffisant et proportionné au niveau de risque de l’écart ?',
    },
  ],
  surveillance: [
    {
      id: 'surveillance-point',
      label: 'Point de surveillance à confirmer',
      texte: 'Peux-tu confirmer ton analyse sur le point de surveillance suivant : ',
    },
  ],
  document: [
    {
      id: 'document-exigences',
      label: 'Couverture des exigences',
      texte: 'Cette version du document couvre-t-elle bien les exigences applicables ? Merci de signaler les écarts ou ambiguïtés éventuels.',
    },
    {
      id: 'document-application',
      label: 'Facilité d’application',
      texte: 'Ce document te paraît-il clair et applicable sur le terrain ? Quelles précisions faudrait-il apporter ?',
    },
  ],
  autre: [
    {
      id: 'autre-avis',
      label: 'Demande d’avis générale',
      texte: 'Peux-tu me donner ton avis sur le point suivant : ',
    },
  ],
}

export function modelesDemandeAvis(type: TypeContexteMessage): ModeleDemandeAvis[] {
  return MODELES_DEMANDE_AVIS[type] || MODELES_DEMANDE_AVIS.autre
}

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

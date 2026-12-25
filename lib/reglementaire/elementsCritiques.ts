// lib/reglementaire/elementsCritiques.ts
// Rattachement des documents du Kit Inspecteur aux éléments critiques USOAP CMA
// utilisés pour la collecte de preuves :
//   - EC 2 : règlements aéronautiques du Sénégal (RAS) ;
//   - EC 5 : guides, procédures, processus et autres documents techniques.
// Fonctions pures et testables.

export type ElementCritiqueUsoap = 'EC-2' | 'EC-5'

export const ELEMENTS_CRITIQUES_USOAP: ElementCritiqueUsoap[] = ['EC-2', 'EC-5']

export const LIBELLES_ELEMENT_CRITIQUE_USOAP: Record<ElementCritiqueUsoap, string> = {
  'EC-2': 'EC 2 — Règlements aéronautiques du Sénégal (RAS)',
  'EC-5': 'EC 5 — Guides, procédures et processus',
}

export const LIBELLES_COURTS_ELEMENT_CRITIQUE_USOAP: Record<ElementCritiqueUsoap, string> = {
  'EC-2': 'EC 2 — RAS',
  'EC-5': 'EC 5 — Guides / procédures',
}

/** Rubrique de preuve USOAP CMA (parmi les 10) suggérée pour l'EC. */
export const RUBRIQUE_PREUVE_PAR_EC: Record<ElementCritiqueUsoap, { code: string; libelle: string }> = {
  'EC-2': { code: 'R1', libelle: 'Cadre légal et réglementaire' },
  'EC-5': { code: 'R2', libelle: 'Politiques, manuels et procédures' },
}

export interface DocumentClassifiableUsoap {
  type_document?: string | null
  type_document_oaci?: string | null
  nom?: string | null
  reference_base?: string | null
}

/**
 * Classe un document du Kit : les RAS / documents réglementaires relèvent
 * d'EC 2, les guides, procédures, processus et documents techniques d'EC 5.
 */
export function classerElementCritiqueDocument(doc: DocumentClassifiableUsoap): ElementCritiqueUsoap {
  const type = String(doc.type_document || '').toLowerCase()
  const oaci = String(doc.type_document_oaci || '').trim()
  const reference = `${doc.nom || ''} ${doc.reference_base || ''}`

  if (type === 'reglementation') return 'EC-2'
  if (/^RAS\b/i.test(oaci) || /\bRAS\s*\d/i.test(reference)) return 'EC-2'
  return 'EC-5'
}

export function normaliserElementCritiqueUsoap(valeur: unknown): ElementCritiqueUsoap | null {
  if (valeur === 'EC-2' || valeur === 'EC-5') return valeur
  const brut = String(valeur || '').trim().toUpperCase().replace(/\s+/g, '')
  if (brut === 'EC2' || brut === 'EC-2') return 'EC-2'
  if (brut === 'EC5' || brut === 'EC-5') return 'EC-5'
  return null
}

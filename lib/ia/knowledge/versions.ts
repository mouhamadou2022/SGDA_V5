// lib/ia/knowledge/versions.ts
// Historique de versions documentaire du Kit Inspecteur (Lot 2 Knowledge Layer).
// Chaque état significatif d'un document (version, contenu, extraits, statut)
// produit une empreinte stable ; la même empreinte n'est enregistrée qu'une fois.
// Le snapshot stocke les métadonnées + extraits (pas le texte intégral, trop
// volumineux) pour permettre l'audit et la comparaison des versions.

import type { KitDocument } from '@/lib/store'
import { hashTexte } from './hash'

export interface SnapshotVersionDocument {
  nom: string
  version: string
  date_revision: string
  reference_base: string
  etat: KitDocument['etat']
  resume: string
  domaines: string[]
  mots_cles: string[]
  contenu_taille: number
  contenu_hash: string
  extraits_count: number
  extraits: NonNullable<KitDocument['extraits']>
}

export interface EntreeVersionDocument {
  document_id: string
  version: string
  date_revision: string
  reference_base: string
  nom: string
  etat: string
  empreinte: string
  contenu_taille: number
  extraits_count: number
  snapshot: SnapshotVersionDocument
  created_by?: string | null
}

/** Empreinte stable d'un état documentaire (contenu + extraits + métadonnées). */
export function empreinteDocument(doc: KitDocument): string {
  const contenu = doc.contenu_complet || ''
  const extraits = doc.extraits || []
  const empreinteExtraits = hashTexte(JSON.stringify(extraits))
  return hashTexte([
    doc.nom || '',
    doc.version || '',
    doc.date_revision || '',
    doc.reference_base || '',
    doc.etat || '',
    doc.resume || '',
    (doc.domaines || []).join(','),
    (doc.mots_cles || []).join(','),
    hashTexte(contenu),
    extraits.length,
    empreinteExtraits,
  ].join('|'))
}

export function construireEntreeVersionDocument(
  doc: KitDocument,
  createdBy?: string | null,
): EntreeVersionDocument {
  const contenu = doc.contenu_complet || ''
  const extraits = doc.extraits || []
  return {
    document_id: doc.id,
    version: doc.version || '',
    date_revision: doc.date_revision || '',
    reference_base: doc.reference_base || '',
    nom: doc.nom || '',
    etat: doc.etat || '',
    empreinte: empreinteDocument(doc),
    contenu_taille: contenu.length,
    extraits_count: extraits.length,
    snapshot: {
      nom: doc.nom || '',
      version: doc.version || '',
      date_revision: doc.date_revision || '',
      reference_base: doc.reference_base || '',
      etat: doc.etat,
      resume: doc.resume || '',
      domaines: doc.domaines || [],
      mots_cles: doc.mots_cles || [],
      contenu_taille: contenu.length,
      contenu_hash: hashTexte(contenu),
      extraits_count: extraits.length,
      extraits,
    },
    created_by: createdBy || doc.created_by || null,
  }
}

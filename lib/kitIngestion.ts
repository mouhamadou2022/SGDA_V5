// lib/kitIngestion.ts
// Ingestion fiable des documents du Kit Inspecteur (Phase 0) — module pur
// (hors réseau sauf HEAD optionnel), utilisable côté client comme côté serveur.
//
// Principes :
//  - un document n'est « à jour » que si le texte extrait correspond à la
//    version ET à une empreinte connue (pas seulement au numéro de version) ;
//  - le fichier source est identifié par une empreinte stable (url + taille +
//    last-modified, tous exposés par CORS sur Supabase Storage) afin de
//    détecter un remplacement de fichier même à version inchangée ;
//  - extraits et items générés portent l'empreinte du texte qui les a produits :
//    tout changement réel de contenu les invalide.

import type { KitDocument, KitDocExtrait } from '@/lib/store'
import { hashTexte } from '@/lib/ia/knowledge/hash'

export type EtatExtractionKit = 'non_extraite' | 'a_reextraire' | 'a_verifier' | 'a_jour'

/** Empreinte déterministe d'un texte extrait (hash + longueur via hashTexte). */
export function empreinteContenu(texte: string): string {
  return hashTexte(texte || '')
}

/** Empreinte stable d'un fichier distant (url + taille + last-modified + etag). */
export function empreinteFichier(parties: {
  url?: string | null
  taille?: number | string | null
  derniereModif?: string | null
  etag?: string | null
}): string {
  const taille = parties.taille === null || parties.taille === undefined ? '' : String(parties.taille)
  return hashTexte(
    `${(parties.url || '').trim()}|${taille}|${(parties.derniereModif || '').trim()}|${(parties.etag || '').trim()}`,
  )
}

/**
 * Empreinte du fichier actuellement servi à l'URL (requête HEAD légère).
 * Retourne null si le fichier est inaccessible ou si aucun en-tête exploitable
 * n'est disponible (CORS) — l'appelant décide alors de ne pas conclure.
 */
export async function empreinteFichierDistant(url: string): Promise<string | null> {
  const u = (url || '').trim()
  if (!u || /^blob:|^data:/i.test(u)) return null
  try {
    const res = await fetch(u, { method: 'HEAD', cache: 'no-store' })
    if (!res.ok) return null
    const taille = res.headers.get('content-length')
    const derniereModif = res.headers.get('last-modified')
    const etag = res.headers.get('etag')
    if (!taille && !derniereModif && !etag) return null
    return empreinteFichier({ url: u, taille, derniereModif, etag })
  } catch {
    return null
  }
}

type DocEtatExtraction = Pick<
  KitDocument,
  'version' | 'texte_extrait_le' | 'texte_extrait_version' | 'extraction_empreinte' | 'fichier_empreinte'
>

/**
 * État d'extraction déduit des seules métadonnées (chargées au démarrage) :
 *  - `non_extraite` : jamais extrait ;
 *  - `a_reextraire` : extrait d'une autre version, ou empreinte de texte absente
 *    (extraction héritée non vérifiable) ;
 *  - `a_verifier` : texte et empreinte présents mais pas d'empreinte fichier ;
 *  - `a_jour` : version + empreintes présentes.
 */
export function etatExtractionDocument(doc: DocEtatExtraction): EtatExtractionKit {
  if (!doc.texte_extrait_le) return 'non_extraite'
  if (!doc.texte_extrait_version || doc.texte_extrait_version !== doc.version) return 'a_reextraire'
  if (!doc.extraction_empreinte) return 'a_reextraire'
  if (!doc.fichier_empreinte) return 'a_verifier'
  return 'a_jour'
}

export const LIBELLES_ETAT_EXTRACTION: Record<EtatExtractionKit, string> = {
  non_extraite: 'Texte non extrait',
  a_reextraire: 'Texte à réextraire',
  a_verifier: 'Texte à vérifier',
  a_jour: 'Texte à jour',
}

/**
 * Heuristique de distinction extrait système (généré depuis les chapitres par
 * `extraitsDepuisChapitres` : référence « <base> — <titre> ») / extrait manuel.
 * Les extraits manuels sont préservés lors d'une régénération.
 */
export function estExtraitSysteme(
  extrait: Pick<KitDocExtrait, 'reference' | 'titre' | 'source_document_id'>,
  docId: string,
): boolean {
  if (extrait.source_document_id !== docId) return false
  const ref = extrait.reference || ''
  if (/\[à préciser\]/i.test(ref) || /RAS 14 I §\s*$/.test(ref)) return true
  const titre = (extrait.titre || '').trim()
  if (!ref.includes(' — ') || !titre) return false
  const empreinteTitre = titre.slice(0, Math.min(40, titre.length))
  return ref.includes(empreinteTitre)
}

// lib/ia/knowledge/chunking.ts
// Découpage documentaire normalisé pour le Knowledge Layer / RAG hybride.
// Produit des chunks citables avec métadonnées de localisation :
//   - page (sauts de page \f ou marqueurs « Page N »)
//   - section (CHAPITRE / SECTION / PARTIE / TITRE / ANNEXE / ARTICLE)
//   - paragraphe (§ ou numérotation 3.1.2)
//   - offsets début/fin dans le texte normalisé
//   - source (extrait manuel, contenu complet, résumé) et identifiant stable.
// Aucune dépendance réseau ; module pur et cache borné.

import type { KitDocument } from '@/lib/store'
import { retirerDiacritiques } from '@/lib/domaines'
import { typeEntiteDocument, RE_RAS14_VOL_I, RE_RAS14_VOL_II } from '@/lib/kitDocMapping'
import { hashTexte } from './hash'

export type SourceChunk = 'extrait' | 'contenu' | 'resume'

export interface ChunkConnaissance {
  chunkId: string
  documentId: string
  documentNom: string
  referenceBase: string
  version: string
  statut: string
  reference: string
  titre: string
  contenu: string
  section?: string
  paragraphe?: string
  page?: number
  offsetDebut?: number
  offsetFin?: number
  source: SourceChunk
  ordre: number
  domaines: string[]
  typeEntiteCible?: string
  seuilNumerique?: string
}

export const MAX_CHUNK_CONNAISSANCE = 1100

const cacheParDocument = new Map<string, ChunkConnaissance[]>()
const TAILLE_MAX_CACHE = 96

function cleCacheDocument(doc: KitDocument, maxChunk: number): string {
  const extraits = doc.extraits || []
  return [
    doc.id || doc.nom,
    doc.updated_at || '',
    doc.version || '',
    doc.etat || '',
    doc.reference_base || '',
    doc.type_document_oaci || '',
    (doc.domaines || []).join(','),
    extraits.length,
    (doc.contenu_complet || '').length,
    (doc.resume || '').length,
    maxChunk,
  ].join('|')
}

function memoTexteNormalise(texte: string): string {
  return (texte || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function extraireParagrapheDepuisTexte(texte: string): string | undefined {
  const m = texte.match(/§\s*(\d+(?:\.\d+){0,4})/) || texte.match(/\b(\d+(?:\.\d+){1,4})\b/)
  return m?.[1]
}

/** En-têtes / pieds de page répétés par le PDF, sans valeur documentaire. */
function estLigneEnTeteOuPied(ligne: string): boolean {
  const l = ligne.trim()
  if (!l) return false
  if (/Page\s+\d+\s+(?:de|of|sur)\s+\d+/i.test(l)) return true
  if (/^(?:Edition|Date)\s*:/i.test(l)) return true
  if (/^Amendement\s+n\s*°/i.test(l)) return true
  if (/^Agence\s+Nationale\s+de\s+l.Aviation/i.test(l)) return true
  if (/^et\s+de\s+la\s+M.t.orologie$/i.test(l)) return true
  if (/^(?:RAS|DOC)\s+\d+(?:[,\s]|$)/i.test(l) && l === l.toUpperCase()) return true
  if (/^(?:INSCRIPTION DES AMENDEMENTS|AMENDEMENTS RECTIFICATIFS)/i.test(l)) return true
  return false
}

function estTitreSection(ligne: string): boolean {
  const l = ligne.trim()
  if (l.length < 3 || l.length > 140) return false
  if (estLigneEnTeteOuPied(l)) return false
  if (/\.{3,}/.test(l)) return false
  if (/[.;,]$/.test(l)) return false
  // Une phrase qui commence par « section AD 1.5 » en minuscule est un renvoi,
  // pas un titre de section.
  if (/^(?:section|article|chapitre|annexe|titre|partie)\b/.test(l)) return false
  const sansAccents = retirerDiacritiques(l).toUpperCase()
  if (/^(CHAPITRE|SECTION|PARTIE|TITRE|ANNEXE|ARTICLE)\b/.test(sansAccents)) return true
  // Ligne entièrement en majuscules (ex. « BALISAGE LUMINEUX »).
  if (l.length <= 100 && l === l.toUpperCase() && /[A-ZÀ-Ý]{3}/.test(l)) return true
  return false
}

function estMarqueurPage(ligne: string): number | null {
  const m = ligne.trim().match(/^\[?\s*page\s+(\d{1,4})(?:\s*(?:\/|sur)\s*\d+)?\s*\]?$/i)
  return m ? Number(m[1]) : null
}

function detecterParagrapheLigne(ligne: string): string | undefined {
  const l = ligne.trim()
  if (!l) return undefined
  const m = l.match(/^§\s*(\d+(?:\.\d+){0,4})\b/) || l.match(/^(\d+(?:\.\d+){1,4})\b/)
  return m?.[1]
}

function decouperContenu(
  doc: KitDocument,
  texteBrut: string,
  maxChunk: number,
): ChunkConnaissance[] {
  const texte = memoTexteNormalise(texteBrut).replace(/\f/g, '\n\f\n')
  if (!texte.trim()) return []

  const refBase = doc.reference_base || doc.type_document_oaci || doc.nom
  const typeEntiteDoc = typeEntiteDocument(doc)
  // Domaines effectifs : le RAS 14 Vol. I n'est jamais SGS (RAS 19) ni AGA
  // global ; le Vol. II (hélistations) n'est jamais AGA global ni SGS.
  const referenceDoc = (doc.reference_base || '').trim()
  const baseDomaines = doc.domaines || []
  const estVolII = !!referenceDoc && RE_RAS14_VOL_II.test(referenceDoc)
  const estVolI = !!referenceDoc && !estVolII && RE_RAS14_VOL_I.test(referenceDoc)
  const domainesDoc = estVolII
    ? (() => {
        const filtres = baseDomaines.filter(d => d !== 'AGA' && d !== 'SGS')
        return filtres.length > 0 ? filtres : ['PHY', 'OLS', 'SLI', 'ELEC', 'MFP', 'COP', 'OPS', 'RA']
      })()
    : estVolI
      ? baseDomaines.filter(d => d !== 'AGA' && d !== 'SGS')
      : baseDomaines
  const chunks: ChunkConnaissance[] = []
  let page = 1
  let section: string | undefined
  let courant = ''
  let debutCourant = 0
  let finCourant = 0
  let pageCourante = page
  let sectionCourante: string | undefined
  let paragrapheCourant: string | undefined
  let premierOffset = 0

  const pousser = () => {
    const contenu = courant.trim()
    if (contenu) {
      const ordre = chunks.length
      chunks.push({
        chunkId: `${doc.id}:contenu:${ordre}:${hashTexte(contenu)}`,
        documentId: doc.id,
        documentNom: doc.nom,
        referenceBase: refBase,
        version: doc.version,
        statut: doc.etat,
        reference: refBase,
        titre: doc.nom,
        contenu,
        section: sectionCourante,
        paragraphe: paragrapheCourant,
        page: pageCourante,
        offsetDebut: premierOffset,
        offsetFin: finCourant,
        source: 'contenu',
        ordre,
        domaines: domainesDoc,
        typeEntiteCible: typeEntiteDoc,
      })
    }
    courant = ''
    paragrapheCourant = undefined
  }

  const ajouterLigne = (ligne: string, offsetDebut: number, offsetFin: number) => {
    if (courant && courant.length + 1 + ligne.length > maxChunk) {
      pousser()
    }
    if (!courant) {
      premierOffset = offsetDebut
      pageCourante = page
      sectionCourante = section
    }
    courant = courant ? `${courant}\n${ligne}` : ligne
    finCourant = offsetFin
  }

  let position = 0
  while (position < texte.length) {
    const finLigne = texte.indexOf('\n', position)
    const fin = finLigne === -1 ? texte.length : finLigne
    const brute = texte.slice(position, fin)
    const ligne = brute.trim()
    const offsetDebut = position
    const offsetFin = fin

    if (ligne === '\f' || brute.includes('\f')) {
      // Saut de page : la page suivante commence après ce marqueur.
      pousser()
      page += 1
      const sansSaut = ligne.replace(/\f/g, '').trim()
      if (!sansSaut) {
        position = fin + 1
        continue
      }
      // Ligne mixte : traiter le texte restant sur la nouvelle page.
      if (sansSaut.length > maxChunk) {
        for (let i = 0; i < sansSaut.length; i += maxChunk) {
          ajouterLigne(sansSaut.slice(i, i + maxChunk), offsetDebut + i, Math.min(offsetFin, offsetDebut + i + maxChunk))
          pousser()
        }
      } else {
        ajouterLigne(sansSaut, offsetDebut, offsetFin)
      }
      position = fin + 1
      continue
    }

    if (!ligne) {
      position = fin + 1
      continue
    }

    const pageMarquee = estMarqueurPage(ligne)
    if (pageMarquee !== null) {
      pousser()
      page = pageMarquee
      position = fin + 1
      continue
    }

    // Les en-têtes/pieds de page ne doivent ni polluer le contenu des chunks,
    // ni être pris pour des titres de section (« Chapitre 1 Page 10 de 22 »).
    if (estLigneEnTeteOuPied(ligne)) {
      position = fin + 1
      continue
    }

    if (estTitreSection(ligne)) {
      pousser()
      section = ligne
    }

    const paragrapheLigne = detecterParagrapheLigne(ligne)

    if (ligne.length > maxChunk) {
      pousser()
      for (let i = 0; i < ligne.length; i += maxChunk) {
        ajouterLigne(ligne.slice(i, i + maxChunk), offsetDebut + i, Math.min(offsetFin, offsetDebut + i + maxChunk))
        if (i === 0 && paragrapheLigne && !paragrapheCourant) paragrapheCourant = paragrapheLigne
        pousser()
      }
    } else {
      ajouterLigne(ligne, offsetDebut, offsetFin)
      // Assigné APRÈS ajouterLigne : si l'ajout a vidé le chunk courant
      // (dépassement de maxChunk), le paragraphe ne doit pas être perdu.
      if (paragrapheLigne && !paragrapheCourant) paragrapheCourant = paragrapheLigne
    }

    position = fin + 1
  }
  pousser()
  return chunks
}

/** Construit (avec cache borné) les chunks normalisés d'un document Kit. */
export function construireChunksDocument(
  doc: KitDocument,
  maxChunk: number = MAX_CHUNK_CONNAISSANCE,
): ChunkConnaissance[] {
  const cle = cleCacheDocument(doc, maxChunk)
  const enCache = cacheParDocument.get(cle)
  if (enCache) return enCache

  const refBase = doc.reference_base || ''
  const typeEntiteDoc = typeEntiteDocument(doc)
  // Domaines effectifs : le RAS 14 Vol. I n'est jamais SGS (RAS 19) ni AGA
  // global ; le Vol. II (hélistations) n'est jamais AGA global ni SGS.
  const referenceDoc = (doc.reference_base || '').trim()
  const baseDomaines = doc.domaines || []
  const estVolII = !!referenceDoc && RE_RAS14_VOL_II.test(referenceDoc)
  const estVolI = !!referenceDoc && !estVolII && RE_RAS14_VOL_I.test(referenceDoc)
  const domainesDoc = estVolII
    ? (() => {
        const filtres = baseDomaines.filter(d => d !== 'AGA' && d !== 'SGS')
        return filtres.length > 0 ? filtres : ['PHY', 'OLS', 'SLI', 'ELEC', 'MFP', 'COP', 'OPS', 'RA']
      })()
    : estVolI
      ? baseDomaines.filter(d => d !== 'AGA' && d !== 'SGS')
      : baseDomaines
  const chunks: ChunkConnaissance[] = []
  const extraits = doc.extraits || []

  for (const e of extraits) {
    const contenu = (e.contenu_resume || '').trim()
    if (!contenu) continue
    const reference = e.reference || refBase || doc.type_document_oaci || 'Référence à préciser'
    const ordre = chunks.length
    chunks.push({
      chunkId: `${doc.id}:extrait:${ordre}:${hashTexte(contenu)}`,
      documentId: doc.id,
      documentNom: doc.nom,
      referenceBase: refBase,
      version: doc.version,
      statut: doc.etat,
      reference,
      titre: e.titre || doc.nom,
      contenu: contenu.substring(0, maxChunk),
      paragraphe: extraireParagrapheDepuisTexte(`${e.reference || ''} ${e.titre || ''}`),
      source: 'extrait',
      ordre,
      domaines: (e.domaines?.length ? e.domaines : baseDomaines).filter(d =>
        estVolI || estVolII ? d !== 'AGA' && d !== 'SGS' : true,
      ),
      typeEntiteCible: typeEntiteDoc !== 'tous' ? typeEntiteDoc : e.type_entite_cible,
      seuilNumerique: e.seuil_numerique,
    })
  }

  if (doc.contenu_complet && doc.contenu_complet.trim()) {
    const chunksContenu = decouperContenu(doc, doc.contenu_complet, maxChunk)
    let ordre = chunks.length
    for (const c of chunksContenu) {
      chunks.push({ ...c, ordre: ordre++ })
    }
  }

  if (chunks.length === 0 && doc.resume && doc.resume.trim()) {
    const contenu = doc.resume.trim().substring(0, maxChunk)
    const ordre = chunks.length
    chunks.push({
      chunkId: `${doc.id}:resume:${ordre}:${hashTexte(contenu)}`,
      documentId: doc.id,
      documentNom: doc.nom,
      referenceBase: refBase,
      version: doc.version,
      statut: doc.etat,
      reference: refBase || doc.type_document_oaci || doc.nom,
      titre: doc.nom,
      contenu,
      source: 'resume',
      ordre,
      domaines: domainesDoc,
      typeEntiteCible: typeEntiteDoc,
    })
  }

  if (cacheParDocument.size >= TAILLE_MAX_CACHE) {
    const premiereCle = cacheParDocument.keys().next().value
    if (premiereCle !== undefined) cacheParDocument.delete(premiereCle)
  }
  cacheParDocument.set(cle, chunks)
  return chunks
}

/** Vide le cache de chunks (tests / réindexation complète). */
export function viderCacheChunks(): void {
  cacheParDocument.clear()
}

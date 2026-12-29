// lib/ia/rag/reglementaireRag.ts
// RAG réglementaire — Inspecteur Virtuel (Knowledge Layer, Lot 2)
//
// Récupère les extraits pertinents du Kit Inspecteur (KitDocument) selon les
// domaines de surveillance et la requête, puis les formate en contexte cité
// (référence + section/paragraphe/page + extrait) injectable dans les prompts
// des agents (écart, rapport, certification/homologation).
//
// Moteur hybride LOCAL (aucun réseau) :
//  - lexical BM25 (au lieu d'une simple couverture de tokens) ;
//  - similarité sémantique par trigrammes de caractères (tolère variantes et
//    petites fautes sans embeddings) ;
//  - bonus exacts (phrase, référence réglementaire, nombres) ;
//  - sélection diversifiée (MMR/Jaccard) pour éviter les quasi-doublons.
// Les embeddings locaux optionnels (Ollama) sont ajoutés par la couche
// `lib/ia/knowledge/rechercheHybride.ts` côté serveur.
//
// Garantie : l'IA ne cite que des références réellement présentes dans le Kit
// (règle anti-fabrication intégrée au formateur).

import type { KitDocument, KitDocExtrait } from '@/lib/store'
import { empreinteContenu } from '@/lib/kitIngestion'
import { getDomaineCode, retirerDiacritiques } from '@/lib/domaines'
import { getSourcesForDomaine } from '@/lib/kitDocMapping'
import { construireChunksDocument, type ChunkConnaissance } from '@/lib/ia/knowledge/chunking'
import {
  dateAujourdhuiIso,
  formaterDateFr,
  libelleStatutTemporal,
  normaliserDateReference,
  statutTemporalFenetre,
  type StatutTemporal,
} from '@/lib/temporaliteReglementaire'
import {
  calculerBoosts,
  construireContexteBM25,
  normaliserBM25,
  normaliserPourRecherche,
  obtenirStatsChunk,
  scoreBM25,
  scoreSemantiqueLocal,
  similariteJaccard,
  tokensRecherche,
  trigrammesDe,
  type ScoresPertinence,
  type StatistiquesChunk,
} from '@/lib/ia/knowledge/scoring'

export type TypeEntiteRag = 'aerodrome' | 'helistation' | 'mixte'

export interface ExtraitCite {
  document_id: string
  document_nom: string
  reference_base: string
  version: string
  statut: string
  reference: string
  titre: string
  contenu: string
  domaine: string
  priorite: number
  type_entite_cible?: string
  seuil_numerique?: string
  /** Localisation normalisée (Lot 2 Knowledge Layer). */
  page?: number
  paragraphe?: string
  section?: string
  chunk_id?: string
  offset_debut?: number
  offset_fin?: number
  source_extrait?: 'extrait' | 'contenu' | 'resume'
  score?: number
  scores?: ScoresPertinence
  /** Fenêtre d'applicabilité de la disposition (temporalité réglementaire). */
  applicable_du?: string
  applicable_au?: string
  libelle_applicabilite?: string
  /** Statut évalué à la date de référence utilisée pour la recherche. */
  statut_temporal?: StatutTemporal
  date_reference?: string
}

export interface RecuperationParams {
  domaines?: string[]
  type_entite?: TypeEntiteRag
  requete?: string
  maxChunks?: number
  maxChars?: number
  /** Date à laquelle évaluer l'applicabilité des dispositions (défaut : aujourd'hui). */
  date_reference?: string | Date | null
}

export interface CandidatExtrait {
  cite: ExtraitCite
  score: number
  tokens: Set<string>
  chunkId: string
  stats: StatistiquesChunk
}

// Extraits larges (~1100 car.) : les chunks de 700 caractères coupaient les
// paragraphes réglementaires en plein milieu — l'IA répondait « dans les
// limites de l'extrait ». Budget total inchangé (maxChars borne toujours).
const MAX_CHUNK = 1100

interface BaseCandidate {
  doc: KitDocument
  chunk: ChunkConnaissance
  domaineMatch: string
  srcPriorite: number
  metadata: number
  stats: StatistiquesChunk
}

function prioriteSource(domaine: string, reference: string, type_entite: TypeEntiteRag): number {
  const sources = getSourcesForDomaine(domaine, type_entite)
  let best = 3
  for (const s of sources) {
    if (s.ref_pattern.test(reference)) best = Math.min(best, s.priorite)
  }
  return best
}

/**
 * Classe tous les chunks candidats (filtrés par domaine/entité) avec un score
 * hybride local. Exporté pour que la couche embeddings serveur puisse
 * re-classer les candidats avant la sélection finale.
 */
export function classerCandidatsAvecDocs(
  docsInput: KitDocument[],
  params: RecuperationParams = {},
): CandidatExtrait[] {
  const {
    domaines = [],
    type_entite = 'aerodrome',
    requete = '',
  } = params
  const dateReference = normaliserDateReference(params.date_reference)

  const docs = (docsInput || []).filter(d => d.etat !== 'obsolete')
  const requested = new Set(domaines.map(d => getDomaineCode(d).toUpperCase()))
  const requeteNormalisee = normaliserPourRecherche(requete)
  const reqTokens = tokensRecherche(requete)
  const reqTrigrammes = trigrammesDe(requete)

  // Référence explicite dans la requête (« … § 1.4.2 ») : sans ce bonus, le
  // numéro seul est filtré des tokens (trop court) et le paragraphe demandé
  // n'était pas retrouvé. On cible aussi le document / volume nommé
  // (« RAS 14 Vol I », « Doc 9981 », « RAS 19 »).
  const refsExplicites = Array.from(requete.matchAll(/§\s*(\d+(?:\.\d+)*)/g)).map(m => m[1])
  const documentHints = Array.from(requeteNormalisee.matchAll(/\b(ras|doc|annexe)\s*(\d+)/g))
    .map(m => `${m[1]} ${m[2]}`)
  const volumeHint = requeteNormalisee.match(/\bvol(?:ume)?\.?\s*(iii|ii|i)\b/)?.[1]
  const reVolumeDoc = volumeHint
    ? new RegExp(`\\bvol(?:ume)?\\.?\\s*${volumeHint}(?![iv])\\b`)
    : null

  const bases: BaseCandidate[] = []

  for (const doc of docs) {
    const refBase = doc.reference_base || ''
    const docTexteNorm = normaliserPourRecherche(
      `${doc.reference_base || ''} ${doc.nom || ''} ${doc.fichier_nom || ''} ${doc.type_document_oaci || ''}`,
    )
    const tousHintsDoc = documentHints.length > 0 && documentHints.every(h => docTexteNorm.includes(h))
    const bonusDocument =
      (documentHints.length > 0 ? (tousHintsDoc ? 5 : -3) : 0)
      + (reVolumeDoc ? (reVolumeDoc.test(docTexteNorm) ? 5 : -4) : 0)
    for (const chunk of construireChunksDocument(doc, MAX_CHUNK)) {
      const chunkDomaines = chunk.domaines.map(d => getDomaineCode(d).toUpperCase())
      // AGA = global (même sémantique que expandDomaines côté UI/sélections) :
      // un chunk taggé AGA répond à tout domaine demandé.
      const chunkGlobal = chunkDomaines.includes('AGA')
      const domaineMatch = requested.size === 0
        ? chunkDomaines[0] || ''
        : chunkGlobal
          ? [...requested][0] || ''
          : chunkDomaines.find(d => requested.has(d)) || ''

      if (requested.size > 0 && !domaineMatch) continue

      if (
        chunk.typeEntiteCible
        && chunk.typeEntiteCible !== 'tous'
        && type_entite !== 'mixte'
        && chunk.typeEntiteCible !== type_entite
      ) continue

      const srcPriorite = prioriteSource(
        domaineMatch || chunkDomaines[0] || 'SGS',
        refBase || chunk.reference,
        type_entite,
      )
      let metadata = srcPriorite === 1 ? 8 : srcPriorite === 2 ? 4 : 1
      metadata += doc.etat === 'a_jour' ? 5 : 2

      if (chunk.typeEntiteCible === type_entite) metadata += 3
      else if (type_entite === 'helistation' && refBase.toLowerCase().includes('9261')) metadata += 3

      metadata += chunk.contenu.length >= 40 ? 2 : 0
      if (chunk.seuilNumerique) metadata += 2

      // Temporalité réglementaire : favorise la version applicable à la date de
      // référence, pénalise (sans exclure) les versions périmées / à venir.
      const statutTemporel = statutTemporalFenetre(
        { applicable_du: chunk.applicable_du, applicable_au: chunk.applicable_au },
        dateReference,
      )
      if (statutTemporel === 'en_vigueur') metadata += 3
      else if (statutTemporel === 'a_venir' || statutTemporel === 'perimee') metadata -= 12

      // Bonus de référence exacte : paragraphe en tête de chunk, ou numéro
      // cité en début de ligne dans le contenu (« 1.4.2 Demande de… »).
      let bonusReference = 0
      if (refsExplicites.length > 0) {
        const parag = chunk.paragraphe || ''
        if (refsExplicites.some(ref => parag === ref || parag.startsWith(`${ref}.`))) {
          bonusReference = 18
        } else {
          const contenuNorm = normaliserPourRecherche(chunk.contenu)
          if (refsExplicites.some(ref => {
            const re = new RegExp(`(?:^|\\s)${ref.replace(/\./g, '\\.')}(?:\\.\\d|\\s|$)`)
            return re.test(contenuNorm)
          })) bonusReference = 10
        }
      }
      metadata += bonusDocument + bonusReference

      const texteStats = `${chunk.titre} ${chunk.contenu} ${doc.resume || ''} ${(doc.mots_cles || []).join(' ')}`
      // Sans requête, inutile de tokeniser/trigramer tout le corpus : un
      // placeholder de stats suffit (classement par métadonnées seules).
      const stats = requeteNormalisee.length > 0
        ? obtenirStatsChunk(chunk, texteStats)
        : {
            tokens: [] as string[],
            tf: new Map<string, number>(),
            tokenSet: new Set<string>(),
            trigrammes: new Set<string>(),
            longueur: 1,
            texteNormalise: '',
          }
      bases.push({ doc, chunk, domaineMatch, srcPriorite, metadata, stats })
    }
  }

  if (bases.length === 0) return []

  const ctx = construireContexteBM25(bases.map(b => b.stats), reqTokens)

  const candidats: CandidatExtrait[] = bases.map((b) => {
    let lexical = 0
    let semantique = 0
    let boost = 0
    if (requeteNormalisee.length > 0) {
      lexical = normaliserBM25(scoreBM25(reqTokens, b.stats, ctx))
      semantique = scoreSemantiqueLocal(reqTrigrammes, b.stats)
      boost = calculerBoosts(
        requeteNormalisee,
        b.stats,
        `${b.chunk.reference} ${b.chunk.titre} ${b.chunk.section || ''} ${b.chunk.paragraphe || ''}`,
        reqTokens,
      )
    }
    const total = b.metadata + lexical * 15 + semantique * 8 + boost
    const scores: ScoresPertinence = {
      lexical,
      semantique,
      boost,
      metadata: b.metadata,
      total,
    }
    return {
      chunkId: b.chunk.chunkId,
      score: total,
      tokens: b.stats.tokenSet,
      stats: b.stats,
      cite: {
        document_id: b.doc.id,
        document_nom: b.doc.nom,
        reference_base: b.doc.reference_base || '',
        version: b.doc.version,
        statut: b.doc.etat,
        reference: b.chunk.reference,
        titre: b.chunk.titre,
        contenu: b.chunk.contenu,
        domaine: b.domaineMatch || b.chunk.domaines[0] || '',
        priorite: b.srcPriorite,
        type_entite_cible: b.chunk.typeEntiteCible,
        seuil_numerique: b.chunk.seuilNumerique,
        page: b.chunk.page,
        paragraphe: b.chunk.paragraphe,
        section: b.chunk.section,
        chunk_id: b.chunk.chunkId,
        offset_debut: b.chunk.offsetDebut,
        offset_fin: b.chunk.offsetFin,
        source_extrait: b.chunk.source,
        score: total,
        scores,
        ...(b.chunk.applicable_du ? { applicable_du: b.chunk.applicable_du } : {}),
        ...(b.chunk.applicable_au ? { applicable_au: b.chunk.applicable_au } : {}),
        ...(b.chunk.libelle_applicabilite ? { libelle_applicabilite: b.chunk.libelle_applicabilite } : {}),
        ...(b.chunk.applicable_du || b.chunk.applicable_au
          ? {
              statut_temporal: statutTemporalFenetre(
                { applicable_du: b.chunk.applicable_du, applicable_au: b.chunk.applicable_au },
                dateReference,
              ),
              date_reference: dateReference,
            }
          : {}),
      },
    }
  })

  candidats.sort((a, b) => b.score - a.score)
  return candidats
}

/**
 * Sélection finale : déduplication, diversité (Jaccard > 0.85), budget
 * maxChunks + maxChars. Les contenus sont tronqués pour respecter le budget.
 */
export function finaliserSelectionExtraits(
  candidatsInput: CandidatExtrait[],
  maxChunks: number = 8,
  maxChars: number = 6000,
): ExtraitCite[] {
  const candidats = [...candidatsInput].sort((a, b) => b.score - a.score)
  const retenus: ExtraitCite[] = []
  const selectionnes: Array<{ tokens: Set<string> }> = []
  const vus = new Set<string>()
  let total = 0

  for (const c of candidats) {
    if (retenus.length >= maxChunks) break
    const cle = `${c.cite.reference}||${c.cite.titre}||${c.cite.contenu.substring(0, 80)}`
    if (vus.has(cle)) continue
    if (selectionnes.some(s => similariteJaccard(c.tokens, s.tokens) > 0.85)) continue
    const budget = maxChars - total
    if (budget <= 0) break
    vus.add(cle)
    const contenu = c.cite.contenu.length > budget ? c.cite.contenu.substring(0, budget) : c.cite.contenu
    total += contenu.length
    retenus.push({ ...c.cite, contenu })
    selectionnes.push({ tokens: c.tokens })
  }

  return retenus
}

// ────────────────────────────────────────────────────────────
// Récupération
// ────────────────────────────────────────────────────────────

export function recupererExtraitsAvecDocs(docsInput: KitDocument[], params: RecuperationParams = {}): ExtraitCite[] {
  const {
    maxChunks = 8,
    maxChars = 6000,
  } = params
  const candidats = classerCandidatsAvecDocs(docsInput, params)
  return finaliserSelectionExtraits(candidats, maxChunks, maxChars)
}

// ────────────────────────────────────────────────────────────
// Formatage du contexte injectable dans les prompts
// ────────────────────────────────────────────────────────────

export function formaterContexteReglementaire(extraits: ExtraitCite[]): string {
  if (extraits.length === 0) {
    return [
      '## RÉFÉRENCES RÉGLEMENTAIRES DU KIT INSPECTEUR',
      '',
      'Aucun document du Kit Inspecteur ne couvre ce sujet.',
      'RÈGLE ANTI-FABRICATION :',
      '- Ne fabrique AUCUNE référence précise (§, chapitre, numéro de paragraphe).',
      '- Reste sur les référentiels généraux OACI/ANACIM (RAS 14, Doc 9157, Doc 9859, Doc 9981) sans inventer de numéros,',
      '  ou précise « exigence à vérifier dans le référentiel applicable ».',
    ].join('\n')
  }

  const lignes = extraits.map((e, i) => {
    const fenetre = { applicable_du: e.applicable_du, applicable_au: e.applicable_au }
    const aFenetre = !!(e.applicable_du || e.applicable_au)
    const dateRef = e.date_reference || dateAujourdhuiIso()
    const statutTemporal = e.statut_temporal
      || (aFenetre ? statutTemporalFenetre(fenetre, dateRef) : 'inconnu')
    const mentionTemporal = aFenetre
      ? libelleStatutTemporal(fenetre, dateRef)
      : ''
    const localisation = [
      e.section ? `Section : ${e.section}` : '',
      e.paragraphe ? `§ ${e.paragraphe}` : '',
      e.page ? `page ${e.page}` : '',
      mentionTemporal ? `Applicabilité : ${mentionTemporal}` : '',
    ].filter(Boolean).join(', ')
    const source = `[${i + 1}] ${e.reference} — « ${e.titre} » (${e.reference_base || e.document_nom}, v${e.version}, ${e.statut})${localisation ? ` — ${localisation}` : ''}`
    const alerte = statutTemporal === 'a_venir' || statutTemporal === 'perimee'
      ? `⚠ DISPOSITION NON APPLICABLE AU ${formaterDateFr(dateRef)} — ${libelleStatutTemporal(fenetre, dateRef)}`
      : ''
    const corps = e.contenu.length > 900 ? `${e.contenu.substring(0, 900)}…` : e.contenu
    return `${source}${alerte ? `\n> ${alerte}` : ''}\n> ${corps}`
  })

  return [
    '## RÉFÉRENCES RÉGLEMENTAIRES DU KIT INSPECTEUR',
    'Fonde chaque constat ou recommandation sur les extraits suivants. Cite la référence exacte (ex : « RAS 14 I §3.1.2 ») à l\'appui de chaque point.',
    '',
    lignes.join('\n\n'),
    '',
    'RÈGLE ANTI-FABRICATION :',
    '- Ne cite JAMAIS une référence (§, chapitre, paragraphe) absente des extraits ci-dessus.',
    '- Recopie le numéro de paragraphe tel quel, sans le modifier.',
    '- Si un point n\'est couvert par aucun extrait, reste général et indique « exigence à vérifier dans le référentiel applicable ».',
  ].join('\n')
}

export function construireContexteAvecDocs(docs: KitDocument[], params: RecuperationParams): string {
  return formaterContexteReglementaire(recupererExtraitsAvecDocs(docs, params))
}

// ────────────────────────────────────────────────────────────
// Génération déterministe d'extraits citables depuis les chapitres
// détectés à l'extraction (sans LLM : rapide, hors-ligne, fiable).
// Comble le trou : analyzeDocument ne persistait jamais ses extraits et
// l'enrichissement IA lisait un résumé souvent vide — ici on cite le texte
// réellement extrait. Ne touche jamais aux extraits existants (manuels).
// ────────────────────────────────────────────────────────────

/**
 * Vrai si les extraits d'un document sont absents ou manifestement trop
 * pauvres au regard de la taille réelle du texte (ex. RAS 14 Vol. I : 795 000
 * caractères pour 1 seul extrait générique → RAG quasi aveugle sur ce document).
 * Ne demande la régénération que si les extraits existants sont eux-mêmes
 * génériques/auto-générés, afin de préserver les extraits manuels.
 */
export function besoinRegenererExtraits(
  doc: Pick<KitDocument, 'contenu_complet' | 'extraits'> & { extraits_empreinte?: string },
): boolean {
  const texte = doc.contenu_complet || ''
  const texteLen = texte.trim().length
  if (texteLen < 200) return false
  // Le texte a changé depuis la génération des extraits : ils sont périmés,
  // même s'il y en a déjà assez (Phase 0 — empreintes d'ingestion).
  if (doc.extraits_empreinte && doc.extraits_empreinte !== empreinteContenu(texte)) return true
  const extraits = doc.extraits || []
  if (extraits.length === 0) return true
  const attendus = Math.min(10, Math.max(1, Math.ceil(texteLen / 80000)))
  if (extraits.length >= attendus) return false
  return extraits.every(e => {
    const ref = e.reference || ''
    const resume = e.contenu_resume || ''
    const generique = /\[à préciser\]/i.test(ref)
      || /RAS 14 I §\s*$/.test(ref)
      || (/^Document .* couvrant/i.test(resume) && resume.length <= 160)
    return generique
  })
}

export function extraitsDepuisChapitres(
  doc: Pick<KitDocument, 'id' | 'nom' | 'domaines'> & { reference_base?: string },
  chapitres: Array<{
    titre: string
    contenu: string
    applicable_du?: string
    applicable_au?: string
    libelle_applicabilite?: string
  }>,
  max = 10,
): KitDocExtrait[] {
  const refBase = (doc.reference_base || doc.nom || '').trim() || 'Référence à préciser'
  const domaines = (doc.domaines || []).filter(Boolean)
  const extraits: KitDocExtrait[] = []
  for (const ch of chapitres || []) {
    if (extraits.length >= max) break
    const contenu = (ch.contenu || '').trim()
    if (contenu.length < 50) continue
    const titre = (ch.titre || '').trim() || 'Section du document'
    extraits.push({
      reference: `${refBase} — ${titre}`.substring(0, 160),
      titre,
      contenu_resume: contenu.substring(0, 400),
      statut: 'ACTIF',
      domaines: domaines.length > 0 ? domaines : ['AGA'],
      type_entite_cible: 'tous',
      source_document_id: doc.id,
      detecte_le: new Date().toISOString().substring(0, 10),
      ...(ch.applicable_du ? { applicable_du: ch.applicable_du } : {}),
      ...(ch.applicable_au ? { applicable_au: ch.applicable_au } : {}),
      ...(ch.libelle_applicabilite ? { libelle_applicabilite: ch.libelle_applicabilite } : {}),
    })
  }
  return extraits
}

// Conservé pour compatibilité d'import éventuel (ancien helper interne).
export function _tokensPourTests(texte: string): string[] {
  return retirerDiacritiques(texte.toLowerCase()).split(/[^a-z0-9]+/).filter(w => w.length > 2)
}

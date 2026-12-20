// lib/ia/knowledge/scoring.ts
// Scoring hybride local pour le RAG :
//  - lexical BM25 (tf-idf avec normalisation longueur) ;
//  - similarité sémantique locale par trigrammes de caractères (robuste aux
//    variantes morphologiques/typos, sans appel réseau) ;
//  - bonus exacts (phrase exacte, référence réglementaire, nombres).
// Les statistiques par chunk sont mises en cache (WeakMap) : aucun recalcul
// lorsque le même objet chunk est réutilisé (cache documentaire du chunker).

import { retirerDiacritiques } from '@/lib/domaines'

export interface StatistiquesChunk {
  tokens: string[]
  tf: Map<string, number>
  tokenSet: Set<string>
  trigrammes: Set<string>
  longueur: number
  texteNormalise: string
}

export interface ScoresPertinence {
  lexical: number
  semantique: number
  boost: number
  metadata: number
  total: number
  embedding?: number
}

const cacheStats = new WeakMap<object, StatistiquesChunk>()

export function normaliserPourRecherche(texte: string): string {
  return retirerDiacritiques((texte || '').toLowerCase())
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokensRecherche(texte: string): string[] {
  return normaliserPourRecherche(texte)
    .split(/[^a-z0-9]+/)
    .filter(w => w.length > 2)
}

export function trigrammesDe(texte: string): Set<string> {
  const t = normaliserPourRecherche(texte)
  const set = new Set<string>()
  if (t.length < 3) {
    if (t) set.add(t)
    return set
  }
  for (let i = 0; i <= t.length - 3; i++) {
    const tri = t.slice(i, i + 3)
    if (tri.trim().length > 0) set.add(tri)
  }
  return set
}

export function similariteTrigrammes(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let communs = 0
  const [petit, grand] = a.size <= b.size ? [a, b] : [b, a]
  for (const t of petit) if (grand.has(t)) communs++
  return communs / Math.sqrt(a.size * b.size)
}

export function similariteJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0
  let communs = 0
  const [petit, grand] = a.size <= b.size ? [a, b] : [b, a]
  for (const t of petit) if (grand.has(t)) communs++
  return communs / (a.size + b.size - communs)
}

/** Calcule (et met en cache) les statistiques textuelles d'un chunk. */
export function obtenirStatsChunk(objetCache: object, texte: string): StatistiquesChunk {
  const enCache = cacheStats.get(objetCache)
  if (enCache) return enCache
  const texteNormalise = normaliserPourRecherche(texte)
  const tokens = tokensRecherche(texte)
  const tf = new Map<string, number>()
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1)
  const stats: StatistiquesChunk = {
    tokens,
    tf,
    tokenSet: new Set(tf.keys()),
    trigrammes: trigrammesDe(texte),
    longueur: Math.max(1, tokens.length),
    texteNormalise,
  }
  cacheStats.set(objetCache, stats)
  return stats
}

export interface ContexteBM25 {
  df: Map<string, number>
  nbChunks: number
  longueurMoyenne: number
}

/** Construit les statistiques IDF sur l'ensemble des chunks candidats. */
export function construireContexteBM25(statsChunks: StatistiquesChunk[], tokensRequete: string[]): ContexteBM25 {
  const uniques = [...new Set(tokensRequete)]
  const df = new Map<string, number>()
  let totalLongueur = 0
  for (const s of statsChunks) {
    totalLongueur += s.longueur
    for (const t of uniques) {
      if (s.tokenSet.has(t)) df.set(t, (df.get(t) || 0) + 1)
    }
  }
  return {
    df,
    nbChunks: Math.max(1, statsChunks.length),
    longueurMoyenne: statsChunks.length > 0 ? totalLongueur / statsChunks.length : 1,
  }
}

/** Score BM25 brut pour une requête tokenisée. */
export function scoreBM25(
  tokensRequete: string[],
  stats: StatistiquesChunk,
  ctx: ContexteBM25,
  k1 = 1.2,
  b = 0.75,
): number {
  if (tokensRequete.length === 0) return 0
  const uniques = [...new Set(tokensRequete)]
  let score = 0
  for (const t of uniques) {
    const tf = stats.tf.get(t) || 0
    if (tf === 0) continue
    const df = ctx.df.get(t) || 0
    const idf = Math.log(1 + (ctx.nbChunks - df + 0.5) / (df + 0.5))
    const denominateur = tf + k1 * (1 - b + b * (stats.longueur / Math.max(1, ctx.longueurMoyenne)))
    score += idf * ((tf * (k1 + 1)) / denominateur)
  }
  return score
}

/** Normalise un score BM25 positif dans [0, 1[ via une saturation douce. */
export function normaliserBM25(scoreBrut: number): number {
  if (scoreBrut <= 0) return 0
  return Math.min(1, scoreBrut / (scoreBrut + 2))
}

/** Bonus exacts : phrase, référence, nombres présents dans la requête. */
export function calculerBoosts(
  requeteNormalisee: string,
  stats: StatistiquesChunk,
  referenceEtTitre: string,
  tokensRequetePrecalcules?: string[],
): number {
  let boost = 0
  const refNorm = normaliserPourRecherche(referenceEtTitre)
  if (requeteNormalisee.length >= 4 && stats.texteNormalise.includes(requeteNormalisee)) {
    boost += 6
  }
  if (/(?:ras|annexe|section|chapitre|article|§|\bpage\b)/i.test(requeteNormalisee)) {
    const morceaux = requeteNormalisee.match(/(?:ras\s*\d+[\w.\-]*|annexe\s*\d+|\d+(?:\.\d+){1,4}|§\s*\d+(?:\.\d+)*)/g) || []
    for (const m of morceaux) {
      const propre = m.replace(/\s+/g, ' ').trim()
      if (propre.length >= 3 && refNorm.includes(propre)) boost += 3
    }
  }
  const nombres = requeteNormalisee.match(/\b\d+(?:[.,]\d+)?\b/g) || []
  for (const n of new Set(nombres)) {
    if (n.length >= 2 && stats.texteNormalise.includes(n)) boost += 1.5
  }
  // Bonus de couverture : proportion de tokens de la requête présents.
  const tokensReq = tokensRequetePrecalcules ?? tokensRecherche(requeteNormalisee)
  if (tokensReq.length > 0) {
    const uniques = new Set(tokensReq)
    let hits = 0
    for (const t of uniques) if (stats.tokenSet.has(t)) hits++
    boost += (hits / uniques.size) * 2
  }
  return boost
}

export function scoreSemantiqueLocal(requeteTrigrammes: Set<string>, stats: StatistiquesChunk): number {
  return similariteTrigrammes(requeteTrigrammes, stats.trigrammes)
}

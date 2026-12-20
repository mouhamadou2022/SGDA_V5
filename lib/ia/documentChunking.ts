// lib/ia/documentChunking.ts
// Découpage des documents longs en lots qui tiennent dans la fenêtre du modèle.
//
// Problème corrigé : plusieurs agents ne lisaient que le DÉBUT d'un document
// (`texte.substring(0, N)`), donc toute exigence située après les N premiers
// caractères était ignorée (réponses/synthèses/checklists incomplètes).
//
// Principe : on découpe TOUT le texte en lots (respectant les paragraphes et
// les phrases), puis :
//  - soit on sélectionne les lots les plus pertinents pour la question ;
//  - soit on parcourt tous les lots (map) avant de fusionner (reduce).
// Aucune fonction ici ne fait d'appel réseau : module pur, testable.

export interface LotDocument {
  /** Position du lot dans le document (0-based). */
  index: number
  texte: string
  /** Offset de début dans le texte source. */
  debut: number
  /** Offset de fin (exclu) dans le texte source. */
  fin: number
}

/** Taille minimale d'un lot : évite une avalanche de micro-lots. */
const TAILLE_MIN_LOT = 500

/** Séparateurs préférés, du plus structurant au plus fin. */
const SEPARATEURS = ['\n\n', '\n', '. ', ' ']

/**
 * Découpe un texte en lots d'au plus `maxChars` caractères.
 * La coupe se fait de préférence sur un paragraphe / une phrase / un mot,
 * jamais au milieu d'un mot quand un séparateur existe dans la seconde moitié
 * du lot. Les offsets permettent de reconstituer l'ordre du document.
 */
export function decouperEnLots(texte: string, maxChars = 12000): LotDocument[] {
  const source = (texte || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!source.trim()) return []

  const taille = Math.max(TAILLE_MIN_LOT, Math.floor(maxChars))
  const lots: LotDocument[] = []
  let debut = 0

  while (debut < source.length) {
    let fin = Math.min(source.length, debut + taille)

    if (fin < source.length) {
      const fenetre = source.slice(debut, fin)
      const seuil = Math.floor(taille * 0.5)
      let coupe = -1
      for (const sep of SEPARATEURS) {
        const pos = fenetre.lastIndexOf(sep)
        if (pos >= seuil) {
          coupe = pos + sep.length
          break
        }
      }
      if (coupe > 0) fin = debut + coupe
    }

    const morceau = source.slice(debut, fin)
    if (morceau.trim()) {
      lots.push({ index: lots.length, texte: morceau, debut, fin })
    }
    // Garde-fou : ne jamais boucler sur place.
    debut = fin > debut ? fin : debut + taille
  }

  return lots
}

/** Normalise pour la recherche : minuscules, sans accents. */
export function normaliserTexte(texte: string): string {
  return (texte || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

const MOTS_VIDES = new Set([
  'avec', 'dans', 'pour', 'cette', 'ces', 'les', 'des', 'une', 'aux', 'que',
  'qui', 'quoi', 'dont', 'est', 'sont', 'sur', 'par', 'pas', 'plus', 'tout',
  'tous', 'toute', 'toutes', 'document', 'documents', 'fichier', 'analyse',
  'analyser', 'peux', 'peut', 'faire', 'donne', 'donner', 'resume', 'synthese',
  'selon', 'quel', 'quelle', 'quels', 'quelles', 'comment', 'pourquoi',
])

/** Mots significatifs d'une requête (>= 4 lettres, hors mots vides). */
export function motsClesRequete(requete: string): string[] {
  const mots = normaliserTexte(requete)
    .split(/[^a-z0-9]+/)
    .filter(m => m.length >= 4 && !MOTS_VIDES.has(m))
  return [...new Set(mots)]
}

/**
 * Vrai si la demande porte sur le document dans son ensemble (synthèse,
 * résumé, analyse complète…) : dans ce cas il faut parcourir tous les lots,
 * pas seulement les plus « pertinents ».
 */
export function estDemandeDocumentEntier(question: string): boolean {
  const q = normaliserTexte(question)
  const marqueurs = [
    'tout le document', 'tous les documents', 'document entier', 'documents entiers',
    'en entier', 'integral', 'integralement', 'de bout en bout',
    'synthese', 'synthetiser', 'resume', 'resumer', 'resume moi', 'resume-moi',
    'analyse complete', 'analyse globale', 'analyse du document', 'analyse des documents',
    'analyse ce document', 'analyse le document', 'analyse les documents',
    'analyser le document', 'analyser ce document', 'analyser les documents',
    'analyser les pieces', 'analyser ces documents', 'analyser cette piece',
    'analyser ce fichier', 'analyse les pieces', 'analyse cette piece',
    'analyse l ensemble', "l'ensemble du document", 'ensemble du document',
    'globalement', 'de maniere globale', 'vue d ensemble',
    'que dit ce document', 'que dit le document', 'que dit cette piece',
    'que dit ce fichier', 'de quoi parle ce document', 'de quoi parle le document',
    'de quoi parle cette piece', 'de quoi parle la piece', 'de quoi parle ce fichier',
    'contenu du document', 'contenu de la piece', 'contenu du fichier',
    'points cles du document', 'points cles de ce document', 'idees cles',
    'lecture complete', 'lis tout', 'lire tout', 'parcours le document', 'parcourir le document',
  ]
  return marqueurs.some(m => q.includes(m))
}

export interface SelectionLots {
  texte: string
  lotsLus: number
  lotsTotal: number
  /** Tous les lots sont présents dans `texte`. */
  complet: boolean
}

/**
 * Sélectionne, dans TOUT le document, les lots les plus pertinents pour la
 * requête, jusqu'à `budgetChars`. Les lots retenus sont remis dans l'ordre du
 * document. Si la requête ne correspond à aucun lot, on échantillonne des lots
 * répartis sur l'ensemble du document (jamais uniquement le début).
 */
export function selectionnerLotsPertinents(
  lots: LotDocument[],
  requete: string,
  budgetChars = 12000,
): SelectionLots {
  if (lots.length === 0) return { texte: '', lotsLus: 0, lotsTotal: 0, complet: true }

  const budget = Math.max(1000, Math.floor(budgetChars))
  const totalDocument = lots.reduce((s, l) => s + l.texte.length, 0)
  if (totalDocument <= budget) {
    return {
      texte: lots.map(l => l.texte).join(''),
      lotsLus: lots.length,
      lotsTotal: lots.length,
      complet: true,
    }
  }

  const mots = motsClesRequete(requete)
  const nbLots = lots.length
  const lotsNormalises = lots.map(lot => normaliserTexte(lot.texte))
  const tailles = lots.map(lot => Math.max(1, lot.texte.length))
  const tailleMoyenne = Math.max(1, tailles.reduce((s, t) => s + t, 0) / nbLots)

  // Fréquence documentaire de chaque mot-clé (pondération IDF) : un terme rare
  // dans le document (ex. « RESA », « 18R ») distingue mieux un passage qu'un
  // mot fréquent (« piste », « délai »).
  const freqDoc = new Map<string, number>()
  for (const mot of mots) {
    let n = 0
    for (const bas of lotsNormalises) if (bas.includes(mot)) n++
    freqDoc.set(mot, n)
  }

  // Score BM25 simplifié (saturation de la fréquence + normalisation par la
  // longueur du lot) : un lot long ne gagne plus artificiellement par répétition.
  const K1 = 1.2
  const B = 0.75
  const scores = lots.map((lot, i) => {
    const bas = lotsNormalises[i]
    let score = 0
    let distincts = 0
    for (const mot of mots) {
      let tf = 0
      let pos = bas.indexOf(mot)
      while (pos !== -1) {
        tf++
        pos = bas.indexOf(mot, pos + mot.length)
      }
      if (tf === 0) continue
      distincts++
      const df = freqDoc.get(mot) ?? 0
      const idf = Math.log(1 + (nbLots - df + 0.5) / (df + 0.5))
      const denom = tf + K1 * (1 - B + B * (tailles[i] / tailleMoyenne))
      score += idf * ((tf * (K1 + 1)) / denom)
    }
    // Bonus de couverture : un lot qui répond à plusieurs mots distincts de la
    // question est plus pertinent qu'un lot qui répète un seul mot.
    if (distincts > 1) score *= 1 + 0.15 * (distincts - 1)
    return { lot, score }
  })

  const retenus = new Set<number>()
  const renduLongueur = (idx: number) => `[... partie ${idx + 1}/${nbLots} du document ...]\n`.length + lots[idx].texte.length
  let total = 0
  const ajouter = (idx: number): boolean => {
    if (retenus.has(idx)) return true
    if (total + renduLongueur(idx) > budget) return false
    retenus.add(idx)
    total += renduLongueur(idx)
    return true
  }
  const meilleurScore = scores.reduce((max, s) => Math.max(max, s.score), 0)

  if (meilleurScore > 0) {
    const classes = [...scores].sort((a, b2) => b2.score - a.score || a.lot.index - b2.lot.index)
    for (const { lot, score } of classes) {
      if (total >= budget) break
      if (score === 0) break
      if (!ajouter(lot.index)) {
        // Le meilleur passage dépasse à lui seul le budget : on le garde
        // quand même (il sera tronqué au budget ci-dessous) plutôt que de
        // renvoyer un contexte vide.
        if (retenus.size === 0) {
          retenus.add(lot.index)
          total += renduLongueur(lot.index)
        }
        break
      }
    }
    // Remplit le budget restant avec les lots voisins des passages retenus
    // (contexte autour de l'extrait pertinent), sans jamais évincer le meilleur.
    for (const idx of [...retenus].sort((a, b2) => a - b2)) {
      for (const voisin of [idx - 1, idx + 1]) {
        if (voisin < 0 || voisin >= nbLots) continue
        if (total >= budget) break
        ajouter(voisin)
      }
    }
  } else {
    // Aucun mot-clé trouvé : échantillonner des lots répartis sur TOUT le
    // document (début, milieu, fin), jamais uniquement le début.
    const tailleMoyenne = Math.max(1, Math.round(totalDocument / lots.length))
    const nbMax = Math.max(1, Math.ceil(budget / tailleMoyenne))
    if (nbMax >= lots.length) {
      lots.forEach(l => retenus.add(l.index))
    } else {
      for (let k = 0; k < nbMax; k++) {
        const idx = nbMax === 1 ? 0 : Math.round((k * (lots.length - 1)) / (nbMax - 1))
        retenus.add(lots[idx].index)
      }
    }
    total = [...retenus].reduce((s, i) => s + lots[i].texte.length, 0)
  }

  const choisis = lots
    .filter(l => retenus.has(l.index))
    .sort((a, b) => a.index - b.index)

  let texte = choisis
    .map(l => `[... partie ${l.index + 1}/${lots.length} du document ...]\n${l.texte}`)
    .join('\n\n')

  if (texte.length > budget) {
    texte = texte.slice(0, budget) + '\n[… fin de l’extrait sélectionné …]'
  }

  return {
    texte,
    lotsLus: choisis.length,
    lotsTotal: lots.length,
    complet: choisis.length === lots.length,
  }
}

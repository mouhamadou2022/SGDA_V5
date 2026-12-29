// lib/temporaliteReglementaire.ts
// Moteur générique de temporalité réglementaire (Phase 1 — applicable à tout
// amendement / tout référentiel, pas seulement au RAS 14 Amdt 8).
//
// Principe : un règlement peut contenir plusieurs versions d'une même
// disposition, chacune bornée par une période d'applicabilité :
//   - étiquette de chapitre/section : « (Applicable jusqu'au 20 novembre 2030) »
//     ou « Applicable à compter du 21 novembre 2030 » ;
//   - clause en tête de paragraphe : « 3.12.9 Jusqu'au 20 novembre 2030, … » ;
//   - libellé entre crochets : « [Applicable jusqu'au 27 novembre 2024] » ;
//   - plage explicite : « Applicable du 1er janvier 2024 au 31 décembre 2025 ».
//
// Le moteur ne connaît AUCUN numéro d'amendement ni aucun numéro de chapitre :
// il lit les dates et les rattache aux entêtes / lignes rencontrées. Les
// consommateurs (découpage en chapitres, chunking, RAG) décident ensuite de la
// version applicable à une date de référence donnée.
//
// Module pur, sans réseau, sans dépendance lourde. Les regex sont compilées
// une seule fois (performance sur les gros textes type RAS 14 Vol. I).

import { retirerDiacritiques } from '@/lib/domaines'

export type StatutTemporal = 'en_vigueur' | 'a_venir' | 'perimee' | 'inconnu'

export interface FenetreApplicabilite {
  /** Date de début d'application incluse (AAAA-MM-JJ). */
  applicable_du?: string
  /** Date de fin d'application incluse (AAAA-MM-JJ). */
  applicable_au?: string
  /** Libellé source tel qu'il figure dans le document. */
  libelle_applicabilite?: string
}

export interface FenetreTemporelleEtendue extends FenetreApplicabilite {
  /** Niveau de l'entête qui a porté la fenêtre (1 = chapitre, 2 = section, …). */
  niveau?: number
}

export type TypeEnteteReglementaire =
  | 'chapitre'
  | 'section'
  | 'titre'
  | 'article'
  | 'annexe'
  | 'appendice'
  | 'supplement'

export interface EnteteReglementaire {
  type: TypeEnteteReglementaire
  /** Numéro de base (chiffres arabes pour un chapitre en chiffres romains). */
  numero: string
  /** Suffixe de version éventuel : BIS, TER, QUATER… */
  suffixe?: string
  /** Identifiant complet (ex. « 4 BIS », « 19.A »). */
  identifiant: string
  /** Libellé du titre après le numéro (peut être vide). */
  titre: string
  /** Ligne normalisée (corrige les fautes OCR courantes sur le mot-clé). */
  ligneNormalisee: string
  /** Niveau hiérarchique grossier (1 = chapitre/annexe, 2 = section). */
  niveau: number
}

export interface TitreNumerote {
  identifiant: string
  niveau: number
  ligneNormalisee: string
}

const MOIS_FR: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
}

const MOIS_EN: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
}

const NOM_MOIS_FR = [
  '', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
]

function sansAccentsMinuscule(texte: string): string {
  return retirerDiacritiques((texte || '').toLowerCase())
    .replace(/[’‘`]/g, "'")
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function isoValide(annee: number, mois: number, jour: number): string | null {
  if (!Number.isFinite(annee) || !Number.isFinite(mois) || !Number.isFinite(jour)) return null
  if (annee < 1900 || annee > 2200 || mois < 1 || mois > 12 || jour < 1 || jour > 31) return null
  const d = new Date(Date.UTC(annee, mois - 1, jour))
  if (d.getUTCFullYear() !== annee || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour) return null
  return `${annee}-${pad2(mois)}-${pad2(jour)}`
}

/**
 * Convertit une date réglementaire en AAAA-MM-JJ.
 * Accepte : « 21 novembre 2030 », « 1er janvier 2020 », « 28 November 2024 »,
 * « 2024-11-27 », « 27/11/2024 ».
 */
export function parserDateReglementaire(texte: string): string | null {
  const brut = (texte || '').replace(/[\u00a0\u202f]/g, ' ').trim()
  if (!brut) return null

  let m = brut.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (m) return isoValide(Number(m[1]), Number(m[2]), Number(m[3]))

  m = brut.match(/\b(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{2,4})\b/)
  if (m) {
    const annee = Number(m[3]) < 100 ? Number(m[3]) + 2000 : Number(m[3])
    return isoValide(annee, Number(m[2]), Number(m[1]))
  }

  // Jour + mois (français ou anglais, accents tolérés) + année.
  m = brut.match(/\b(\d{1,2})(?:er)?\s+([A-Za-zÀ-ÿ]+)\.?\s+(\d{4})\b/i)
  if (m) {
    const moisTexte = sansAccentsMinuscule(m[2]).replace(/\./g, '')
    const mois = MOIS_FR[moisTexte] ?? MOIS_EN[moisTexte]
    if (mois) return isoValide(Number(m[3]), mois, Number(m[1]))
  }
  return null
}

/** Date du jour en AAAA-MM-JJ (fuseau local, pas UTC). */
export function dateAujourdhuiIso(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** Normalise une date de référence (Date, ISO ou texte français) en AAAA-MM-JJ. */
export function normaliserDateReference(date?: string | Date | null): string {
  if (date instanceof Date && !Number.isNaN(date.getTime())) return dateAujourdhuiIso(date)
  const brut = typeof date === 'string' ? date.trim() : ''
  if (/^\d{4}-\d{2}-\d{2}/.test(brut)) return brut.slice(0, 10)
  return parserDateReglementaire(brut) || dateAujourdhuiIso()
}

/** Formate une date ISO en français lisible (« 21 novembre 2030 »). */
export function formaterDateFr(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || ''
  const [a, m, j] = iso.split('-').map(Number)
  if (!m || !NOM_MOIS_FR[m]) return iso
  return `${j} ${NOM_MOIS_FR[m]} ${a}`
}

// ── Dates dans les expressions d'applicabilité ─────────────────────────────
const MOIS = '(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|january|february|march|april|may|june|july|august|september|october|november|december)'
const DATE = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\s*[/.\\-]\\s*\\d{1,2}\\s*[/.\\-]\\s*\\d{2,4}|\\d{1,2}(?:er)?\\s+${MOIS}\\.?\\s+\\d{4})`
const APOS = "['’]"

const RE_RANGE = new RegExp(
  `^(?:(?:disposition|dispositions)\\s+)?(?:applicable|valable|en\\s+vigueur|effective)?\\s*(?:(?:du|de)\\s+)(${DATE})\\s+(?:au|jusqu${APOS}?au|à|a|to|-)\\s+(${DATE})$`,
  'i',
)
const RE_RANGE_EN = new RegExp(
  `^(?:applicable\\s+|effective\\s+)?from\\s+(${DATE})\\s+to\\s+(${DATE})$`,
  'i',
)
const RE_START = new RegExp(
  `^(?:(?:disposition|dispositions)\\s+)?(?:applicable|valable|en\\s+vigueur|effective)?\\s*(?:à\\s+compter\\s+du|a\\s+compter\\s+du|à\\s+compter\\s+de|a\\s+compter\\s+de|à\\s+partir\\s+du|a\\s+partir\\s+du|à\\s+partir\\s+de|a\\s+partir\\s+de|dès\\s+le|des\\s+le|effective\\s+from|applicable\\s+from|applicable\\s+le|applicable\\s+au|le)\\s+(${DATE})$`,
  'i',
)
const RE_END = new RegExp(
  `^(?:(?:disposition|dispositions)\\s+)?(?:applicable|valable|en\\s+vigueur|effective)?\\s*(?:jusqu${APOS}?\\s?au|jusqu${APOS}?\\s?à|jusqu${APOS}?\\s?a|au\\s+plus\\s+tard\\s+le|applicable\\s+jusqu${APOS}?\\s?au|valable\\s+jusqu${APOS}?\\s?au|until)\\s+(${DATE})$`,
  'i',
)

const RE_CLAUSE_MOTIF = `(?:(applicable\\s+)?(à\\s+compter\\s+du|a\\s+compter\\s+du|à\\s+partir\\s+du|a\\s+partir\\s+du|dès\\s+le|des\\s+le)\\s+|(?:(applicable\\s+)?(jusqu${APOS}?\\s?au|jusqu${APOS}?\\s?à|jusqu${APOS}?\\s?a)\\s+))(${DATE})\\s*,`

// Clause en début de paragraphe : « 3.12.9 Jusqu'au 20 novembre 2030, … »
const RE_CLAUSE_NUM = new RegExp(
  `^(?:§\\s*)?(\\d+(?:\\.\\d+)*)\\.?\\s+${RE_CLAUSE_MOTIF}`,
  'i',
)
// Clause en début de ligne/paragraphe sans numéro : « Jusqu'au 20 novembre 2030, … »
const RE_CLAUSE_SIMPLE = new RegExp(`^${RE_CLAUSE_MOTIF}`, 'i')

function construireFenetre(
  libelle: string,
  startText?: string | null,
  endText?: string | null,
): FenetreApplicabilite | null {
  const applicable_du = startText ? parserDateReglementaire(startText) || undefined : undefined
  const applicable_au = endText ? parserDateReglementaire(endText) || undefined : undefined
  if (!applicable_du && !applicable_au) return null
  return {
    ...(applicable_du ? { applicable_du } : {}),
    ...(applicable_au ? { applicable_au } : {}),
    libelle_applicabilite: libelle.replace(/\s+/g, ' ').trim().substring(0, 200),
  }
}

function extraireDepuisPhraseComplete(texte: string): FenetreApplicabilite | null {
  const t = texte.replace(/\s+/g, ' ').trim()
  if (!t) return null

  let m = t.match(RE_RANGE)
  if (m) return construireFenetre(t, m[1], m[2])
  m = t.match(RE_RANGE_EN)
  if (m) return construireFenetre(t, m[1], m[2])
  m = t.match(RE_START)
  if (m) return construireFenetre(t, m[1], null)
  m = t.match(RE_END)
  if (m) return construireFenetre(t, null, m[1])

  // Forme abrégée « Applicable du 1er janvier 2024 au 31 décembre 2025 ».
  m = t.match(new RegExp(`^(?:applicable\\s+)?du\\s+(${DATE})\\s+au\\s+(${DATE})$`, 'i'))
  if (m) return construireFenetre(t, m[1], m[2])
  return null
}

/** Vrai si la ligne ressemble à une ligne de sommaire (points de conduite, numéro de page). */
function estLigneSommaire(ligne: string): boolean {
  return /\.{4,}/.test(ligne) || /…{2,}/.test(ligne)
}

export interface AnalyseLigneTemporelle {
  fenetre: FenetreApplicabilite
  /** Toute la ligne est une étiquette d'applicabilité (chapitre/section). */
  etiquette: boolean
  /** Clause d'applicabilité en tête de paragraphe (« Jusqu'au … , … »). */
  clauseDebutParagraphe: boolean
  /** Identifiant du paragraphe si clause en tête (ex. « 3.12.9 »). */
  paragraphe?: string
}

/**
 * Analyse une ligne de texte réglementaire et retourne la fenêtre
 * d'applicabilité qu'elle porte, le cas échéant.
 */
export function analyserLigneTemporelle(ligne: string): AnalyseLigneTemporelle | null {
  const brute = (ligne || '').replace(/[\u00a0\u202f]/g, ' ').trim()
  if (!brute || brute.length > 260) return null
  if (estLigneSommaire(brute)) return null
  if (/Page\s+\d+\s+(?:de|of|sur)\s+\d+/i.test(brute)) return null

  // 1) Épingle de chapitre/section entre crochets/parenthèses ou autonome.
  const sansEncadrement = brute
    .replace(/^[\(\[]\s*/, '')
    .replace(/\s*[\)\]]\s*\.?$/, '')
    .replace(/\.\s*$/, '')
    .trim()
  const phraseEtiquette = extraireDepuisPhraseComplete(sansEncadrement)
  if (phraseEtiquette) {
    return { fenetre: phraseEtiquette, etiquette: true, clauseDebutParagraphe: false }
  }

  // 2) Clause en tête de paragraphe numéroté :
  //    « 3.12.9 Jusqu'au 20 novembre 2030, l'emplacement… »
  const clause = brute.match(RE_CLAUSE_NUM)
  if (clause) {
    const numero = clause[1]
    const motDebut = (clause[3] || clause[5] || '').toLowerCase()
    const estFin = /^jusqu/.test(motDebut)
    const dateTxt = clause[6]
    const finClause = (clause[0] || '').replace(/\s*,\s*$/, '').trim()
    const fenetre = construireFenetre(finClause, estFin ? null : dateTxt, estFin ? dateTxt : null)
    if (fenetre) {
      return {
        fenetre,
        etiquette: false,
        clauseDebutParagraphe: true,
        paragraphe: numero,
      }
    }
  }

  // Clause sans numéro de paragraphe (« Jusqu'au 20 novembre 2030, … »).
  const clauseSimple = brute.match(RE_CLAUSE_SIMPLE)
  if (clauseSimple) {
    const motDebut = (clauseSimple[2] || clauseSimple[4] || '').toLowerCase()
    const estFin = /^jusqu/.test(motDebut)
    const dateTxt = clauseSimple[5]
    const finClause = (clauseSimple[0] || '').replace(/\s*,\s*$/, '').trim()
    const fenetre = construireFenetre(finClause, estFin ? null : dateTxt, estFin ? dateTxt : null)
    if (fenetre) {
      return {
        fenetre,
        etiquette: false,
        clauseDebutParagraphe: true,
      }
    }
  }

  return null
}

/** Extrait la fenêtre d'applicabilité portée par les premières lignes d'un chapitre. */
export function extraireFenetreDepuisLignes(lignes: string[], maxLignes = 6): FenetreApplicabilite | null {
  let examinees = 0
  for (const ligne of lignes || []) {
    const l = (ligne || '').trim()
    if (!l) continue
    if (/^Amendement\s+n\s*°/i.test(l) || /Page\s+\d+\s+(?:de|of|sur)\s+\d+/i.test(l)) continue
    const analyse = analyserLigneTemporelle(l)
    if (analyse?.etiquette) return analyse.fenetre
    examinees++
    // Arrêt dès qu'on atteint un vrai contenu (au-delà de l'entête et de sa suite).
    if (l.length > 160 || /^(Note|§|\d+\.\d+)/i.test(l)) break
    if (examinees > maxLignes) break
  }
  return null
}

/** Fenêtre d'applicabilité d'un chapitre (titre + début du contenu). */
export function detecterFenetreChapitre(titre: string, contenu: string): FenetreApplicabilite | null {
  const lignes = [titre || '', ...(contenu || '').split('\n').slice(0, 8)].filter(Boolean)
  return extraireFenetreDepuisLignes(lignes, 8)
}

/** Statut d'une fenêtre à une date de référence donnée. */
export function statutTemporalFenetre(
  fenetre: Pick<FenetreApplicabilite, 'applicable_du' | 'applicable_au'> | null | undefined,
  dateReference?: string | Date | null,
): StatutTemporal {
  if (!fenetre || (!fenetre.applicable_du && !fenetre.applicable_au)) return 'inconnu'
  const ref = normaliserDateReference(dateReference)
  if (fenetre.applicable_au && ref > fenetre.applicable_au) return 'perimee'
  if (fenetre.applicable_du && ref < fenetre.applicable_du) return 'a_venir'
  return 'en_vigueur'
}

/** Libellé humain du statut temporel (pour les prompts / l'UI). */
export function libelleStatutTemporal(
  fenetre: Pick<FenetreApplicabilite, 'applicable_du' | 'applicable_au'> | null | undefined,
  dateReference?: string | Date | null,
): string {
  const statut = statutTemporalFenetre(fenetre, dateReference)
  if (statut === 'a_venir') {
    return fenetre?.applicable_du
      ? `À venir (applicable à compter du ${formaterDateFr(fenetre.applicable_du)})`
      : 'À venir'
  }
  if (statut === 'perimee') {
    return fenetre?.applicable_au
      ? `Périmée (applicable jusqu'au ${formaterDateFr(fenetre.applicable_au)})`
      : 'Périmée'
  }
  if (statut === 'en_vigueur') {
    if (fenetre?.applicable_du && fenetre?.applicable_au) {
      return `En vigueur (du ${formaterDateFr(fenetre.applicable_du)} au ${formaterDateFr(fenetre.applicable_au)})`
    }
    if (fenetre?.applicable_du) return `En vigueur (depuis le ${formaterDateFr(fenetre.applicable_du)})`
    if (fenetre?.applicable_au) return `En vigueur (jusqu'au ${formaterDateFr(fenetre.applicable_au)})`
    return 'En vigueur'
  }
  return ''
}

/** Fusionne des fenêtres (utile pour regrouper plusieurs marqueurs d'un même bloc). */
export function fusionnerFenetres(
  ...fenetres: Array<FenetreApplicabilite | null | undefined>
): FenetreApplicabilite | null {
  const utile = fenetres.filter(Boolean) as FenetreApplicabilite[]
  if (utile.length === 0) return null
  const du = utile.map(f => f.applicable_du).filter(Boolean).sort()[0]
  const au = utile.map(f => f.applicable_au).filter(Boolean).sort().slice(-1)[0]
  const libelle = utile.map(f => f.libelle_applicabilite).filter(Boolean).join(' ; ')
  if (!du && !au) return null
  return {
    ...(du ? { applicable_du: du } : {}),
    ...(au ? { applicable_au: au } : {}),
    ...(libelle ? { libelle_applicabilite: libelle.substring(0, 200) } : {}),
  }
}

// ── Entêtes réglementaires (tolérance OCR + suffixes de version) ───────────
const ROMAIN_MAP: Record<string, string> = {
  I: '1', II: '2', III: '3', IV: '4', V: '5', VI: '6', VII: '7', VIII: '8', IX: '9', X: '10',
  XI: '11', XII: '12', XIII: '13', XIV: '14', XV: '15', XVI: '16', XVII: '17', XVIII: '18', XIX: '19', XX: '20',
}

function distanceLevenshtein(a: string, b: string): number {
  const s = a || ''
  const t = b || ''
  if (s === t) return 0
  if (!s.length) return t.length
  if (!t.length) return s.length
  const prev = new Array<number>(t.length + 1)
  const cur = new Array<number>(t.length + 1)
  for (let j = 0; j <= t.length; j++) prev[j] = j
  for (let i = 1; i <= s.length; i++) {
    cur[0] = i
    for (let j = 1; j <= t.length; j++) {
      const cout = s[i - 1] === t[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cout)
    }
    for (let j = 0; j <= t.length; j++) prev[j] = cur[j]
  }
  return prev[t.length]
}

const CLES_ENTETES: Array<{ type: TypeEnteteReglementaire; cles: string[]; tolerance: number }> = [
  { type: 'chapitre', cles: ['CHAPITRE', 'CHAPTER'], tolerance: 2 },
  { type: 'section', cles: ['SECTION'], tolerance: 1 },
  { type: 'titre', cles: ['TITRE', 'TITLE'], tolerance: 1 },
  { type: 'article', cles: ['ARTICLE'], tolerance: 1 },
  { type: 'annexe', cles: ['ANNEXE', 'ANNEX'], tolerance: 1 },
  { type: 'appendice', cles: ['APPENDICE', 'APPENDIX'], tolerance: 2 },
  { type: 'supplement', cles: ['SUPPLEMENT'], tolerance: 2 },
]

function identifierTypeEntete(mot: string): { type: TypeEnteteReglementaire; canonique: string; exact: boolean } | null {
  const norm = sansAccentsMinuscule(mot).toUpperCase().replace(/[^A-Z]/g, '')
  if (!norm || norm.length < 4) return null
  for (const groupe of CLES_ENTETES) {
    for (const cle of groupe.cles) {
      if (norm === cle) return { type: groupe.type, canonique: cle, exact: true }
      const tol = Math.min(groupe.tolerance, Math.max(1, Math.floor(cle.length / 4)))
      // Un mot plus court que la clé de plus de 2 lettres n'est pas retenu.
      if (Math.abs(norm.length - cle.length) <= 2 && distanceLevenshtein(norm, cle) <= tol) {
        return { type: groupe.type, canonique: cle, exact: false }
      }
    }
  }
  return null
}

const RE_NUM_ENTETE = /^([IVXLCDM]+|\d+|[A-Z])(?:\s*(BIS|TER|QUATER|QUINQUIES))?(?=$|[\s.:—–\-)])/i

/**
 * Détecte un entête réglementaire en début de ligne (chapitre, appendice,
 * supplément, section…), avec tolérance aux coquilles OCR (« CHAPTIRE 4 BIS »).
 * Retourne null pour les lignes de sommaire, en-têtes de page, renvois en
 * pleine phrase et lignes sans numéro.
 */
export function detecterEnteteReglementaire(ligne: string): EnteteReglementaire | null {
  const brute = (ligne || '').replace(/[\u00a0\u202f]/g, ' ').replace(/[ \t]+/g, ' ').trim()
  if (!brute || brute.length > 240) return null
  if (estLigneSommaire(brute)) return null
  if (/Page\s+\d+\s+(?:de|of|sur)\s+\d+/i.test(brute)) return null
  if (/^(?:Edit|Édit|Date\s*:|Amendement\s+n\s*°)/i.test(brute)) return null

  const m = brute.match(/^([A-Za-zÀ-ÿŒœ]+)(.*)$/)
  if (!m) return null
  const mot = m[1]
  // Exige une majuscule initiale (évite les « chapitre » en pleine phrase/renvoi).
  if (!/^[A-ZÀ-ÝŒ]/.test(mot)) return null
  const typeInfo = identifierTypeEntete(mot)
  if (!typeInfo) return null

  const reste = m[2] || ''
  // Séparateur obligatoire avant le numéro (espace, éventuellement ponctuation).
  if (!/^\s+/.test(reste)) return null
  const resteTrim = reste.trimStart()
  // Étiquettes de coupe/diagramme (« Section B-B », « Section A-A ») : pas un titre.
  if (typeInfo.type === 'section' && /^[A-Za-z]\s*[-–—]\s*[A-Za-z]\b/.test(resteTrim)) return null
  const numMatch = resteTrim.match(RE_NUM_ENTETE)
  if (!numMatch) return null
  const brutNum = numMatch[1]
  const suffixe = numMatch[2] ? numMatch[2].toUpperCase() : undefined

  // Complément après numéro/suffixe
  const apres = resteTrim.slice(numMatch[0].length)
  const titre = apres.replace(/^[\s.:—–\-)]+/, '').trim()

  // Numéro : romain converti pour chapitres/titres, lettre conservée pour supplément.
  let numero: string
  if (/^[IVXLCDM]+$/i.test(brutNum) && !(typeInfo.type === 'supplement' && brutNum.length === 1)) {
    numero = ROMAIN_MAP[brutNum.toUpperCase()] || brutNum
  } else {
    numero = brutNum.toUpperCase()
 }

  const identifiant = suffixe ? `${numero} ${suffixe}` : numero
  // Normalise uniquement le mot-clé fautif (ex. CHAPTIRE → CHAPITRE), en
  // conservant la casse, les accents et le reste de la ligne.
  const motCanonique = typeInfo.exact
    ? mot
    : /^[a-zà-ÿ]/.test(mot)
      ? typeInfo.canonique.toLowerCase()
      : mot === mot.toUpperCase()
        ? typeInfo.canonique
        : typeInfo.canonique.charAt(0) + typeInfo.canonique.slice(1).toLowerCase()
  const ligneNormalisee = `${motCanonique}${reste}`.replace(/[ \t]+/g, ' ').trim()

  const niveau = typeInfo.type === 'section' || typeInfo.type === 'article' ? 2 : 1
  return {
    type: typeInfo.type,
    numero,
    ...(suffixe ? { suffixe } : {}),
    identifiant,
    titre,
    ligneNormalisee,
    niveau,
  }
}

/**
 * Détecte un titre numéroté (sous-section) :
 *   « 9.7 Assistance en escale » → niveau 2
 *   « 19.A. Méthode ACN-PCN … » → niveau 1 (sous-partie d'annexe/supplément)
 *   « 20. Système autonome … » → niveau 1
 * Ne confond pas les paragraphes (« 3.12.9 Jusqu'au … ») ni les puces de liste.
 */
export function detecterTitreNumerote(ligne: string): TitreNumerote | null {
  const brute = (ligne || '').replace(/[\u00a0\u202f]/g, ' ').replace(/[ \t]+/g, ' ').trim()
  if (!brute || brute.length > 120) return null
  if (estLigneSommaire(brute)) return null
  if (/[.;,:]$/.test(brute)) return null
  if (/Page\s+\d+\s+(?:de|of|sur)\s+\d+/i.test(brute)) return null

  // Sous-partie d'annexe/supplément : « 19.A. Méthode … »
  let m = brute.match(/^(\d+)\.([A-Z])\.?\s+(.+)$/)
  if (m) {
    const suite = m[3].trim()
    if (suite.length >= 3 && /^[A-ZÀ-Ý]/.test(suite) && !/[.;:]/.test(suite)) {
      return { identifiant: `${m[1]}.${m[2]}`, niveau: 1, ligneNormalisee: brute }
    }
  }

  // Section à deux niveaux : « 9.7 Assistance en escale »
  m = brute.match(/^(\d+\.\d+)\s+(.+)$/)
  if (m) {
    const suite = m[2].trim()
    if (suite.length >= 3 && /^[A-ZÀ-Ý]/.test(suite) && !/[.;,:]/.test(suite)) {
      if (/^(?:jusqu|à\s+compter|a\s+compter|applicable)/i.test(suite)) return null
      return { identifiant: m[1], niveau: 2, ligneNormalisee: brute }
    }
  }

  // Section à un niveau : « 20. Système autonome … » (évite les puces de notes)
  m = brute.match(/^(\d+)\.\s+(.+)$/)
  if (m) {
    const suite = m[2].trim()
    if (
      suite.length >= 3 &&
      suite.length <= 90 &&
      /^[A-ZÀ-Ý]/.test(suite) &&
      !/[.;,:]/.test(suite) &&
      !/^(?:Les|Le|La|Un|Une|Il|Elle|Ce|Cette|Ces|Dans|Pour|Lorsque|Aucun|Chaque|Si|En|Au|Aux|Des|Du|De)\b/.test(suite)
    ) {
      return { identifiant: m[1], niveau: 1, ligneNormalisee: brute }
    }
  }
  return null
}

/** Extrait un numéro de chapitre de base (pour le mapping documentaire). */
export function extraireNumeroBaseEntete(titre: string): string | null {
  const entete = detecterEnteteReglementaire(titre)
  if (!entete) return null
  if (['chapitre', 'section', 'titre', 'article'].includes(entete.type)) {
    // Pour un chapitre « 4 BIS », on renvoie le numéro de base « 4 » afin que
    // le mapping par chapitre (RAS 14) continue de couvrir les deux versions.
    return entete.numero
  }
  return null
}

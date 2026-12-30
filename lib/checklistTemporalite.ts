// lib/checklistTemporalite.ts
// Lot 2 — Intégration de la temporalité réglementaire dans les checklists.
//
// Le moteur générique du Lot 1 (`lib/temporaliteReglementaire.ts`) lit déjà
// les fenêtres d'applicabilité dans les textes (chapitres, titres, clauses de
// paragraphe) et les expose sur les extraits et les chunks. Ce module :
//   1. construit un index (document → identifiant réglementaire → fenêtre)
//      à partir des extraits ET des chunks des documents du Kit ;
//   2. résout une référence de checklist (« RAS 14 Volume I § 4.1 à 4.2 »)
//      vers la version applicable à la date de la surveillance ;
//   3. annote une copie de la checklist (jamais les templates maîtres) :
//      fenêtre, statut, échéance proche, version alternative… ;
//   4. reste 100 % générique : aucun numéro d'amendement ni numéro de
//      chapitre n'est codé en dur (les versions sœurs comme « 4 »/« 4 BIS »,
//      « 19.A »/« 19.B » ou « 5.2.10.5 »/« 5.2.10.6 » sont détectées par
//      structure et continuité temporelle).

import type { DomaineChecklist } from './store/checklistSlice'
import type { KitDocument } from './store/kitDocumentsSlice'
import { construireChunksDocument } from './ia/knowledge/chunking'
import { retirerDiacritiques } from './domaines'
import {
  detecterEnteteReglementaire,
  formaterDateFr,
  normaliserDateReference,
  statutTemporalFenetre,
  type FenetreApplicabilite,
  type StatutTemporal,
} from './temporaliteReglementaire'

export type TypePorteeTemporelle =
  | 'chapitre'
  | 'section'
  | 'titre'
  | 'article'
  | 'annexe'
  | 'appendice'
  | 'supplement'
  | 'partie'
  | 'paragraphe'

export type AlerteTemporalite =
  | 'aucune'
  | 'echeance_proche'
  | 'version_alternative'
  | 'non_applicable'

export interface EntreeTemporelle {
  /** Clé document normalisée (ex. « ras:14:vol1 », « doc:9261 »). */
  document: string
  type: TypePorteeTemporelle
  identifiant: string
  qualificatifs: string[]
  /**
   * Contexte porteur complet (chapitre source avec son suffixe de version…).
   * Deux entrées de conteneurs différents ne sont pas des versions sœurs
   * (ex. § 4.2.3 du chapitre 4 BIS ≠ § 4.2.4 du chapitre 4).
   */
  conteneur?: string
  fenetre: FenetreApplicabilite
  source: 'extrait' | 'chunk'
}

export interface IndexTemporalChecklist {
  entrees: EntreeTemporelle[]
  documents: string[]
}

export interface ChampsTemporaliteChecklist {
  applicable_du?: string
  applicable_au?: string
  libelle_applicabilite?: string
  statut_temporal?: StatutTemporal
  date_reference_temporalite?: string
  alerte_temporalite?: AlerteTemporalite
  message_temporalite?: string
  reference_alternative?: string
  identifiant_temporel?: string
  jours_avant_echeance?: number
}

export interface OptionsAnnotationTemporalite {
  /** Nombre de jours avant l'échéance à partir duquel une alerte est émise. */
  seuil_echeance_jours?: number
}

const SEUIL_ECHEANCE_DEFAUT = 180

const CHAMPS_TEMPORELS: Array<keyof ChampsTemporaliteChecklist> = [
  'applicable_du',
  'applicable_au',
  'libelle_applicabilite',
  'statut_temporal',
  'date_reference_temporalite',
  'alerte_temporalite',
  'message_temporalite',
  'reference_alternative',
  'identifiant_temporel',
  'jours_avant_echeance',
]

const ROMAIN: Record<string, string> = {
  I: '1', II: '2', III: '3', IV: '4', V: '5', VI: '6', VII: '7', VIII: '8',
  IX: '9', X: '10', XI: '11', XII: '12', XIII: '13', XIV: '14', XV: '15',
  XVI: '16', XVII: '17', XVIII: '18', XIX: '19', XX: '20',
}

const TYPES_PORTEE: TypePorteeTemporelle[] = [
  'chapitre', 'section', 'titre', 'article', 'annexe', 'appendice',
  'supplement', 'partie', 'paragraphe',
]

function sansAccentsMinuscule(texte: string): string {
  return retirerDiacritiques((texte || '').toLowerCase())
    .replace(/[’‘`]/g, "'")
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normaliserTypePortee(type?: string | null): TypePorteeTemporelle {
  const t = (type || '').toLowerCase().trim()
  return (TYPES_PORTEE as string[]).includes(t) ? (t as TypePorteeTemporelle) : 'titre'
}

/** Normalise un identifiant réglementaire (romains, OCR, casse). */
function normaliserIdentifiant(identifiant: string, type?: string): string {
  const brut = (identifiant || '').trim().toUpperCase().replace(/\s+/g, ' ')
  if (!brut) return ''
  if (type === 'supplement' || type === 'annexe') return brut
  if (/^[IVXLCDM]+$/.test(brut) && brut.length > 1) return ROMAIN[brut] || brut
  if (/^[IVXLCDM]+$/.test(brut) && type !== 'paragraphe') return ROMAIN[brut] || brut
  const avecSuffixe = brut.match(/^([IVXLCDM]+)\s+(BIS|TER|QUATER|QUINQUIES)$/)
  if (avecSuffixe) {
    return `${ROMAIN[avecSuffixe[1]] || avecSuffixe[1]} ${avecSuffixe[2]}`
  }
  if (!brut.includes('.')) return brut
  const parts = brut.split('.')
  return parts.map((part, idx) => {
    const p = part.trim()
    if (!/^[IVXLCDM]+$/.test(p)) return p
    // Un chiffre romain en milieu d'identifiant est une coquille OCR
    // (« 5.2.I.7 » → « 5.2.1.7 »). Une lettre finale (« 19.C ») est conservée.
    if (p.length >= 2 || idx < parts.length - 1 || parts.length === 1) {
      return ROMAIN[p] || p
    }
    return p
  }).join('.')
}

function baseIdentifiant(identifiant: string): string {
  return (identifiant || '').replace(/\s+(BIS|TER|QUATER|QUINQUIES)$/i, '').trim()
}

function normaliserVolumeOuPartie(valeur: string): string {
  const t = (valeur || '').trim().toUpperCase()
  if (/^\d+$/.test(t)) return String(Number(t))
  return ROMAIN[t] || t.toLowerCase()
}

// ── Découpage et clé document ─────────────────────────────────────────────

function preparerReference(reference: string): string {
  return (reference || '')
    .replace(/[’‘`]/g, "'")
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/§/g, ' § ')
    .replace(/([0-9])(?=(?:RAS|DOC)\b)/gi, '$1 ')
    .replace(/([0-9])(?=(?:Chapitre|Chap\.|Partie|Part\.|Section|Sect\.|Appendice|App\.|Supplément|Suppl\.))/gi, '$1 ')
    .replace(/([IVXLCDM]+)(?=(?:Chapitre|Chap\.|Partie|Part\.|Section|Sect\.|Appendice|App\.|Supplément|Suppl\.))/gi, '$1 ')
    .replace(/\s+/g, ' ')
    .trim()
}

const RE_MARQUEUR_DOC = /(?:ras\s*a?\s*-?\s*\d+|doc(?:ument)?\s*\.?\s*\d+|pans(?!\s*doc\b)(?:\s*[- ]?\s*[a-zà-ÿ]+)?)/gi

interface EnteteDocumentAnalyse {
  cle: string | null
  reste: string
}

function analyserEnteteDocument(segment: string): EnteteDocumentAnalyse {
  const s = (segment || '').trimStart()
  let cleBase: string | null = null
  let pos = 0
  let estRas = false

  let m = s.match(/^ras\s*a?\s*-?\s*(\d+)/i)
  if (m) {
    cleBase = `ras:${m[1]}`
    pos = m[0].length
    estRas = true
  } else if ((m = s.match(/^doc(?:ument)?\s*\.?\s*(\d+)/i))) {
    cleBase = `doc:${m[1]}`
    pos = m[0].length
  } else if ((m = s.match(/^pans(?:\s*[- ]?\s*([a-zà-ÿ]+))?/i))) {
    cleBase = `pans:${sansAccentsMinuscule(m[1] || '').replace(/[^a-z0-9]+/g, '') || 'general'}`
    pos = m[0].length
  } else {
    return { cle: null, reste: s }
  }

  let reste = s.slice(pos)
  // Volume explicite (RAS 14 Volume I / Vol. II / Volume 1).
  const mVol = reste.match(/^\s*[,;.\-]?\s*vol(?:ume)?\s*\.?\s*([ivxlcdm]+|\d+)(?![a-zà-ÿ])/i)
  if (mVol) {
    const num = normaliserVolumeOuPartie(mVol[1])
    cleBase = `${cleBase}:vol${num}`
    reste = reste.slice(mVol[0].length)
  }
  // Partie explicite (Doc 9137, Partie 8) : incluse dans la clé document,
  // mais conservée dans le reste pour servir aussi de qualificatif de portée.
  const mPart = reste.match(/^\s*[,;.\-]?\s*part(?:ie)?\s*\.?\s*([ivxlcdm]+|\d+|[a-z])(?![a-zà-ÿ])/i)
  if (mPart) {
    const val = normaliserVolumeOuPartie(mPart[1])
    cleBase = `${cleBase}:part${val}`
  }
  if (!estRas && !mVol) {
    // Rien de plus à retirer.
  }
  return { cle: cleBase, reste }
}

interface SegmentReference {
  segment: string
  prefixe: string
}

function decouperSegmentsReference(reference: string): SegmentReference[] {
  const prep = preparerReference(reference)
  if (!prep) return []
  const re = new RegExp(RE_MARQUEUR_DOC.source, 'gi')
  const marqueurs: Array<{ index: number }> = []
  let m: RegExpExecArray | null
  while ((m = re.exec(prep))) {
    marqueurs.push({ index: m.index })
    if (re.lastIndex === m.index) re.lastIndex++
  }
  if (marqueurs.length === 0) return []
  return marqueurs.map((mk, i) => ({
    segment: prep.slice(mk.index, i + 1 < marqueurs.length ? marqueurs[i + 1].index : prep.length).trim(),
    prefixe: i === 0 && mk.index > 0 ? prep.slice(0, mk.index).trim() : '',
  }))
}

export function cleDocumentDepuisDocument(doc: KitDocument): string | null {
  const candidats = [doc.reference_base || '', doc.nom || '']
  let fallback: string | null = null
  for (const texte of candidats) {
    if (!texte.trim()) continue
    const prep = preparerReference(texte)
    const { cle } = analyserEnteteDocument(prep)
    if (!cle) continue
    if (!cle.startsWith('pans:')) return cle
    fallback = fallback || cle
  }
  return fallback
}

// ── Analyse des localisations dans une référence ──────────────────────────

interface CandidatLocalisation {
  type: TypePorteeTemporelle
  identifiant: string
  qualificatifs: string[]
}

const MOTS_CLES_LOCALISATION =
  'supplement|suppl\\.?|appendice|append\\.?|app\\.?|chapitre|chap\\.?|partie|part\\.?|section|sect\\.?'

const RE_TOKEN_LOCALISATION = new RegExp(
  `\\b(${MOTS_CLES_LOCALISATION})(?![a-z])\\s*\\.?\\s*([a-z0-9]+(?:[.\\-][a-z0-9]+)*)`
  + '|§\\s*([a-z0-9]+(?:[.\\-][a-z0-9]+)*)'
  + '|(\\d+(?:\\.(?:\\d+|[a-z](?![a-z])))+)',
  'g',
)

function typeDepuisMotCle(mot: string): TypePorteeTemporelle | null {
  if (/^suppl/.test(mot)) return 'supplement'
  if (/^append|^app/.test(mot)) return 'appendice'
  if (/^chapitre|^chap/.test(mot)) return 'chapitre'
  if (/^part/.test(mot)) return 'partie'
  if (/^section|^sect/.test(mot)) return 'section'
  return null
}

function analyserLocalisations(texte: string): CandidatLocalisation[] {
  // Tolérance OCR : « § 8 .1.4 » / « 8. 1.4 » → « 8.1.4 ».
  const loc = sansAccentsMinuscule(texte || '').replace(/(\d)\s*\.\s*(?=\d)/g, '$1.')
  if (!loc) return []
  const candidats: CandidatLocalisation[] = []
  const qualificatifs: string[] = []
  const re = new RegExp(RE_TOKEN_LOCALISATION.source, 'g')
  let m: RegExpExecArray | null

  const ajouterCandidat = (type: TypePorteeTemporelle, idBrut: string, qualifs: string[]) => {
    const id = normaliserIdentifiant(idBrut, type)
    if (!id) return
    const typeEffectif: TypePorteeTemporelle =
      type === 'chapitre' && id.includes('.') ? 'paragraphe' : type
    candidats.push({ type: typeEffectif, identifiant: id, qualificatifs: [...qualifs] })
  }

  // Suite d'une localisation : liste (« § 9.7.1, 9.7.2 et 9.7.3 »,
  // « Chapitre 2 et 3 ») ou plage (« § 4.1 à 4.2 », « 5.2.10.5 au 5.2.10.6 »).
  const ajouterSuite = (
    type: TypePorteeTemporelle,
    idPrec: string,
    depart: number,
  ): number => {
    let curseur = depart
    const attendPoint = type === 'paragraphe'
    const MARQUEUR_PARAGRAPHE = '§\\s*'
    const jeton = '([a-z0-9]+(?:[.\\-][a-z0-9]+)*)'
    const rePlage = new RegExp(`^\\s*(?:au|à|a|to)\\s+(${MARQUEUR_PARAGRAPHE})?${jeton}(?!\\s*(?:ere|eme|e)\\s+partie)`, 'i')
    const reListe = new RegExp(`^(?:\\s*(?:,|;|et|&|\\/|ou))+\\s*(${MARQUEUR_PARAGRAPHE})?${jeton}(?!\\s*(?:ere|eme|e)\\s+partie)`, 'i')
    const dejaAjoutes = new Set<string>()
    for (let i = 0; i < 16; i++) {
      const suite = loc.slice(curseur)
      const mPlage = suite.match(rePlage)
      const mListe = mPlage ? null : suite.match(reListe)
      const marqueParagraphe = !!(mPlage ? mPlage[1] : mListe ? mListe[1] : '')
      const brut = mPlage ? mPlage[2] : mListe ? mListe[2] : ''
      if (!brut) break
      // « Chapitre 2, § 3 » : le § ouvre un paragraphe, pas un chapitre 3.
      if (marqueParagraphe && type !== 'paragraphe') break
      // Ne pas avaler un mot-clé de localisation (« au Chapitre 2 ») comme
      // identifiant de la localisation précédente : laisser le scan principal
      // traiter « Chapitre 2 ».
      if (typeDepuisMotCle(brut)) break
      if (attendPoint) {
        if (!brut.includes('.')) break
      } else if (brut.includes('.') || !/^[a-z0-9]+$/i.test(brut)) {
        break
      }
      const idFin = normaliserIdentifiant(brut, type)
      if (!idFin) break
      const ids: string[] = []
      if (mPlage) {
        const a = idPrec.split('.')
        const b = idFin.split('.')
        let etendus = false
        if (a.length === b.length && a.length >= 2) {
          const prefixe = a.slice(0, -1).join('.')
          if (b.slice(0, -1).join('.') === prefixe) {
            const n1 = Number(a[a.length - 1])
            const n2 = Number(b[b.length - 1])
            if (Number.isInteger(n1) && Number.isInteger(n2) && n1 < n2 && n2 - n1 <= 15) {
              for (let k = n1 + 1; k <= n2; k++) ids.push(`${prefixe}.${k}`)
              etendus = true
            }
          }
        }
        if (!etendus) ids.push(idFin)
      } else {
        ids.push(idFin)
      }
      for (const id of ids) {
        if (dejaAjoutes.has(id)) continue
        dejaAjoutes.add(id)
        const typeEffectif: TypePorteeTemporelle =
          type === 'chapitre' && id.includes('.') ? 'paragraphe' : type
        candidats.push({ type: typeEffectif, identifiant: id, qualificatifs: [...qualificatifs] })
      }
      curseur += (mPlage || mListe)![0].length
    }
    return curseur
  }

  while ((m = re.exec(loc))) {
    if (m[1]) {
      const type = typeDepuisMotCle(m[1])
      if (!type) continue
      let idComplet = m[2]
      if (type === 'chapitre') {
        const apres = loc.slice(re.lastIndex)
        const suffixe = apres.match(/^\s+(bis|ter|quater|quinquies)\b/)
        if (suffixe) {
          idComplet = `${idComplet} ${suffixe[1]}`
          re.lastIndex += suffixe[0].length
        }
      }
      ajouterCandidat(type, idComplet, qualificatifs)

      const idNorm = normaliserIdentifiant(idComplet, type)
      if (
        ['chapitre', 'appendice', 'supplement', 'partie', 'section'].includes(type)
        && !idComplet.includes('.')
        && !idComplet.includes(' ')
      ) {
        re.lastIndex = ajouterSuite(type, idNorm, re.lastIndex)
      }

      if (type === 'chapitre') {
        const base = baseIdentifiant(idNorm).split('.')[0]
        if (base) qualificatifs.push(`chapitre:${base}`)
      } else if (type === 'supplement' || type === 'appendice' || type === 'partie') {
        qualificatifs.push(`${type}:${idNorm.toLowerCase()}`)
      }
    } else {
      const brut = m[3] || m[4] || ''
      if (!brut) continue
      ajouterCandidat('paragraphe', brut, qualificatifs)
      const idNorm = normaliserIdentifiant(brut, 'paragraphe')
      if (idNorm.includes('.')) {
        re.lastIndex = ajouterSuite('paragraphe', idNorm, re.lastIndex)
      }
    }
  }
  return candidats
}

// ── Index ─────────────────────────────────────────────────────────────────

function fenetreDepuisExtrait(e: { applicable_du?: string; applicable_au?: string; libelle_applicabilite?: string }): FenetreApplicabilite {
  return {
    ...(e.applicable_du ? { applicable_du: e.applicable_du } : {}),
    ...(e.applicable_au ? { applicable_au: e.applicable_au } : {}),
    ...(e.libelle_applicabilite ? { libelle_applicabilite: e.libelle_applicabilite } : {}),
  }
}

function cleEntree(e: EntreeTemporelle): string {
  return [
    e.document,
    e.type,
    e.identifiant,
    [...e.qualificatifs].sort().join(','),
    e.conteneur || '',
    e.fenetre.applicable_du || '',
    e.fenetre.applicable_au || '',
  ].join('|')
}

interface DescriptionPortee {
  qualificatifs: string[]
  conteneur: string
  identifiants: Array<{ type: string; id: string }>
}

function decrirePortee(portee: Array<{ type: string; identifiant: string }> | undefined): DescriptionPortee {
  const qualSet = new Set<string>()
  const identifiants: Array<{ type: string; id: string }> = []
  for (const p of portee || []) {
    if (!p?.identifiant) continue
    const id = normaliserIdentifiant(p.identifiant, p.type)
    if (!id) continue
    identifiants.push({ type: p.type, id })
    if (p.type === 'chapitre') {
      const base = baseIdentifiant(id).split('.')[0]
      if (base) qualSet.add(`chapitre:${base}`)
      qualSet.add(`chapitre:${id.toLowerCase()}`)
    } else if (p.type === 'supplement' || p.type === 'appendice' || p.type === 'partie' || p.type === 'annexe') {
      qualSet.add(`${p.type}:${id.toLowerCase()}`)
    }
  }
  // Le conteneur ne retient que les entêtes majeurs (chapitre/appendice/supplément…)
  // avec leur version complète : « chapitre:4 » ≠ « chapitre:4 bis ».
  const conteneur = identifiants
    .filter(x => x.type !== 'titre' && x.type !== 'paragraphe' && x.type !== 'section')
    .map(x => `${x.type === 'entete' ? 'chapitre' : x.type}:${x.id.toLowerCase()}`)
    .join('>')
  return { qualificatifs: [...qualSet], conteneur, identifiants }
}

function conteneurSansEntree(desc: DescriptionPortee, typePrincipal: string, idPrincipal: string): string {
  if (!['chapitre', 'supplement', 'appendice', 'partie', 'annexe'].includes(typePrincipal)) {
    return desc.conteneur
  }
  const parts = desc.conteneur.split('>').filter(Boolean)
  const cle = `${typePrincipal}:${idPrincipal.toLowerCase()}`
  if (parts.length > 0 && parts[parts.length - 1] === cle) parts.pop()
  return parts.join('>')
}

/** Numéros de paragraphes cités en début de ligne dans un chunk. */
function extraireParagraphesDuContenu(contenu: string): string[] {
  const ids: string[] = []
  const vus = new Set<string>()
  for (const ligne of (contenu || '').split('\n')) {
    const l = ligne.trim()
    if (!l) continue
    const m = l.match(/^§\s*(\d+(?:\.\d+){0,4})\b/) || l.match(/^(\d+(?:\.\d+){1,4})\b/)
    const id = m?.[1] ? normaliserIdentifiant(m[1], 'paragraphe') : ''
    if (!id || vus.has(id)) continue
    vus.add(id)
    ids.push(id)
  }
  return ids
}

export function construireIndexTemporalChecklist(documents: KitDocument[]): IndexTemporalChecklist {
  const entrees: EntreeTemporelle[] = []
  const vues = new Set<string>()
  const documentsIndexes = new Set<string>()

  const ajouter = (entree: EntreeTemporelle) => {
    if (!entree.identifiant) return
    if (!entree.fenetre.applicable_du && !entree.fenetre.applicable_au) return
    const cle = cleEntree(entree)
    if (vues.has(cle)) return
    vues.add(cle)
    entrees.push(entree)
  }

  for (const doc of documents || []) {
    if (!doc) continue
    const cleDoc = cleDocumentDepuisDocument(doc)
    if (!cleDoc) continue
    documentsIndexes.add(cleDoc)

    // 1) Extraits : fenêtres au niveau chapitre / appendice / supplément.
    for (const extrait of doc.extraits || []) {
      if (!extrait) continue
      if (!extrait.applicable_du && !extrait.applicable_au) continue
      const fenetre = fenetreDepuisExtrait(extrait)
      const cibleEntete = extrait.titre || ''
      const apresTiret = (extrait.reference || '').split(/[—–]/).slice(1).join(' ').trim()
      const entete = detecterEnteteReglementaire(cibleEntete)
        || detecterEnteteReglementaire(apresTiret)
      if (entete) {
        ajouter({
          document: cleDoc,
          type: normaliserTypePortee(entete.type),
          identifiant: normaliserIdentifiant(entete.identifiant, entete.type),
          qualificatifs: [],
          fenetre,
          source: 'extrait',
        })
      } else {
        // Repli : localisation explicite dans la référence de l'extrait.
        for (const seg of decouperSegmentsReference(extrait.reference || '')) {
          const { cle, reste } = analyserEnteteDocument(seg.segment)
          if (!cle || cle !== cleDoc) continue
          for (const cand of analyserLocalisations(`${seg.prefixe} ${reste}`)) {
            ajouter({
              document: cleDoc,
              type: cand.type,
              identifiant: cand.identifiant,
              qualificatifs: cand.qualificatifs,
              fenetre,
              source: 'extrait',
            })
          }
        }
      }
    }

    // 2) Chunks du contenu complet : fenêtres de paragraphe / titre.
    if (doc.contenu_complet && doc.contenu_complet.trim()) {
      let chunks: ReturnType<typeof construireChunksDocument> = []
      try {
        chunks = construireChunksDocument(doc)
      } catch {
        chunks = []
      }
      for (const chunk of chunks) {
        if (chunk.source !== 'contenu') continue
        if (!chunk.applicable_du && !chunk.applicable_au) continue
        const fenetre: FenetreApplicabilite = {
          ...(chunk.applicable_du ? { applicable_du: chunk.applicable_du } : {}),
          ...(chunk.applicable_au ? { applicable_au: chunk.applicable_au } : {}),
          ...(chunk.libelle_applicabilite ? { libelle_applicabilite: chunk.libelle_applicabilite } : {}),
        }
        const desc = decrirePortee(chunk.portee)
        const plusInterne = desc.identifiants[desc.identifiants.length - 1]
        let identifiantPrincipal = plusInterne?.id || ''
        let typePrincipal = normaliserTypePortee(plusInterne?.type)

        // Le paragraphe en tête de chunk prime sur un titre parent resté en
        // portée (ex. clause 3.12.9 rattachée au titre 3.11).
        const para = chunk.paragraphe
          ? normaliserIdentifiant(chunk.paragraphe, 'paragraphe')
          : ''
        if (para && para !== identifiantPrincipal) {
          identifiantPrincipal = para
          typePrincipal = 'paragraphe'
        }
        if (!identifiantPrincipal) continue

        const conteneur = conteneurSansEntree(desc, typePrincipal, identifiantPrincipal)
        const qualificatifs = desc.qualificatifs

        ajouter({
          document: cleDoc,
          type: typePrincipal,
          identifiant: identifiantPrincipal,
          qualificatifs,
          conteneur,
          fenetre,
          source: 'chunk',
        })

        // Le titre/chapitre porteur reste indexé même si le chunk démarre
        // directement sur un paragraphe (sans sous-titre intermédiaire).
        if (plusInterne && plusInterne.id && plusInterne.id !== identifiantPrincipal && chunk.fenetre_portee) {
          ajouter({
            document: cleDoc,
            type: normaliserTypePortee(plusInterne.type),
            identifiant: plusInterne.id,
            qualificatifs,
            conteneur: conteneurSansEntree(desc, normaliserTypePortee(plusInterne.type), plusInterne.id),
            fenetre,
            source: 'chunk',
          })
        }

        // Un chunk couvre plusieurs paragraphes : tous héritent de sa
        // fenêtre et de sa portée (ex. § 4.2.3 dans un chunk démarré à 4.1).
        for (const idPara of extraireParagraphesDuContenu(chunk.contenu)) {
          if (idPara === identifiantPrincipal) continue
          ajouter({
            document: cleDoc,
            type: 'paragraphe',
            identifiant: idPara,
            qualificatifs,
            conteneur: desc.conteneur,
            fenetre,
            source: 'chunk',
          })
        }
      }
    }
  }

  return { entrees, documents: [...documentsIndexes] }
}

let cacheIndexDocuments: { signature: string; index: IndexTemporalChecklist } | null = null

function signatureDocumentsKit(documents: KitDocument[]): string {
  return (documents || [])
    .map(d => [
      d.id,
      d.updated_at || d.date_revision || '',
      d.version || '',
      d.etat || '',
      (d.extraits || [])
        .map(e => `${e.reference}|${e.applicable_du || ''}|${e.applicable_au || ''}`)
        .join(';'),
      (d.contenu_complet || '').length,
    ].join('~'))
    .join('||')
}

/**
 * Index mémoïsé par empreinte des documents du Kit : le chunking des textes
 * intégraux est coûteux et l'index ne change qu'à l'import / réextraction
 * d'un document. Utilisé par la résolution des checklists.
 */
export function indexTemporelDepuisDocuments(documents: KitDocument[]): IndexTemporalChecklist {
  const signature = signatureDocumentsKit(documents)
  if (cacheIndexDocuments && cacheIndexDocuments.signature === signature) {
    return cacheIndexDocuments.index
  }
  const index = construireIndexTemporalChecklist(documents)
  cacheIndexDocuments = { signature, index }
  return index
}

export function viderCacheIndexTemporalChecklist(): void {
  cacheIndexDocuments = null
}

// ── Résolution d'une référence ────────────────────────────────────────────

function clesDocumentsCorrespondantes(index: IndexTemporalChecklist, cleRef: string): string[] {
  if (!cleRef) return []
  if (index.documents.includes(cleRef)) return [cleRef]
  const parPrefixe = index.documents.filter(k => k.startsWith(`${cleRef}:`))
  if (parPrefixe.length > 0) return parPrefixe
  const base = cleRef.replace(/(:(?:vol|part)[^:]+)+$/, '')
  if (base !== cleRef) {
    if (index.documents.includes(base)) return [base]
    const parPrefixeBase = index.documents.filter(k => k.startsWith(`${base}:`))
    if (parPrefixeBase.length > 0) return parPrefixeBase
  }
  return []
}

function compterSegments(identifiant: string): number {
  return (identifiant || '').split('.').filter(Boolean).length
}

type TypeCorrespondance = 'exacte' | 'ancetre' | 'descendant'

const TYPES_STRUCTURELS: TypePorteeTemporelle[] = [
  'partie', 'appendice', 'supplement', 'annexe', 'section', 'article',
]

function correspondreIdentifiant(
  entree: EntreeTemporelle,
  candidat: CandidatLocalisation,
): TypeCorrespondance | null {
  const eid = entree.identifiant
  const cid = candidat.identifiant
  if (!eid || !cid) return null
  // Un conteneur nommé (partie, appendice, supplément…) ne se confond jamais
  // avec un numéro de chapitre ou de paragraphe de même valeur
  // (« RAS 14 Volume 1 Part 1 » n'est pas le § 1.8).
  if (TYPES_STRUCTURELS.includes(candidat.type)) {
    return entree.type === candidat.type && eid === cid ? 'exacte' : null
  }
  // Une référence explicite à un chapitre (« Chapitre 4 BIS ») ne se confond
  // pas avec une autre version du même numéro : la version sœur n'est
  // proposée qu'à titre d'alternative dans l'alerte.
  if (candidat.type === 'chapitre') {
    return entree.type === 'chapitre' && eid === cid ? 'exacte' : null
  }
  if (eid === cid) return 'exacte'
  if (entree.type === 'chapitre') {
    return cid.startsWith(`${baseIdentifiant(eid)}.`) ? 'ancetre' : null
  }
  if (cid.startsWith(`${eid}.`)) return 'ancetre'
  if (eid.startsWith(`${cid}.`)) return 'descendant'
  return null
}

function qualificatifsCompatibles(
  entree: EntreeTemporelle,
  candidat: CandidatLocalisation,
  strict: boolean,
): boolean {
  if (!strict || !candidat.qualificatifs.length) return true
  return candidat.qualificatifs.every(q => entree.qualificatifs.includes(q))
}

function rangStatut(statut: StatutTemporal): number {
  if (statut === 'en_vigueur') return 0
  if (statut === 'a_venir') return 1
  if (statut === 'perimee') return 2
  return 3
}

interface MatchTemporal {
  entree: EntreeTemporelle
  statut: StatutTemporal
  correspondance: TypeCorrespondance
}

function chercherMeilleurMatch(
  entrees: EntreeTemporelle[],
  candidat: CandidatLocalisation,
  dateRef: string,
): MatchTemporal | null {
  const evaluer = (strict: boolean): MatchTemporal[] => {
    const out: MatchTemporal[] = []
    for (const entree of entrees) {
      const corr = correspondreIdentifiant(entree, candidat)
      if (!corr) continue
      if (!qualificatifsCompatibles(entree, candidat, strict)) continue
      out.push({
        entree,
        statut: statutTemporalFenetre(entree.fenetre, dateRef),
        correspondance: corr,
      })
    }
    return out
  }
  let matches = evaluer(true)
  if (matches.length === 0) matches = evaluer(false)
  if (matches.length === 0) return null

  // La version applicable à la date (en vigueur) prime sur la précision :
  // un paragraphe du chapitre 4 BIS (en vigueur) couvre mieux § 4.1 qu'un
  // ancien paragraphe périmé.
  const scoreMatch = (m: MatchTemporal): number =>
    (m.statut === 'en_vigueur' ? 1000 : 0)
    + (m.correspondance === 'exacte' ? 300 : m.correspondance === 'ancetre' ? 100 : 30)
    + compterSegments(m.entree.identifiant) * 5
    + (m.entree.source === 'chunk' ? 1 : 0)
  matches.sort((a, b) => scoreMatch(b) - scoreMatch(a))
  return matches[0]
}

function joursEntreDates(debutIso: string, finIso: string): number {
  const a = Date.parse(`${debutIso}T00:00:00Z`)
  const b = Date.parse(`${finIso}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.round((b - a) / 86400000)
}

function parentEtVariante(identifiant: string): { parent: string; variante: string } | null {
  const suffixe = identifiant.match(/^(.*)\s+(BIS|TER|QUATER|QUINQUIES)$/i)
  if (suffixe) return { parent: suffixe[1].trim(), variante: suffixe[2].toUpperCase() }
  if (identifiant.includes('.')) {
    const parts = identifiant.split('.')
    return { parent: parts.slice(0, -1).join('.'), variante: parts[parts.length - 1] }
  }
  return null
}

function entreesSoeurs(primaire: EntreeTemporelle, candidate: EntreeTemporelle): boolean {
  if (primaire.identifiant === candidate.identifiant) return true
  if (primaire.type === 'chapitre' && candidate.type === 'chapitre') {
    return baseIdentifiant(primaire.identifiant) === baseIdentifiant(candidate.identifiant)
  }
  const a = parentEtVariante(primaire.identifiant)
  const b = parentEtVariante(candidate.identifiant)
  if (!a || !b) return false
  return a.parent === b.parent && a.variante !== b.variante
}

function trouverAlternative(
  index: IndexTemporalChecklist,
  primaire: EntreeTemporelle,
  dateRef: string,
  sens: 'successeur' | 'predecesseur' | 'suivant',
): EntreeTemporelle | null {
  const candidats: Array<{ entree: EntreeTemporelle; score: number; adjacent: number }> = []
  const fenetrePrimaire = primaire.fenetre
  for (const entree of index.entrees) {
    if (entree === primaire) continue
    if (entree.document !== primaire.document) continue
    if ((entree.conteneur || '') !== (primaire.conteneur || '')) continue
    if (
      entree.identifiant === primaire.identifiant
      && entree.fenetre.applicable_du === fenetrePrimaire.applicable_du
      && entree.fenetre.applicable_au === fenetrePrimaire.applicable_au
    ) continue
    if (!entreesSoeurs(primaire, entree)) continue

    let adjacent = Number.POSITIVE_INFINITY
    if (sens === 'successeur' && fenetrePrimaire.applicable_au && entree.fenetre.applicable_du) {
      adjacent = joursEntreDates(fenetrePrimaire.applicable_au, entree.fenetre.applicable_du)
      if (adjacent < 0 || adjacent > 1) continue
    } else if (sens === 'predecesseur' && fenetrePrimaire.applicable_du && entree.fenetre.applicable_au) {
      adjacent = joursEntreDates(entree.fenetre.applicable_au, fenetrePrimaire.applicable_du)
      if (adjacent < 0 || adjacent > 1) continue
    } else if (sens === 'suivant' && fenetrePrimaire.applicable_au && entree.fenetre.applicable_du) {
      adjacent = joursEntreDates(fenetrePrimaire.applicable_au, entree.fenetre.applicable_du)
      if (adjacent < 0 || adjacent > 1) continue
    } else {
      continue
    }

    const statut = statutTemporalFenetre(entree.fenetre, dateRef)
    if (sens === 'suivant') {
      if (statut === 'perimee') continue
    } else if (statut !== 'en_vigueur') {
      continue
    }

    const memeId = entree.identifiant === primaire.identifiant ? 1 : 0
    candidats.push({
      entree,
      score: memeId * 100 + compterSegments(entree.identifiant),
      adjacent,
    })
  }
  if (candidats.length === 0) return null
  candidats.sort((a, b) => b.score - a.score || a.adjacent - b.adjacent)
  return candidats[0].entree
}

export function formaterIdentifiantEntree(entree: Pick<EntreeTemporelle, 'type' | 'identifiant'>): string {
  if (entree.type === 'chapitre') return `Chapitre ${entree.identifiant}`
  if (entree.type === 'supplement') return `Supplément ${entree.identifiant}`
  if (entree.type === 'appendice') return `Appendice ${entree.identifiant}`
  return `§ ${entree.identifiant}`
}

function formaterAlternative(alternative: EntreeTemporelle, primaire: EntreeTemporelle): string {
  const base = formaterIdentifiantEntree(alternative)
  if (alternative.identifiant !== primaire.identifiant) return base
  if (alternative.fenetre.applicable_du) {
    return `${base} (à compter du ${formaterDateFr(alternative.fenetre.applicable_du)})`
  }
  if (alternative.fenetre.applicable_au) {
    return `${base} (jusqu'au ${formaterDateFr(alternative.fenetre.applicable_au)})`
  }
  return base
}

/**
 * Résout une référence réglementaire (potentiellement multi-documents) vers
 * la fenêtre applicable à la date de référence et produit les champs
 * d'annotation d'un item de checklist. Retourne null si aucune fenêtre n'est
 * connue pour cette référence (l'item n'est alors pas annoté).
 */
export function resoudreTemporaliteReference(
  reference: string,
  index: IndexTemporalChecklist,
  dateReference?: string | Date | null,
  options: OptionsAnnotationTemporalite = {},
): ChampsTemporaliteChecklist | null {
  if (!reference || !index || !index.entrees.length) return null
  const dateRef = normaliserDateReference(dateReference)
  const segments = decouperSegmentsReference(reference)
  if (segments.length === 0) return null

  const resultats: MatchTemporal[] = []
  for (const seg of segments) {
    const { cle, reste } = analyserEnteteDocument(seg.segment)
    if (!cle) continue
    const clesDocs = clesDocumentsCorrespondantes(index, cle)
    if (clesDocs.length === 0) continue
    const entreesDoc = index.entrees.filter(e => clesDocs.includes(e.document))
    if (entreesDoc.length === 0) continue
    const candidats = analyserLocalisations(`${seg.prefixe} ${reste}`)
    for (const cand of candidats) {
      const match = chercherMeilleurMatch(entreesDoc, cand, dateRef)
      if (match) resultats.push(match)
    }
  }
  if (resultats.length === 0) return null

  // Représentant : la disposition applicable à la date (en vigueur) d'abord,
  // puis la correspondance la plus précise. Les variantes non applicables
  // restent signalées par les alertes (échéance / version alternative).
  const scoreResultat = (m: MatchTemporal): number =>
    (m.statut === 'en_vigueur' ? 1000 : 0)
    + (m.correspondance === 'exacte' ? 300 : m.correspondance === 'ancetre' ? 100 : 30)
    + compterSegments(m.entree.identifiant) * 5
  resultats.sort((a, b) => scoreResultat(b) - scoreResultat(a) || rangStatut(a.statut) - rangStatut(b.statut))
  const primaire = resultats[0]
  const fenetre = primaire.entree.fenetre
  const statut = primaire.statut
  const seuil = options.seuil_echeance_jours ?? SEUIL_ECHEANCE_DEFAUT

  const annotation: ChampsTemporaliteChecklist = {
    statut_temporal: statut,
    date_reference_temporalite: dateRef,
    identifiant_temporel: primaire.entree.identifiant,
    alerte_temporalite: 'aucune',
  }
  if (fenetre.applicable_du) annotation.applicable_du = fenetre.applicable_du
  if (fenetre.applicable_au) annotation.applicable_au = fenetre.applicable_au
  if (fenetre.libelle_applicabilite) annotation.libelle_applicabilite = fenetre.libelle_applicabilite

  if (fenetre.applicable_au) {
    const diff = joursEntreDates(dateRef, fenetre.applicable_au)
    if (diff >= 0) annotation.jours_avant_echeance = diff
  }

  let alternative: EntreeTemporelle | null = null
  let message = ''

  if (statut === 'a_venir') {
    alternative = trouverAlternative(index, primaire.entree, dateRef, 'predecesseur')
    const base = `À venir : applicable à compter du ${formaterDateFr(fenetre.applicable_du)}`
    if (alternative) {
      annotation.alerte_temporalite = 'version_alternative'
      message = `${base} — version applicable : ${formaterAlternative(alternative, primaire.entree)}`
    } else {
      annotation.alerte_temporalite = 'non_applicable'
      message = `${base} (non applicable à la date de la surveillance)`
    }
  } else if (statut === 'perimee') {
    alternative = trouverAlternative(index, primaire.entree, dateRef, 'successeur')
    const base = `Périmée : applicable jusqu'au ${formaterDateFr(fenetre.applicable_au)}`
    if (alternative) {
      annotation.alerte_temporalite = 'version_alternative'
      message = `${base} — version applicable : ${formaterAlternative(alternative, primaire.entree)}`
    } else {
      annotation.alerte_temporalite = 'non_applicable'
      message = `${base} (non applicable à la date de la surveillance)`
    }
  } else if (statut === 'en_vigueur') {
    const jours = annotation.jours_avant_echeance
    if (jours !== undefined && jours <= seuil) {
      annotation.alerte_temporalite = 'echeance_proche'
      alternative = trouverAlternative(index, primaire.entree, dateRef, 'suivant')
      const base = `Échéance proche : applicable jusqu'au ${formaterDateFr(fenetre.applicable_au)} (dans ${jours} j)`
      message = alternative
        ? `${base} — version suivante : ${formaterAlternative(alternative, primaire.entree)}`
        : base
    }
  }

  if (alternative) annotation.reference_alternative = formaterAlternative(alternative, primaire.entree)
  if (message) annotation.message_temporalite = message
  return annotation
}

// ── Analyse détaillée d'une référence (Lot 4 : audit des checklists) ────────

export interface LocalisationReferenceReglementaire {
  type: TypePorteeTemporelle
  identifiant: string
}

export interface SegmentReferenceReglementaire {
  /** Clé document normalisée (ex. « ras:14:vol1 ») ou null si non reconnue. */
  document: string | null
  localisations: LocalisationReferenceReglementaire[]
}

export interface AnalyseReferenceReglementaire {
  segments: SegmentReferenceReglementaire[]
  /** Clés document citées dans la référence (dédupliquées). */
  documents: string[]
  localisations: LocalisationReferenceReglementaire[]
}

/**
 * Décompose une référence réglementaire en documents + localisations
 * (paragraphes, chapitres, parties…) sans résoudre la temporalité. Sert à
 * distinguer une référence non résolue (disposition stable sans fenêtre) d'un
 * document absent du Kit.
 */
export function analyserReferenceReglementaire(reference: string): AnalyseReferenceReglementaire {
  const segments: SegmentReferenceReglementaire[] = []
  const documents = new Set<string>()
  const localisations: LocalisationReferenceReglementaire[] = []
  for (const seg of decouperSegmentsReference(reference || '')) {
    const { cle, reste } = analyserEnteteDocument(seg.segment)
    const segLocs = analyserLocalisations(`${seg.prefixe} ${reste}`).map(c => ({
      type: c.type,
      identifiant: c.identifiant,
    }))
    if (cle) documents.add(cle)
    segments.push({ document: cle, localisations: segLocs })
    localisations.push(...segLocs)
  }
  return { segments, documents: [...documents], localisations }
}

export interface AlternativeTemporalDetail {
  type: TypePorteeTemporelle
  identifiant: string
  libelle: string
  fenetre: FenetreApplicabilite
}

export interface DispositionResolueTemporalite {
  document: string
  /** Type et identifiant de l'entrée effectivement trouvée dans l'index. */
  type: TypePorteeTemporelle
  identifiant: string
  /** Type et identifiant tels qu'écrits dans la référence (candidat). */
  candidatType: TypePorteeTemporelle
  candidatIdentifiant: string
  statut: StatutTemporal
  alerte: AlerteTemporalite
  fenetre: FenetreApplicabilite
  message?: string
  referenceAlternative?: string
  alternative?: AlternativeTemporalDetail
  joursAvantEcheance?: number
  source: 'extrait' | 'chunk'
  conteneur?: string
}

/**
 * Résout chaque disposition citée par une référence (et pas seulement le
 * représentant global) : statut, fenêtre, alternative applicable. Permet à
 * l'audit de générer une proposition ciblée par disposition obsolète.
 */
export function resoudreDispositionsTemporalite(
  reference: string,
  index: IndexTemporalChecklist,
  dateReference?: string | Date | null,
  options: OptionsAnnotationTemporalite = {},
): DispositionResolueTemporalite[] {
  if (!reference || !index || !index.entrees.length) return []
  const dateRef = normaliserDateReference(dateReference)
  const seuil = options.seuil_echeance_jours ?? SEUIL_ECHEANCE_DEFAUT
  const segments = decouperSegmentsReference(reference)
  if (segments.length === 0) return []

  const resultats: DispositionResolueTemporalite[] = []
  for (const seg of segments) {
    const { cle, reste } = analyserEnteteDocument(seg.segment)
    if (!cle) continue
    const clesDocs = clesDocumentsCorrespondantes(index, cle)
    if (clesDocs.length === 0) continue
    const entreesDoc = index.entrees.filter(e => clesDocs.includes(e.document))
    if (entreesDoc.length === 0) continue
    const candidats = analyserLocalisations(`${seg.prefixe} ${reste}`)
    for (const cand of candidats) {
      const match = chercherMeilleurMatch(entreesDoc, cand, dateRef)
      if (!match) continue
      const entree = match.entree
      const fenetre = entree.fenetre
      const statut = match.statut
      let alternative: EntreeTemporelle | null = null
      let alerte: AlerteTemporalite = 'aucune'
      let message = ''
      let joursAvantEcheance: number | undefined

      if (fenetre.applicable_au) {
        const diff = joursEntreDates(dateRef, fenetre.applicable_au)
        if (diff >= 0) joursAvantEcheance = diff
      }

      if (statut === 'a_venir') {
        alternative = trouverAlternative(index, entree, dateRef, 'predecesseur')
        const base = `À venir : applicable à compter du ${formaterDateFr(fenetre.applicable_du)}`
        if (alternative) {
          alerte = 'version_alternative'
          message = `${base} — version applicable : ${formaterAlternative(alternative, entree)}`
        } else {
          alerte = 'non_applicable'
          message = `${base} (non applicable à la date de la surveillance)`
        }
      } else if (statut === 'perimee') {
        alternative = trouverAlternative(index, entree, dateRef, 'successeur')
        const base = `Périmée : applicable jusqu'au ${formaterDateFr(fenetre.applicable_au)}`
        if (alternative) {
          alerte = 'version_alternative'
          message = `${base} — version applicable : ${formaterAlternative(alternative, entree)}`
        } else {
          alerte = 'non_applicable'
          message = `${base} (non applicable à la date de la surveillance)`
        }
      } else if (statut === 'en_vigueur') {
        if (joursAvantEcheance !== undefined && joursAvantEcheance <= seuil) {
          alerte = 'echeance_proche'
          alternative = trouverAlternative(index, entree, dateRef, 'suivant')
          const base = `Échéance proche : applicable jusqu'au ${formaterDateFr(fenetre.applicable_au)} (dans ${joursAvantEcheance} j)`
          message = alternative
            ? `${base} — version suivante : ${formaterAlternative(alternative, entree)}`
            : base
        }
      }

      resultats.push({
        document: entree.document,
        type: entree.type,
        identifiant: entree.identifiant,
        candidatType: cand.type,
        candidatIdentifiant: cand.identifiant,
        statut,
        alerte,
        fenetre: { ...fenetre },
        ...(message ? { message } : {}),
        ...(alternative ? {
          referenceAlternative: formaterAlternative(alternative, entree),
          alternative: {
            type: alternative.type,
            identifiant: alternative.identifiant,
            libelle: formaterIdentifiantEntree(alternative),
            fenetre: { ...alternative.fenetre },
          },
        } : {}),
        ...(joursAvantEcheance !== undefined ? { joursAvantEcheance } : {}),
        source: entree.source,
        ...(entree.conteneur ? { conteneur: entree.conteneur } : {}),
      })
    }
  }
  return resultats
}

/** Annote un item (copie) sans muter l'original. */
export function annoterItemTemporal<T extends Record<string, unknown>>(
  item: T,
  index: IndexTemporalChecklist,
  dateReference?: string | Date | null,
  options?: OptionsAnnotationTemporalite,
): T {
  const copie: Record<string, unknown> = { ...item }
  for (const cle of CHAMPS_TEMPORELS) delete copie[cle]
  const reference = String(
    (item as Record<string, unknown>).reference_reglementaire
    || (item as Record<string, unknown>).reference_ras14
    || '',
  )
  if (!reference) return copie as T
  const annotation = resoudreTemporaliteReference(reference, index, dateReference, options)
  if (!annotation) return copie as T
  Object.assign(copie, annotation)
  return copie as T
}

/**
 * Annote une copie complète de la hiérarchie de checklist (domaines, items,
 * sous-domaines, sous-sous-domaines). Les templates maîtres ne sont jamais
 * mutés : la copie est faite systématiquement avant annotation.
 */
export function annoterChecklistTemporalite(
  domaines: DomaineChecklist[],
  index: IndexTemporalChecklist,
  dateReference?: string | Date | null,
  options?: OptionsAnnotationTemporalite,
): DomaineChecklist[] {
  if (!Array.isArray(domaines) || domaines.length === 0) return []
  const copie = JSON.parse(JSON.stringify(domaines)) as DomaineChecklist[]
  const annoterItems = <T extends Record<string, unknown>>(items?: T[]): T[] | undefined =>
    items ? items.map(item => annoterItemTemporal(item, index, dateReference, options)) : items

  for (const domaine of copie) {
    if (domaine.items) domaine.items = annoterItems(domaine.items as unknown as Array<Record<string, unknown>>) as unknown as typeof domaine.items
    for (const sd of domaine.sousDomaines || []) {
      if (sd.items) sd.items = annoterItems(sd.items as unknown as Array<Record<string, unknown>>) as unknown as typeof sd.items
      for (const ssd of sd.sousSousDomaines || []) {
        if (ssd.items) ssd.items = annoterItems(ssd.items as unknown as Array<Record<string, unknown>>) as unknown as typeof ssd.items
      }
    }
  }
  return copie
}

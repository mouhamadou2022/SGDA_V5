import { getMappingForDomaine } from '@/lib/kitDocMapping'
import {
  detecterEnteteReglementaire,
  detecterFenetreChapitre,
  extraireNumeroBaseEntete,
  statutTemporalFenetre,
  type FenetreApplicabilite,
} from '@/lib/temporaliteReglementaire'

/** Chapitre découpé, enrichi de sa fenêtre d'applicabilité éventuelle. */
export interface ChapitreDecoupe extends FenetreApplicabilite {
  titre: string
  contenu: string
  debut: number
  /** Identifiant de l'entête (ex. « 4 BIS »). */
  identifiant?: string
}

// Helper : détecte si le texte extrait est probablement un scan (trop court ou peu de contenu)
function estProbablementScan(texte: string, nbPages: number): boolean {
  const lignes = texte.split('\n').filter(l => l.trim().length > 0)
  // Moins de 5 lignes non vides par page en moyenne → probablement un scan
  return lignes.length / Math.max(1, nbPages) < 5
}

// Rendu d'une page PDF en image PNG (dataURL) — l'IA locale LIT l'image
// (modèle de vision), au lieu d'un OCR navigateur lent et de qualité médiocre.
async function rendrePagePng(pagePdf: any, echelle = 1.5): Promise<string> {
  const viewport = pagePdf.getViewport({ scale: echelle })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible pour le rendu.')
  await pagePdf.render({ canvasContext: context, viewport }).promise
  return canvas.toDataURL('image/png')
}

// ────────────────────────────────────────────────────────────
// Texte natif pdfjs (rapide) + rendu PNG (lecture par l'IA de vision)
// ────────────────────────────────────────────────────────────
/** Charge un PDF (worker local, repli CDN) — partagé par texte et rendu. */
async function chargerPdf(blobUrl: string): Promise<{ pdf: any }> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30000)
  try {
    const response = await fetch(blobUrl, { signal: controller.signal })
    if (!response.ok) throw new Error(`Document inaccessible (HTTP ${response.status}).`)
    const arrayBuffer = await response.arrayBuffer()
    const pdfjs = await import('pdfjs-dist')
    // Worker servi en local (public/pdf.worker.min.mjs) : pas de dépendance
    // réseau/CDN — l'extraction échouait silencieusement quand le CDN était
    // injoignable. Repli CDN uniquement si le fichier local est absent.
    try {
      const local = await fetch('/pdf.worker.min.mjs', { method: 'HEAD' })
      pdfjs.GlobalWorkerOptions.workerSrc = local.ok
        ? '/pdf.worker.min.mjs'
        : `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`
    } catch {
      pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`
    }
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise
    return { pdf }
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Rend des pages en images PNG pour lecture par l'IA de vision.
 * Rapide (quelques secondes) : c'est le remplacement de l'OCR navigateur.
 * `debut` (1-based) permet l'OCR paginé des gros documents scannés :
 * on transcrit par tranches et on reprend où on s'était arrêté.
 */
export async function rendrePagesPng(blobUrl: string, maxPages = 5, debut = 1): Promise<{
  images: string[]
  nb_pages: number
  premiere_page: number
}> {
  const { pdf } = await chargerPdf(blobUrl)
  const depart = Math.min(pdf.numPages, Math.max(1, Math.floor(debut) || 1))
  const nb = Math.min(pdf.numPages - depart + 1, Math.max(1, maxPages))
  const images: string[] = []
  for (let i = 0; i < nb; i++) {
    const page = await pdf.getPage(depart + i)
    images.push(await rendrePagePng(page))
  }
  return { images, nb_pages: pdf.numPages, premiere_page: depart }
}

/**
 * Dernière page transcrite dans un texte assemblé (« --- Page N --- »),
 * 0 si aucune. Pur et testé — sert la reprise de l'OCR vision intégral.
 */
export function dernierePageLue(texte: string): number {
  let max = 0
  const re = /---\s*Page\s+(\d+)\s*---/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(texte || '')) !== null) {
    const n = Number(m[1])
    if (Number.isFinite(n) && n > max) max = n
  }
  return max
}

export async function extractTextFromPDF(blobUrl: string): Promise<{
  texte_complet: string
  chapitres: ChapitreDecoupe[]
  nb_pages: number
  /** Vrai si le document semblait scanné (peu de texte natif). */
  scan_detecte: boolean
  /** Toujours faux : l'OCR navigateur est remplacé par la vision IA (lire-document). */
  ocr_applique: boolean
}> {
  const { pdf } = await chargerPdf(blobUrl)

  // Extraction du texte natif (rapide : quelques secondes même sur gros PDF).
  // On conserve les fins de ligne signalées par pdfjs (`hasEOL`) : sans elles,
  // une page entière devenait une seule ligne et le chunking / le découpage en
  // chapitres ne voyaient ni titres de section ni numéros de paragraphe.
  const pagesTexte: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const items = (content.items || []) as Array<{ str?: string; hasEOL?: boolean }>
    const avecEol = items.some(it => it.hasEOL)
    let textePage: string
    if (avecEol) {
      const lignes: string[] = []
      let courant = ''
      const pousserLigne = () => {
        const ligne = courant.replace(/[ \t]+/g, ' ').trim()
        if (ligne) lignes.push(ligne)
        courant = ''
      }
      for (const item of items) {
        courant += item.str || ''
        if (item.hasEOL) pousserLigne()
      }
      pousserLigne()
      textePage = lignes.join('\n')
    } else {
      textePage = items.map(item => item.str || '').join(' ')
    }
    pagesTexte.push(textePage)
  }

  const texteClassique = pagesTexte.join('\n')

  // Scan détecté (peu de texte natif) : PAS d'OCR navigateur ici — c'est
  // l'agent appelant qui fait lire les pages par l'IA de vision
  // (rendrePagesPng + /api/ia/lire-document), bien plus rapide et fiable.
  const scanDetecte = estProbablementScan(texteClassique, pdf.numPages)
  if (scanDetecte) console.log('[pdfExtractor] Scan probable — lecture par IA de vision requise')

  const chapitres = decouperChapitres(texteClassique)
  return { texte_complet: texteClassique, chapitres, nb_pages: pdf.numPages, scan_detecte: scanDetecte, ocr_applique: false }
}

/**
 * Extrait le numéro (arabe ou romain) depuis un titre de chapitre.
 * Ex: "CHAPITRE 3 - Pistes" → "3", "CHAPITRE IV" → "4", "CHAPTIRE 4 BIS" → "4"
 * (le numéro de base sert au mapping par domaine ; le suffixe BIS/TER distingue
 * les versions temporelles).
 */
function extraireNumeroChapitre(titre: string): string | null {
  return extraireNumeroBaseEntete(titre)
}

function construireChapitre(titre: string, contenu: string, debut: number, identifiant?: string): ChapitreDecoupe {
  const fenetre = detecterFenetreChapitre(titre, contenu)
  return {
    titre,
    contenu,
    debut,
    ...(identifiant ? { identifiant } : {}),
    ...(fenetre || {}),
  }
}

/** Heuristique historique (documents dont le texte n'a pas de fins de ligne internes). */
function decouperChapitresHistorique(texte: string): ChapitreDecoupe[] {
  const chapitres: ChapitreDecoupe[] = []
  // CHAPITRE/CHAPTER/Section/Titre + nombre ou chiffre romain, OU article/annexe numéroté
  const regex = /(?:CHAPITRE|CHAPTER|Section|Chapitre|TITRE|Titre|Article|ANNEXE|Annexe)\s+([IVXLCDM]+|\d+(?:[\.\d]*)?)[\.\s:]*[—\-–]?\s*(.+)?$/gmi
  let match
  let dernierIndex = 0
  let dernierTitre = 'Préambule'
  while ((match = regex.exec(texte)) !== null) {
    if (match.index > dernierIndex) {
      chapitres.push(construireChapitre(
        dernierTitre,
        texte.slice(dernierIndex, match.index).trim(),
        dernierIndex,
      ))
    }
    dernierTitre = `${match[0].trim().replace(/[:—\-–]\s*$/, '')}`
    dernierIndex = match.index
  }
  if (dernierIndex < texte.length) {
    chapitres.push(construireChapitre(
      dernierTitre,
      texte.slice(dernierIndex).trim(),
      dernierIndex,
    ))
  }
  return chapitres
}

/**
 * Un vrai titre de chapitre (début de ligne) ne doit être ni un en-tête de
 * page, ni une entrée de table des matières, ni un renvoi en pleine phrase
 * (« voir le RAS 14, Volume I, / Chapitre 9. »).
 */
function estTitreChapitrePertinent(ligne: string, titre: string, ligneSuivante: string): boolean {
  if (/Page\s+\d+\s+de\s+\d+|Edition\s*:|Date\s*:|Amendement\s+n\s*°/i.test(ligne)) return false
  if (/\.{5,}/.test(ligne) || /\.{5,}/.test(ligneSuivante)) return false
  if (/[;•]/.test(ligne) || /:\s*$/.test(ligne)) return false
  const t = titre.trim()
  if (!t || /^[,;:§]/.test(t)) return false
  if (/^(du|de |des |au |aux |dans |contient|donne|fournit|indique|est |sont |prévoit|exige|relatif|concernant|pour |vers |sur |et |ne |n’|s’|à )/i.test(t)) return false
  if (/^\d/.test(t) || t.length > 140) return false
  return true
}

/** Découpage en chapitres sur un texte à fins de ligne (une ligne PDF = une ligne). */
function decouperChapitresLignes(texte: string): ChapitreDecoupe[] {
  const lignes = texte.split('\n')
  const debutsLigne: number[] = []
  {
    let p = 0
    for (const l of lignes) { debutsLigne.push(p); p += l.length + 1 }
  }
  const chapitres: ChapitreDecoupe[] = []
  let dernierIndex = 0
  let dernierTitre = 'Préambule'
  let dernierIdentifiant: string | undefined

  for (let iLigne = 0; iLigne < lignes.length; iLigne++) {
    const brute = (lignes[iLigne] || '').trim()
    if (!brute) continue
    const entete = detecterEnteteReglementaire(brute)
    if (!entete) continue
    const ligne = entete.ligneNormalisee
    const titre = entete.titre
    const suivante = (lignes[iLigne + 1] || '').trim()
    if (!estTitreChapitrePertinent(ligne, titre, suivante)) continue
    // Titre coupé sur la ligne suivante (ex. « CHAPITRE 4. ... DES » / « OBSTACLES »).
    const suiteTitre = /^[A-ZÀ-Ý][A-ZÀ-Ý0-9 ’'\-]{1,60}$/.test(suivante) ? suivante : ''
    const index = debutsLigne[iLigne]
    if (index > dernierIndex) {
      chapitres.push(construireChapitre(
        dernierTitre,
        texte.slice(dernierIndex, index).trim(),
        dernierIndex,
        dernierIdentifiant,
      ))
    }
    const ligneTitre = (suiteTitre ? `${ligne} ${suiteTitre}` : ligne).replace(/[ \t]+/g, ' ').trim()
    dernierTitre = `${ligneTitre.replace(/[:—\-–]\s*$/, '')}`
    dernierIdentifiant = entete.identifiant
    dernierIndex = index
  }
  if (dernierIndex < texte.length) {
    chapitres.push(construireChapitre(
      dernierTitre,
      texte.slice(dernierIndex).trim(),
      dernierIndex,
      dernierIdentifiant,
    ))
  }
  return chapitres
}

export function decouperChapitres(texte: string): ChapitreDecoupe[] {
  const chapitres = decouperChapitresLignes(texte)
  // Ancien format (une ligne par page, sans fins de ligne internes) : repli sur
  // l'heuristique historique pour ne pas casser les documents déjà ingérés.
  const lignesLongues = texte.split('\n').some(l => l.length > 2000)
  if (chapitres.length <= 1 && lignesLongues) return decouperChapitresHistorique(texte)
  return chapitres
}

export interface FiltreTemporelOptions {
  /** Date de référence (AAAA-MM-JJ, Date ou texte français). Défaut : aujourd'hui. */
  date_reference?: string | Date | null
  /** Conserver aussi les versions périmées / à venir (désactive le filtre). */
  inclure_non_applicables?: boolean
}

/** Vrai si le chapitre est applicable à la date de référence (ou sans fenêtre). */
function chapitreApplicable(
  chapitre: FenetreApplicabilite,
  options: FiltreTemporelOptions = {},
): boolean {
  if (options.inclure_non_applicables) return true
  if (!chapitre.applicable_du && !chapitre.applicable_au) return true
  const statut = statutTemporalFenetre(chapitre, options.date_reference)
  return statut === 'en_vigueur' || statut === 'inconnu'
}

/**
 * Filtre les chapitres en utilisant le mapping structuré (kitDocMapping.ts).
 * Cherche les numéros de chapitre exacts définis par domaine plutôt que des mots-clés.
 * Les versions temporelles non applicables à la date de référence sont écartées
 * (ex. « CHAPITRE 4 BIS » à venir) tout en conservant le numéro de base.
 */
export function filtrerChapitresParMapping(
  chapitres: ChapitreDecoupe[],
  domaine: string,
  type_entite: 'aerodrome' | 'helistation' | 'mixte' | 'tous',
  options: FiltreTemporelOptions = {},
): { textes: string[]; numerosTrouves: string[] } {
  const mapping = getMappingForDomaine(domaine, type_entite === 'helistation' ? 'helistation' : 'aerodrome')
  if (!mapping) return { textes: [], numerosTrouves: [] }

  const numerosAttendus = new Set<string>()
  for (const source of mapping.sources) {
    if (source.chapitre) {
      const nums = Array.isArray(source.chapitre) ? source.chapitre : [source.chapitre]
      nums.forEach(n => numerosAttendus.add(n))
    }
  }

  if (numerosAttendus.size === 0) return { textes: [], numerosTrouves: [] }

  const resultats: string[] = []
  const trouves: string[] = []
  for (const chapitre of chapitres) {
    if (!chapitreApplicable(chapitre, options)) continue
    const num = extraireNumeroChapitre(chapitre.titre)
    if (num && numerosAttendus.has(num)) {
      resultats.push(`--- ${chapitre.titre} ---\n${chapitre.contenu}`)
      trouves.push(num)
    }
  }
  return { textes: resultats, numerosTrouves: trouves }
}

export function filtrerChapitresParDomaine(
  chapitres: ChapitreDecoupe[],
  domaine: string,
  type_entite: 'aerodrome' | 'helistation' | 'mixte' | 'tous',
  options: FiltreTemporelOptions = {},
): string[] {
  const motsCles: Record<string, string[]> = {
    PHY: ['chaussée', 'piste', 'voie de circulation', 'aire de trafic', 'surface', 'pavement', 'runway', 'taxiway', 'strip', 'résistance', 'portance', 'friction', 'revêtement', 'chaussée', 'drainage', 'déclivité', 'pente', 'accotement', 'shoulder', 'gradient', 'bearing strength'],
    OLS: ['obstacle', 'surface de limitation', 'cône d\'approche', 'surface de dégagement', 'obstacle limitation', 'transitional surface', 'approach surface', 'inner horizontal', 'conical surface', 'limitation', 'degagement', 'obstacle free', 'zone dégagée', 'funnel'],
    OPS: ['exploitation', 'opération', 'procédure', 'operation', 'procedure', 'vol', 'flight', 'décollage', 'atterrissage', 'take-off', 'landing', 'circulation', 'traffic', 'manœuvre', 'manoeuvre', 'hélicoptère', 'helicopter', 'approche', 'départ', 'departure'],
    ELEC: ['électrique', 'electrical', 'éclairage', 'lighting', 'câble', 'cable', 'alimentation', 'power supply', 'générateur', 'generator', 'lumière', 'light', 'phare', 'balisage lumineux', 'aéronautique', 'aeronautical ground light', 'électricité', 'electricity'],
    RA: ['animalier', 'wildlife', 'oiseau', 'bird', 'faune', 'fauna', 'risque', 'risk', 'fray', 'strike', 'animal', 'danger', 'atténuation', 'mitigation', 'contrôle', 'control', 'chasse', 'effarouchement'],
    MFP: ['marque', 'marking', 'feu', 'light', 'panneau', 'sign', 'balise', 'beacon', 'signalisation', 'marquage', 'balisage', 'indicateur', 'wind cone', 'manche à air', 'signal', 'painted', 'strip'],
    SLI: ['sauvetage', 'incendie', 'rescue', 'fire fighting', 'extincteur', 'extinguisher', 'véhicule', 'vehicle', 'RFFS', 'crash', 'urgence', 'emergency', 'pompier', 'firefighter', 'mousse', 'foam', 'intervention', 'first aid', 'secours'],
    SGS: ['sécurité', 'safety', 'management', 'gestion', 'sms', 'risk management', 'policy', 'politique', 'assurance', 'promotion', 'sécurité', 'danger', 'risque', 'risk', 'occurrence', 'compte rendu', 'reporting', 'prévention', 'prevention', 'culture'],
  }
  const domainMotsCles = motsCles[domaine] || [domaine.toLowerCase()]
  const chapitreTextes: string[] = []
  for (const chapitre of chapitres) {
    if (!chapitreApplicable(chapitre, options)) continue
    const bas = chapitre.contenu.toLowerCase()
    const correspond = domainMotsCles.some(mc => bas.includes(mc.toLowerCase()))
    if (correspond) {
      chapitreTextes.push(`--- ${chapitre.titre} ---\n${chapitre.contenu}`)
    }
  }
  return chapitreTextes
}


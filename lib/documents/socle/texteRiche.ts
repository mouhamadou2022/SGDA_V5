// lib/documents/socle/texteRiche.ts
// Conversion du HTML de l'éditeur riche vers le modèle de blocs des rapports
// (PDF / Word), remplacement de texte sûr et statistiques de rédaction.
// Fonctions pures côté contenu : aucune écriture de données métier.

import {
  SECTIONS_RAPPORT_SURVEILLANCE,
  lireSectionsPersonnalisees,
  lireValeurSection,
} from './documentNormalise'
import { texteBrutHtml } from './texte'
import type {
  AlignementTexte,
  BlocEncadre,
  BlocParagraphe,
  BlocPuces,
  BlocRapportIA,
  BlocSousTitre,
  BlocTableau,
  MarqueTexte,
  SegmentTexte,
} from '../rapports/modele'

const ALIGNEMENTS: readonly AlignementTexte[] = ['left', 'center', 'right', 'justify']

function estAlignement(valeur: string | null | undefined): valeur is AlignementTexte {
  return !!valeur && (ALIGNEMENTS as readonly string[]).includes(valeur)
}

/** Normalise une couleur CSS (#abc, #rrggbb, rgb()/rgba()) en #rrggbb. */
export function normaliserCouleurCss(valeur: string | null | undefined): string | undefined {
  const brut = String(valeur ?? '').trim()
  if (!brut) return undefined
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(brut)
  if (hex) {
    const h = hex[1]
    if (h.length === 3) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase()
    return `#${h.toLowerCase()}`
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(brut)
  if (rgb) {
    const composantes = [rgb[1], rgb[2], rgb[3]].map(n => Math.max(0, Math.min(255, Number(n))))
    if (composantes.every(Number.isFinite)) {
      return `#${composantes.map(n => n.toString(16).padStart(2, '0')).join('')}`
    }
  }
  return undefined
}

function marquesEgales(a?: MarqueTexte, b?: MarqueTexte): boolean {
  return JSON.stringify(a ?? {}) === JSON.stringify(b ?? {})
}

function ajouterSegments(destination: SegmentTexte[], segments: SegmentTexte[]): void {
  for (const seg of segments) {
    if (!seg.texte) continue
    const dernier = destination[destination.length - 1]
    if (dernier && marquesEgales(dernier.marques, seg.marques)) {
      dernier.texte += seg.texte
    } else {
      destination.push({
        texte: seg.texte,
        ...(seg.marques && Object.keys(seg.marques).length > 0 ? { marques: { ...seg.marques } } : {}),
      })
    }
  }
}

/** Extrait les segments inline (gras, italique, couleurs, liens…) d'un nœud DOM. */
export function extraireSegmentsHtml(html: string): SegmentTexte[] {
  if (typeof DOMParser === 'undefined') {
    const texte = texteBrutHtml(html)
    return texte ? [{ texte }] : []
  }
  const doc = new DOMParser().parseFromString(`<div id="__segments">${html || ''}</div>`, 'text/html')
  const racine = doc.getElementById('__segments') || doc.body
  const segments: SegmentTexte[] = []
  ajouterSegments(segments, extraireSegmentsNoeud(racine, {}))
  return segments
}

function longueurEnPoints(valeur: string | null | undefined): number | undefined {
  const brut = String(valeur ?? '').trim().toLowerCase()
  const m = /^(-?\d+(?:\.\d+)?)\s*(pt|px|em|rem)?$/.exec(brut)
  if (!m) return undefined
  const nombre = Number(m[1])
  if (!Number.isFinite(nombre)) return undefined
  const unite = m[2] || 'pt'
  if (unite === 'pt') return nombre
  if (unite === 'px') return nombre * 0.75
  if (unite === 'em' || unite === 'rem') return nombre * 12
  return nombre
}

function policeDepuisStyle(valeur: string): string | undefined {
  const premiere = valeur.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '').trim()
  return premiere && premiere.length <= 60 ? premiere : undefined
}

function extraireSegmentsNoeud(noeud: Node, marquesHeritees: MarqueTexte): SegmentTexte[] {
  if (noeud.nodeType === 3) {
    const texte = noeud.nodeValue || ''
    if (!texte) return []
    const marques = { ...marquesHeritees }
    return [{ texte, ...(Object.keys(marques).length > 0 ? { marques } : {}) }]
  }
  if (noeud.nodeType !== 1) return []
  const el = noeud as HTMLElement
  const tag = el.tagName.toLowerCase()
  if (tag === 'script' || tag === 'style') return []
  if (tag === 'br') return [{ texte: '\n' }]

  const marques: MarqueTexte = { ...marquesHeritees }
  if (tag === 'strong' || tag === 'b') marques.gras = true
  if (tag === 'em' || tag === 'i') marques.italique = true
  if (tag === 'u' || tag === 'ins') marques.souligne = true
  if (tag === 's' || tag === 'strike' || tag === 'del') marques.barre = true
  if (tag === 'sub') marques.indice = true
  if (tag === 'sup') marques.exposant = true
  if (tag === 'a') {
    const href = el.getAttribute('href') || ''
    if (/^(https?:\/\/|mailto:|\/)/i.test(href.trim())) marques.lien = href.trim()
  }

  if (tag === 'strong' || tag === 'b' || tag === 'span' || tag === 'font' || tag === 'mark') {
    const poids = el.style.fontWeight
    if (poids === 'bold' || poids === 'bolder' || Number(poids) >= 600) marques.gras = true
    if (el.style.fontStyle === 'italic' || el.style.fontStyle === 'oblique') marques.italique = true
    const deco = `${el.style.textDecoration || ''} ${el.style.textDecorationLine || ''}`.toLowerCase()
    if (deco.includes('underline')) marques.souligne = true
    if (deco.includes('line-through')) marques.barre = true
    if (tag === 'font') {
      const face = el.getAttribute('color')
      if (face) { const c = normaliserCouleurCss(face); if (c) marques.couleur = c }
    }
    const couleur = normaliserCouleurCss(el.style.color)
    if (couleur) marques.couleur = couleur
    const fond = normaliserCouleurCss(el.style.backgroundColor)
      || (tag === 'mark' ? normaliserCouleurCss(el.getAttribute('data-color')) : undefined)
    if (fond) marques.fond = fond
    const famille = policeDepuisStyle(el.style.fontFamily || el.getAttribute('face') || '')
    if (famille) marques.police = famille
    const taille = longueurEnPoints(el.style.fontSize)
    if (taille && taille >= 4 && taille <= 144) marques.taille = taille
  }

  const resultat: SegmentTexte[] = []
  for (const enfant of Array.from(el.childNodes)) {
    ajouterSegments(resultat, extraireSegmentsNoeud(enfant, marques))
  }
  return resultat
}

function texteSegments(segments: SegmentTexte[]): string {
  return segments
    .map(s => s.texte)
    .join('')
    .replace(/[ \t]*\n[ \t]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function alignementDe(el: HTMLElement): AlignementTexte | undefined {
  const style = (el.style.textAlign || '').toLowerCase()
  if (estAlignement(style)) return style
  const attr = (el.getAttribute('align') || '').toLowerCase()
  if (estAlignement(attr)) return attr
  return undefined
}

function interligneDe(el: HTMLElement): number | undefined {
  const brut = (el.style.lineHeight || '').trim().toLowerCase()
  if (!brut || brut === 'normal') return undefined
  const m = /^(\d+(?:\.\d+)?)(px|pt|em|rem|%)?$/.exec(brut)
  if (!m) return undefined
  const valeur = Number(m[1])
  if (!Number.isFinite(valeur) || valeur <= 0) return undefined
  const unite = m[2] || ''
  let multiplicateur = valeur
  if (unite === '%') multiplicateur = valeur / 100
  else if (unite === 'px') multiplicateur = valeur / 16
  else if (unite === 'pt') multiplicateur = valeur / 12
  else if (unite === 'em' || unite === 'rem') multiplicateur = valeur
  if (multiplicateur < 0.7 || multiplicateur > 4) return undefined
  return Math.round(multiplicateur * 100) / 100
}

function blocParagraphe(
  segments: SegmentTexte[],
  alignement?: AlignementTexte,
  espacement?: { interligne?: number; espaceAvant?: number; espaceApres?: number },
): BlocParagraphe | null {
  const texte = texteSegments(segments)
  if (!texte) return null
  return {
    type: 'paragraphe',
    texte,
    segments,
    ...(alignement ? { alignement } : {}),
    ...(espacement?.interligne ? { interligne: espacement.interligne } : {}),
    ...(espacement?.espaceAvant !== undefined ? { espaceAvant: espacement.espaceAvant } : {}),
    ...(espacement?.espaceApres !== undefined ? { espaceApres: espacement.espaceApres } : {}),
  }
}

function collecterListe(el: HTMLElement, niveau: number, resultat: {
  items: string[]
  itemsSegments: SegmentTexte[][]
  niveaux: number[]
}): void {
  const enfants = Array.from(el.children).filter(c => c.tagName.toLowerCase() === 'li')
  for (const li of enfants) {
    const segments: SegmentTexte[] = []
    const listesImbriquees: HTMLElement[] = []
    for (const enfant of Array.from(li.childNodes)) {
      if (enfant.nodeType === 1) {
        const tag = (enfant as HTMLElement).tagName.toLowerCase()
        if (tag === 'ul' || tag === 'ol') {
          listesImbriquees.push(enfant as HTMLElement)
          continue
        }
      }
      ajouterSegments(segments, extraireSegmentsNoeud(enfant, {}))
    }
    const texte = texteSegments(segments)
    if (texte) {
      resultat.items.push(texte)
      resultat.itemsSegments.push(segments)
      resultat.niveaux.push(niveau)
    }
    for (const sousListe of listesImbriquees) {
      collecterListe(sousListe, niveau + 1, resultat)
    }
  }
}

function extraireTableau(el: HTMLElement): BlocTableau | null {
  const lignesBrutes = Array.from(el.querySelectorAll('tr'))
  if (lignesBrutes.length === 0) return null
  const lignes = lignesBrutes
    .map(tr => Array.from(tr.children)
      .filter(c => ['td', 'th'].includes(c.tagName.toLowerCase()))
      .map(c => texteBrutHtml(c.innerHTML).replace(/\s+/g, ' ').trim()))
  const nettoyees = lignes.filter(l => l.some(c => c !== ''))
  if (nettoyees.length === 0) return null
  // Dans les rapports institutionnels, la première ligne sert toujours d'en-tête
  // (TipTap insère un en-tête par défaut ; les anciens tableaux sans <th> aussi).
  const entetes = nettoyees[0]
  const corps = nettoyees.slice(1)
  const nbCols = Math.max(entetes.length, ...corps.map(l => l.length), 1)
  const completer = (ligne: string[]) => Array.from({ length: nbCols }, (_, i) => ligne[i] ?? '')
  return {
    type: 'tableau',
    entetes: completer(entetes),
    lignes: corps.map(completer),
  }
}

function convertirEnBlocs(racine: Node, blocs: BlocRapportIA[]): void {
  if (racine.nodeType === 3) {
    const brut = racine.nodeValue || ''
    if (!brut.trim()) return
    const morceaux = brut.replace(/\r\n/g, '\n').split(/\n\s*\n+/).map(m => m.trim()).filter(Boolean)
    for (const morceau of morceaux) {
      const bloc = blocParagraphe([{ texte: morceau }])
      if (bloc) blocs.push(bloc)
    }
    return
  }
  if (racine.nodeType !== 1) return
  const el = racine as HTMLElement
  const tag = el.tagName.toLowerCase()

  switch (tag) {
    case 'p': {
      const espaceAvant = longueurEnPoints(el.style.marginTop)
      const espaceApres = longueurEnPoints(el.style.marginBottom)
      const bloc = blocParagraphe(extraireSegmentsNoeud(el, {}), alignementDe(el), {
        interligne: interligneDe(el),
        ...(espaceAvant !== undefined ? { espaceAvant } : {}),
        ...(espaceApres !== undefined ? { espaceApres } : {}),
      })
      if (bloc) blocs.push(bloc)
      return
    }
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      const texte = texteBrutHtml(el.innerHTML).trim()
      if (texte) {
        const bloc: BlocSousTitre = { type: 'sousTitre', texte }
        blocs.push(bloc)
      }
      return
    }
    case 'ul':
    case 'ol': {
      const liste = { items: [] as string[], itemsSegments: [] as SegmentTexte[][], niveaux: [] as number[] }
      collecterListe(el, 0, liste)
      if (liste.items.length > 0) {
        const bloc: BlocPuces = {
          type: 'puces',
          items: liste.items,
          itemsSegments: liste.itemsSegments,
          ordonnee: tag === 'ol',
          niveaux: liste.niveaux,
        }
        blocs.push(bloc)
      }
      return
    }
    case 'table': {
      const tableau = extraireTableau(el)
      if (tableau) {
        if (tableau.entetes.length > 0) blocs.push(tableau)
      }
      return
    }
    case 'blockquote': {
      const texte = texteSegments(extraireSegmentsNoeud(el, {}))
      if (texte) {
        const bloc: BlocEncadre = { type: 'encadre', texte, ton: 'info' }
        blocs.push(bloc)
      }
      return
    }
    case 'div':
    case 'section':
    case 'article':
    case 'main':
    case 'body':
    case 'thead':
    case 'tbody':
    case 'tr':
    case 'td':
    case 'th': {
      for (const enfant of Array.from(el.childNodes)) convertirEnBlocs(enfant, blocs)
      return
    }
    case 'br':
    case 'hr':
    case 'script':
    case 'style':
      return
    default: {
      // Balise inline isolée au niveau racine : regroupée dans un paragraphe.
      const segments = extraireSegmentsNoeud(el, {})
      const bloc = blocParagraphe(segments, alignementDe(el))
      if (bloc) blocs.push(bloc)
    }
  }
}

/** Convertit le HTML de l'éditeur riche en blocs normalisés (paragraphes, listes, tableaux…). */
export function htmlRicheVersBlocs(html: string | null | undefined): BlocRapportIA[] {
  const source = String(html ?? '').trim()
  if (!source) return []
  if (typeof DOMParser === 'undefined') {
    const texte = texteBrutHtml(source)
    return texte ? [{ type: 'paragraphe', texte }] : []
  }
  const doc = new DOMParser().parseFromString(`<div id="__blocs">${source}</div>`, 'text/html')
  const racine = doc.getElementById('__blocs') || doc.body
  const blocs: BlocRapportIA[] = []
  for (const enfant of Array.from(racine.childNodes)) convertirEnBlocs(enfant, blocs)
  if (blocs.length === 0) {
    const texte = texteBrutHtml(source)
    if (texte) blocs.push({ type: 'paragraphe', texte })
  }
  return blocs
}

/**
 * Remplace un texte dans un fragment HTML sans toucher aux balises ni aux attributs.
 * Le remplacement est inséré comme texte brut (jamais interprété comme HTML).
 */
export function remplacerTexteHtml(
  html: string,
  recherche: string,
  remplacement: string,
  tout = true,
): { html: string; remplacements: number } {
  const source = String(html ?? '')
  if (!recherche) return { html: source, remplacements: 0 }
  if (typeof DOMParser === 'undefined') return { html: source, remplacements: 0 }
  const doc = new DOMParser().parseFromString(`<div id="__remplacement">${source}</div>`, 'text/html')
  const racine = doc.getElementById('__remplacement') || doc.body
  const rechercheMin = recherche.toLowerCase()
  let remplacements = 0

  const remplacerDansTexte = (texte: string): string => {
    let resultat = ''
    let curseur = 0
    const texteMin = texte.toLowerCase()
    while (curseur <= texte.length) {
      if (!tout && remplacements > 0) {
        resultat += texte.slice(curseur)
        break
      }
      const idx = texteMin.indexOf(rechercheMin, curseur)
      if (idx === -1) {
        resultat += texte.slice(curseur)
        break
      }
      resultat += texte.slice(curseur, idx) + remplacement
      curseur = idx + recherche.length
      remplacements++
    }
    return resultat
  }

  const parcourir = (noeud: Node): void => {
    if (!tout && remplacements > 0) return
    if (noeud.nodeType === 3) {
      const valeur = noeud.nodeValue || ''
      if (valeur.toLowerCase().includes(rechercheMin)) {
        noeud.nodeValue = remplacerDansTexte(valeur)
      }
      return
    }
    if (noeud.nodeType !== 1) return
    const tag = (noeud as HTMLElement).tagName.toLowerCase()
    if (tag === 'script' || tag === 'style') return
    for (const enfant of Array.from(noeud.childNodes)) parcourir(enfant)
  }

  parcourir(racine)
  return { html: racine.innerHTML, remplacements }
}

export interface StatistiquesRedaction {
  mots: number
  caracteres: number
  paragraphes: number
  tempsLectureMin: number
}

/** Statistiques de rédaction sur les sections rédigées (hors annexes générées). */
export function statistiquesSectionsRapport(sections: Record<string, unknown> | null | undefined): StatistiquesRedaction {
  let mots = 0
  let caracteres = 0
  let paragraphes = 0
  const ajouterHtml = (html: string) => {
    if (!html) return
    const texte = texteBrutHtml(html)
    if (!texte) return
    const nbMots = texte.split(/\s+/).filter(Boolean).length
    mots += nbMots
    caracteres += texte.length
    const blocs = html.match(/<(p|li|h[1-6])\b/gi)?.length || 0
    paragraphes += blocs > 0 ? blocs : (texte.split(/\n+/).filter(Boolean).length || 1)
  }
  for (const def of SECTIONS_RAPPORT_SURVEILLANCE) {
    if (def.generee || def.annexe) continue
    ajouterHtml(lireValeurSection(sections as Record<string, any>, def.id))
  }
  for (const section of lireSectionsPersonnalisees(sections)) {
    ajouterHtml(section.contenu)
  }
  return {
    mots,
    caracteres,
    paragraphes,
    tempsLectureMin: mots > 0 ? Math.max(1, Math.round(mots / 200)) : 0,
  }
}

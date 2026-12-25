// lib/services/pdfRapport.ts
// Bibliothèque de rendu PDF NATIF partagé — style ANACIM institutionnel
// (Times, accent ambre, couverture, sections soulignées, tables).
// Palette « papier » SGDA : miroir en RGB des tokens --doc-* (app/styles/design-system.css).
// Reprend le langage de design validé du bulletin mensuel (bulletinMensuel.ts)
// pour tous les exports PDF : rapport de surveillance, rapport d'événement,
// registres, checklist. Texte réel (searchable), pagination automatique,
// fichiers légers — contrairement à html2canvas (image tronquée / lourde).

'use client'

import { textePdf } from '@/lib/pdfText'
import { ACCENT_PDF_RGB, lireBrandingPdf } from '@/lib/parametres/branding'
import { lireApparenceCachee } from '@/lib/preferences'
import { PALETTE_DOCUMENT, couleurScoreDocument } from '@/lib/documents/studio/theme'
import { normaliserCouleurCss } from '@/lib/documents/socle/texteRiche'
import type { AlignementTexte, MarqueTexte, SegmentTexte } from '@/lib/documents/rapports/modele'

export type RGB = [number, number, number]

function hexVersRgb(couleur: string | undefined): RGB | null {
  const hex = normaliserCouleurCss(couleur)
  if (!hex) return null
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
}

function policeSegment(marques: MarqueTexte): 'normal' | 'bold' | 'italic' | 'bolditalic' {
  if (marques.gras && marques.italique) return 'bolditalic'
  if (marques.gras) return 'bold'
  if (marques.italique) return 'italic'
  return 'normal'
}

function famillePdf(police?: string): 'times' | 'helvetica' | 'courier' {
  const nom = (police || '').toLowerCase()
  if (/courier|consolas|mono/.test(nom)) return 'courier'
  if (/arial|calibri|verdana|tahoma|segoe|helvetica|sans/.test(nom)) return 'helvetica'
  return 'times'
}

export const PDF_COLORS: Record<string, RGB> = {
  primary: [0x96, 0x5f, 0x10],
  green: [0x0b, 0x7a, 0x54],
  red: [0xbd, 0x34, 0x34],
  amber: [0x94, 0x5c, 0x0c],
  blue: [0x1a, 0x63, 0xc2],
  gray: [0x48, 0x56, 0x6e],
  dark: [0x0d, 0x17, 0x26],
  lightGreenBg: [0xe7, 0xf2, 0xee],
  greenBorder: [0xb9, 0xd9, 0xcc],
  lightRedBg: [0xf8, 0xeb, 0xeb],
  redBorder: [0xe9, 0xc2, 0xc2],
  lightAmberBg: [0xf3, 0xee, 0xe5],
  amberBorder: [0xe2, 0xd0, 0xb6],
  lightBlueBg: [0xe9, 0xf0, 0xfb],
  blueBorder: [0xbf, 0xd3, 0xf0],
}

export interface PdfRapportOptions {
  orientation?: 'portrait' | 'landscape'
  margin?: number
  /** Marge supérieure du contenu (pour laisser la place à un en-tête). */
  marginTop?: number
}

export interface TableOptions {
  head?: string[][]
  body: (string | number)[][]
  columnStyles?: Record<number, Record<string, any>>
  headStyles?: Record<string, any>
  bodyStyles?: Record<string, any>
  fontSize?: number
  headFontSize?: number
  tableWidth?: number
  didParseCell?: (d: any) => void
}

export interface CoverPageOptions {
  titre: string
  sousTitre?: string
  ref?: string
  meta?: Array<[string, string]>
  confidentialite?: string
  /** En-tête institutionnel personnalisé (ministère / direction). */
  ministere?: string
  direction?: string
  /** Logo à afficher en page de garde (data URL). `null` = pas de logo. */
  logoDataUrl?: string | null
  /** Emblème AERORISQ (data URL) pour le co-branding en pied de garde. */
  logoAerorisqDataUrl?: string | null
  /** Taille du titre principal de couverture en points (défaut 20). */
  titreSize?: number
  /** Taille du sous-titre de couverture en points (défaut 13). */
  sousTitreSize?: number
  /** Taille des métadonnées de couverture en points (défaut 10.5). */
  metaSize?: number
  /** Surtitre affiché dans la carte titre de la page de garde. */
  surtitre?: string
  /** Lignes de l'équipe d'inspection affichées sur la page de garde. */
  equipe?: string[]
  /** Drapeau du Sénégal (data URL) pour la hiérarchie institutionnelle. */
  drapeauDataUrl?: string | null
}

export interface ParagraphOptions {
  color?: RGB
  bold?: boolean
  italic?: boolean
  indent?: number
  maxWidth?: number
}

export async function creerRapportPdf(options: PdfRapportOptions = {}) {
  const { default: jsPDF } = await import('jspdf')
  const { applyPlugin } = await import('jspdf-autotable')
  applyPlugin(jsPDF as any)

  // Accent de l'apparence courante, isolé par document (pas de mutation de la
  // palette globale partagée entre deux rapports d'une même session).
  const accentPdf = ACCENT_PDF_RGB[lireApparenceCachee().accent]
  const primary: RGB = accentPdf ? [...accentPdf] as RGB : PDF_COLORS.primary

  const landscape = options.orientation === 'landscape'
  const doc = new jsPDF(landscape ? 'l' : 'p', 'mm', 'a4')
  const pageW = landscape ? 297 : 210
  const pageH = landscape ? 210 : 297
  const margin = options.margin ?? 18
  const marginTop = options.marginTop ?? margin
  const contentW = pageW - margin * 2
  // Réserve plus d'espace en pied de page (référence + mention + co-branding).
  const footerY = pageH - 16
  let page = 1
  let y = marginTop

  const api = {
    get doc() { return doc },
    get page() { return page },
    get y() { return y },
    setY(v: number) { y = v },
    get contentW() { return contentW },
    get pageW() { return pageW },
    get pageH() { return pageH },
    get margin() { return margin },

    addPage() {
      doc.addPage()
      page++
      y = marginTop
    },

    ensure(needed: number) {
      if (y + needed > footerY - 5) {
        doc.addPage()
        page++
        y = marginTop
      }
    },

    wrapped(text: string, size: number, maxWidth = contentW, bold = false): string[] {
      // Mesure avec la police/taille réelle + texte assaini (sinon débordements
      // marge droite et glyphes corrompus — cf. fiche briefing GOTT).
      doc.setFont('times', bold ? 'bold' : 'normal')
      doc.setFontSize(size)
      return doc.splitTextToSize(textePdf(text), maxWidth).map(String)
    },

    paragraph(text: string, size = 10.5, opts: ParagraphOptions = {}) {
      const lines = api.wrapped(text, size, (opts.maxWidth ?? contentW) - (opts.indent || 0))
      const lineH = size * 0.45
      for (const line of lines) {
        api.ensure(lineH)
        doc.setFont('times', opts.bold ? 'bold' : opts.italic ? 'italic' : 'normal')
        doc.setFontSize(size)
        doc.setTextColor(...(opts.color || PDF_COLORS.dark))
        doc.text(line, margin + (opts.indent || 0), y)
        y += lineH
      }
      y += 1.5
      return y
    },

    sectionTitle(text: string, opts: { small?: boolean; size?: number } = {}) {
      const taille = opts.size ?? (opts.small ? 11 : 13)
      api.ensure(Math.max(14, taille * 1.05))
      doc.setFont('times', 'bold')
      doc.setFontSize(taille)
      doc.setTextColor(...primary)
      const titrePlan = textePdf(text)
      doc.text(titrePlan, margin, y)
      y += 2
      doc.setDrawColor(...primary)
      doc.setLineWidth(0.4)
      doc.line(margin, y, pageW - margin, y)
      y += 6
      // Signet PDF (volet navigation) pour chaque titre de section.
      try {
        ;(doc as any).outline?.add(null, titrePlan, { pageNumber: page })
      } catch { /* signets facultatifs */ }
      return y
    },

    subHeading(text: string, opts: { color?: RGB; size?: number } = {}) {
      const taille = opts.size ?? 10.5
      api.ensure(Math.max(8, taille * 0.75))
      doc.setFont('times', 'bold')
      doc.setFontSize(taille)
      doc.setTextColor(...(opts.color || primary))
      doc.text(textePdf(text), margin, y)
      y += 4.5 * (taille / 10.5)
      return y
    },

    bulletList(items: string[], size = 9.5) {
      const lineH = size * 0.45
      for (const item of items) {
        const lines = api.wrapped(`•  ${item}`, size, contentW - 6)
        for (const line of lines) {
          api.ensure(lineH)
          doc.setFont('times', 'normal')
          doc.setFontSize(size)
          doc.setTextColor(...PDF_COLORS.dark)
          doc.text(line, margin + 4, y)
          y += lineH
        }
        y += 0.8
      }
      y += 1.5
      return y
    },

    /**
     * Paragraphe riche : segments inline (gras, italique, souligné, barré,
     * couleur, surlignage, lien) avec retour à la ligne, alignement et pagination.
     */
    richParagraph(
      segments: SegmentTexte[],
      size = 10.5,
      opts: {
        alignement?: AlignementTexte
        color?: RGB
        maxWidth?: number
        indent?: number
        italic?: boolean
        interligne?: number
        espaceAvant?: number
        espaceApres?: number
      } = {},
    ) {
      const indent = opts.indent ?? 0
      const maxW = Math.max(20, (opts.maxWidth ?? contentW) - indent)
      const couleurBase = opts.color ?? PDF_COLORS.dark
      const multiplicateurLigne = opts.interligne ?? 1
      if (opts.espaceAvant) y += opts.espaceAvant

      interface JetonRiche {
        texte: string
        marques: MarqueTexte
        largeur: number
        taille: number
        espace: boolean
        saut: boolean
      }
      const jetons: JetonRiche[] = []
      for (const seg of segments) {
        const texte = seg.texte || ''
        if (!texte) continue
        const marques: MarqueTexte = { ...(seg.marques || {}) }
        if (opts.italic && !marques.italique) marques.italique = true
        const base = marques.taille ?? size
        const taille = marques.indice || marques.exposant ? base * 0.68 : base
        for (const morceau of texte.split(/(\n)/)) {
          if (morceau === '\n') {
            jetons.push({ texte: '\n', marques, largeur: 0, taille: size, espace: false, saut: true })
            continue
          }
          if (!morceau) continue
          for (const part of morceau.split(/(\s+)/)) {
            if (!part) continue
            const espace = /^\s+$/.test(part)
            const propre = espace ? ' ' : textePdf(part)
            if (!propre) continue
            const famille = famillePdf(marques.police)
            doc.setFont(famille, policeSegment(marques))
            doc.setFontSize(taille)
            const largeur = doc.getTextWidth(propre)
            jetons.push({ texte: propre, marques, largeur, taille, espace, saut: false })
          }
        }
      }

      interface LigneRiche {
        jetons: JetonRiche[]
        largeur: number
        hauteur: number
      }
      const lignes: LigneRiche[] = []
      let courante: JetonRiche[] = []
      let largeurCourante = 0
      const pousserLigne = () => {
        while (courante.length > 0 && courante[courante.length - 1].espace) {
          const retire = courante.pop()!
          largeurCourante -= retire.largeur
        }
        if (courante.length > 0) {
          const tailleMax = Math.max(...courante.map(j => j.taille))
          lignes.push({ jetons: courante, largeur: largeurCourante, hauteur: tailleMax * 0.45 * multiplicateurLigne })
        }
        courante = []
        largeurCourante = 0
      }
      for (const j of jetons) {
        if (j.saut) { pousserLigne(); continue }
        if (j.espace) {
          if (courante.length > 0) {
            courante.push(j)
            largeurCourante += j.largeur
          }
          continue
        }
        if (courante.length > 0 && largeurCourante + j.largeur > maxW) pousserLigne()
        courante.push(j)
        largeurCourante += j.largeur
      }
      pousserLigne()

      lignes.forEach((ligne, indexLigne) => {
        api.ensure(ligne.hauteur)
        const dernier = indexLigne === lignes.length - 1
        const nbEspaces = ligne.jetons.filter(j => j.espace).length
        const extraJustifie = opts.alignement === 'justify' && !dernier && nbEspaces > 0
          ? (maxW - ligne.largeur) / nbEspaces
          : 0
        let x = margin + indent
        if (opts.alignement === 'center') x = margin + indent + (maxW - ligne.largeur) / 2
        else if (opts.alignement === 'right') x = margin + indent + maxW - ligne.largeur

        for (const j of ligne.jetons) {
          if (j.espace) {
            x += j.largeur + extraJustifie
            continue
          }
          const couleur = j.marques.lien
            ? PDF_COLORS.blue
            : (hexVersRgb(j.marques.couleur) ?? couleurBase)
          const fond = hexVersRgb(j.marques.fond)
          const decalage = j.marques.indice ? j.taille * 0.18 : j.marques.exposant ? -j.taille * 0.32 : 0
          const yTexte = y + decalage
          if (fond) {
            doc.setFillColor(...fond)
            doc.rect(x, yTexte - j.taille * 0.34, j.largeur, j.taille * 0.48, 'F')
          }
          doc.setFont(famillePdf(j.marques.police), policeSegment(j.marques))
          doc.setFontSize(j.taille)
          doc.setTextColor(...couleur)
          doc.text(j.texte, x, yTexte)
          const trait = !!(j.marques.souligne || j.marques.lien)
          if (trait || j.marques.barre) {
            doc.setDrawColor(...couleur)
            doc.setLineWidth(0.2)
            if (trait) doc.line(x, yTexte + j.taille * 0.07, x + j.largeur, yTexte + j.taille * 0.07)
            if (j.marques.barre) doc.line(x, yTexte - j.taille * 0.13, x + j.largeur, yTexte - j.taille * 0.13)
          }
          if (j.marques.lien) {
            try { doc.link(x, yTexte - j.taille * 0.35, j.largeur, j.taille * 0.48, { url: j.marques.lien }) } catch { /* lien ignoré */ }
          }
          x += j.largeur
        }
        y += ligne.hauteur
      })
      if (lignes.length > 0 || jetons.length > 0) y += opts.espaceApres ?? 1.5
      return y
    },

    richBulletList(
      itemsSegments: SegmentTexte[][],
      size = 10.5,
      opts: { ordonnee?: boolean; niveaux?: number[] } = {},
    ) {
      const lineH = size * 0.45
      const compteurs: Record<number, number> = {}
      for (let i = 0; i < itemsSegments.length; i++) {
        const segments = itemsSegments[i]
        if (!segments || segments.length === 0) continue
        const niveau = Math.max(0, opts.niveaux?.[i] ?? 0)
        compteurs[niveau] = (compteurs[niveau] || 0) + 1
        for (const cle of Object.keys(compteurs)) {
          if (Number(cle) > niveau) delete compteurs[Number(cle)]
        }
        const indentation = 4 + niveau * 6
        api.ensure(lineH)
        doc.setFont('times', 'normal')
        doc.setFontSize(size)
        doc.setTextColor(...PDF_COLORS.dark)
        const prefixe = opts.ordonnee ? `${compteurs[niveau]}.` : (niveau === 0 ? '•' : '–')
        doc.text(prefixe, margin + 1 + niveau * 6, y)
        api.richParagraph(segments, size, {
          indent: indentation,
          maxWidth: contentW,
          alignement: 'left',
          espaceApres: 0.8,
        })
      }
      y += 1.5
      return y
    },

    kvTable(
      rows: Array<[string, string]>,
      opts: { labelWidth?: number; fontSize?: number; valueColor?: RGB } = {},
    ): number {
      const labelWidth = opts.labelWidth ?? 60
      const valueWidth = (contentW - 8) - labelWidth
      return api.table({
        head: [['Champ', 'Valeur']],
        body: rows.map(([k, v]) => [k, v]),
        columnStyles: {
          0: { cellWidth: labelWidth, fontStyle: 'bold', textColor: PDF_COLORS.gray },
          1: { cellWidth: valueWidth },
        },
        fontSize: opts.fontSize ?? 8.5,
        headFontSize: 8,
        didParseCell: opts.valueColor
          ? (d: any) => {
              if (d.section === 'body' && d.column.index === 1) {
                d.cell.styles.textColor = opts.valueColor
              }
            }
          : undefined,
      })
    },

    table(opts: TableOptions): number {
      api.ensure(8)
      // Cellules assainies (glyphes PDF) à la source — tous les rapports en héritent.
      const corpsSain = opts.body.map((ligne) => ligne.map((c) => (typeof c === 'string' ? textePdf(c) : c)))
      ;(doc as any).autoTable({
        startY: y,
        head: (opts.head ?? []).map((ligne) => ligne.map((c) => (typeof c === 'string' ? textePdf(c) : c))),
        body: corpsSain,
        theme: 'grid',
        styles: {
          font: 'times',
          fontSize: opts.fontSize ?? 8,
          cellPadding: 2,
          overflow: 'linebreak',
          valign: 'middle',
        },
        headStyles: {
          fillColor: primary,
          textColor: 255,
          fontSize: opts.headFontSize ?? 8.5,
          halign: 'center',
          valign: 'middle',
          ...(opts.headStyles || {}),
        },
        alternateRowStyles: { fillColor: [248, 246, 242] },
        bodyStyles: { ...(opts.bodyStyles || {}) },
        columnStyles: opts.columnStyles,
        // Réserve la bande du pied de page sur chaque page créée par autoTable,
        // répète l'en-tête et ne coupe jamais une ligne entre deux pages.
        margin: { left: margin, right: margin, top: margin, bottom: 16 },
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        didParseCell: opts.didParseCell,
        ...(opts.tableWidth ? { tableWidth: opts.tableWidth } : { tableWidth: contentW - 8 }),
      })
      // autoTable peut ajouter des pages en interne : le pied de page les
      // numérotera via getNumberOfPages() à la fin, mais on resynchronise le
      // compteur local pour les appels ensure()/addPage() suivants.
      page = doc.getNumberOfPages()
      y = (doc as any).lastAutoTable.finalY + 8
      return y
    },

    kpiBoxes(
      items: Array<{ value: string; label: string; color: RGB }>,
      opts: { cols?: number; valueSize?: number; labelSize?: number } = {},
    ) {
      const cols = opts.cols ?? Math.max(1, Math.min(4, items.length))
      const gap = 4
      const boxW = (contentW - gap * (cols - 1)) / cols
      const valueSize = opts.valueSize ?? 17
      const labelSize = opts.labelSize ?? 7.5
      const boxH = opts.valueSize || opts.labelSize
        ? Math.max(24, valueSize * 0.55 + labelSize * 0.95 + 8)
        : 22
      api.ensure(boxH + 4)
      items.forEach((item, i) => {
        if (i > 0 && i % cols === 0) {
          y += boxH + 8
          api.ensure(boxH + 4)
        }
        const x = margin + (i % cols) * (boxW + gap)
        doc.setDrawColor(0xe2, 0xe8, 0xf1)
        doc.setLineWidth(0.4)
        doc.roundedRect(x, y, boxW, boxH, 2, 2)
        doc.setFont('times', 'bold')
        doc.setFontSize(valueSize)
        doc.setTextColor(...item.color)
        const yValeur = y + (opts.valueSize ? valueSize * 0.62 + 4 : 12)
        doc.text(textePdf(item.value), x + boxW / 2, yValeur, { align: 'center' })
        doc.setFont('times', 'normal')
        doc.setFontSize(labelSize)
        doc.setTextColor(...PDF_COLORS.gray)
        const lignesLibelle = doc.splitTextToSize(textePdf(item.label), boxW - 4).map(String).slice(0, 2)
        const yLibelle = opts.labelSize
          ? y + boxH - 3.2 - Math.max(0, lignesLibelle.length - 1) * labelSize * 0.42
          : y + 17.5
        doc.text(lignesLibelle, x + boxW / 2, yLibelle, { align: 'center' })
      })
      y += boxH + 8
      return y
    },

    /**
     * Jauge de score sur 100 (zones rouge / ambre / vert + repère).
     * Utilisée pour le score global de risque du rapport.
     */
    scoreGauge(score: number | null | undefined, opts: { label?: string; tendance?: string } = {}) {
      if (score == null || !Number.isFinite(score)) return y
      const borne = Math.max(0, Math.min(100, score))
      const couleur = couleurScoreDocument(borne) as RGB
      api.ensure(24)
      doc.setFont('times', 'bold')
      doc.setFontSize(20)
      doc.setTextColor(...couleur)
      doc.text(`${Math.round(borne)}/100`, margin, y + 9)
      doc.setFont('times', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(...PDF_COLORS.gray)
      const libelle = `${opts.label || 'Score global'}${opts.tendance ? ` — tendance ${opts.tendance}` : ''}`
      doc.text(textePdf(libelle), margin + 36, y + 5.5)
      const yBar = y + 13
      const w = contentW
      doc.setFillColor(...PDF_COLORS.red)
      doc.rect(margin, yBar, w * 0.4, 3.5, 'F')
      doc.setFillColor(...PDF_COLORS.amber)
      doc.rect(margin + w * 0.4, yBar, w * 0.2, 3.5, 'F')
      doc.setFillColor(...PDF_COLORS.green)
      doc.rect(margin + w * 0.6, yBar, w * 0.4, 3.5, 'F')
      const mx = margin + (borne / 100) * w
      doc.setFillColor(...PDF_COLORS.dark)
      doc.rect(mx - 0.8, yBar - 1.5, 1.6, 6.5, 'F')
      doc.setFont('times', 'normal')
      doc.setFontSize(7)
      doc.setTextColor(...PDF_COLORS.gray)
      doc.text('0', margin, yBar + 8)
      doc.text('40', margin + w * 0.4, yBar + 8, { align: 'center' })
      doc.text('60', margin + w * 0.6, yBar + 8, { align: 'center' })
      doc.text('100', margin + w, yBar + 8, { align: 'right' })
      y = yBar + 12
      return y
    },

    /**
     * Graphique à barres horizontales (vectoriel, 100 % texte réel).
     * items[].color permet une couleur sémantique par barre.
     */
    barChart(
      items: Array<{ label: string; value: number; max?: number; color?: RGB; affichage?: string }>,
      opts: { title?: string; max?: number; showValues?: boolean; labelWidth?: number; fontSize?: number; valueSize?: number } = {},
    ) {
      if (!items.length) return y
      const maxGlobal = opts.max ?? Math.max(1, ...items.map(i => i.max ?? i.value))
      const fontSize = opts.fontSize ?? 8
      const valueSize = opts.valueSize ?? 8
      const rowH = Math.max(7.5, fontSize * 0.62 + 2)
      const barH = Math.min(5.4, Math.max(4, rowH - 4))
      const labelW = opts.labelWidth ?? 58
      const valueW = Math.max(18, valueSize * 1.8)
      const trackX = margin + labelW
      const trackW = Math.max(20, contentW - labelW - valueW - 4)
      const totalH = (opts.title ? 7 : 0) + items.length * rowH + 4
      api.ensure(totalH)
      if (opts.title) {
        doc.setFont('times', 'bold')
        doc.setFontSize(9.5)
        doc.setTextColor(...PDF_COLORS.gray)
        doc.text(textePdf(opts.title), margin, y + 3)
        y += 7
      }
      for (const item of items) {
        if (y + rowH > footerY - 5) {
          doc.addPage()
          page++
          y = marginTop
        }
        const max = item.max ?? maxGlobal
        const ratio = max > 0 ? Math.max(0, Math.min(1, item.value / max)) : 0
        const labelSain = textePdf(item.label)
        const labelAffiche = doc.splitTextToSize(labelSain, labelW - 3)[0] || labelSain
        doc.setFont('times', 'normal')
        doc.setFontSize(fontSize)
        doc.setTextColor(...PDF_COLORS.dark)
        doc.text(String(labelAffiche), margin, y + rowH * 0.6)
        const yBarre = y + (rowH - barH) / 2
        doc.setFillColor(...PALETTE_DOCUMENT.fondPiste.rgb)
        doc.roundedRect(trackX, yBarre, trackW, barH, 1.2, 1.2, 'F')
        const barW = ratio > 0 ? Math.max(1, ratio * trackW) : 0
        if (barW > 0) {
          doc.setFillColor(...(item.color || primary))
          doc.roundedRect(trackX, yBarre, barW, barH, 1.2, 1.2, 'F')
        }
        if (opts.showValues !== false) {
          doc.setFont('times', 'bold')
          doc.setFontSize(valueSize)
          doc.setTextColor(...PDF_COLORS.dark)
          const affichage = item.affichage ?? String(item.value)
          doc.text(textePdf(affichage), margin + contentW, y + rowH * 0.6, { align: 'right' })
        }
        y += rowH
      }
      y += 4
      return y
    },

    /**
     * Courbe d'évolution vectorielle (scores, taux, progression).
     * Affiche les axes, la grille, les points et les valeurs.
     */
    lineChart(
      items: Array<{ label: string; value: number; affichage?: string; color?: RGB }>,
      opts: { title?: string; max?: number; color?: RGB; showValues?: boolean; fontSize?: number } = {},
    ) {
      if (!items.length) return y
      const max = Math.max(1, opts.max ?? Math.max(...items.map(i => i.value), 1))
      const fontSize = opts.fontSize ?? 7.5
      const couleur = opts.color || primary
      const blockH = (opts.title ? 7 : 0) + 58
      api.ensure(blockH + 4)
      if (opts.title) {
        doc.setFont('times', 'bold')
        doc.setFontSize(9.5)
        doc.setTextColor(...PDF_COLORS.gray)
        doc.text(textePdf(opts.title), margin, y + 3)
        y += 7
      }
      const top = y + 3
      const bottom = top + 40
      const left = margin + 9
      const right = margin + contentW - 3
      const zoneW = Math.max(20, right - left)
      const zoneH = bottom - top
      // Grille + graduations
      for (let i = 0; i <= 4; i++) {
        const f = i / 4
        const yy = bottom - f * zoneH
        doc.setDrawColor(0xe2, 0xe8, 0xf1)
        doc.setLineWidth(0.25)
        doc.line(left, yy, right, yy)
        doc.setFont('times', 'normal')
        doc.setFontSize(6.3)
        doc.setTextColor(...PDF_COLORS.gray)
        doc.text(textePdf(String(Math.round(max * f))), left - 2, yy + 1.2, { align: 'right' })
      }
      const points = items.map((item, i) => {
        const x = items.length === 1 ? left + zoneW / 2 : left + (i / (items.length - 1)) * zoneW
        const borne = Math.max(0, Math.min(max, item.value))
        const yy = bottom - (borne / max) * zoneH
        return { ...item, x, yy, borne }
      })
      // Segments de la courbe
      doc.setDrawColor(...couleur)
      doc.setLineWidth(0.85)
      for (let i = 1; i < points.length; i++) {
        doc.line(points[i - 1].x, points[i - 1].yy, points[i].x, points[i].yy)
      }
      // Points et valeurs
      for (const p of points) {
        doc.setFillColor(255, 255, 255)
        doc.setDrawColor(...couleur)
        doc.setLineWidth(0.7)
        doc.circle(p.x, p.yy, 1.15, 'FD')
        if (opts.showValues !== false) {
          doc.setFont('times', 'bold')
          doc.setFontSize(fontSize)
          doc.setTextColor(...couleur)
          const valeur = p.affichage ?? String(p.value)
          doc.text(textePdf(valeur), p.x, Math.max(top - 1, p.yy - 2.4), { align: 'center' })
        }
        doc.setFont('times', 'normal')
        doc.setFontSize(6.3)
        doc.setTextColor(...PDF_COLORS.gray)
        const label = textePdf(p.label)
        const labelCourt = label.length > 13 ? `${label.slice(0, 12)}…` : label
        doc.text(labelCourt, p.x, bottom + 4.2, { align: 'center' })
      }
      y = bottom + 8
      return y
    },

    /**
     * Barre empilée proportionnelle + légende (ex. répartition SA/NS/NV/NA).
     */
    segmentedBar(
      segments: Array<{ label: string; value: number; color?: RGB }>,
      opts: { title?: string; showLegend?: boolean } = {},
    ) {
      const visibles = segments.filter(s => s.value > 0)
      if (!visibles.length) return y
      const total = visibles.reduce((somme, s) => somme + s.value, 0)
      const legendH = opts.showLegend === false ? 0 : Math.ceil(visibles.length / 2) * 4.8 + 2
      const blockH = (opts.title ? 7 : 0) + 8 + legendH + 2
      api.ensure(blockH)
      if (opts.title) {
        doc.setFont('times', 'bold')
        doc.setFontSize(9.5)
        doc.setTextColor(...PDF_COLORS.gray)
        doc.text(textePdf(opts.title), margin, y + 3)
        y += 7
      }
      const couleursDefaut: RGB[] = [
        PDF_COLORS.green,
        PDF_COLORS.red,
        PDF_COLORS.amber,
        PDF_COLORS.blue,
        PDF_COLORS.gray,
      ]
      let curseur = margin
      visibles.forEach((seg, i) => {
        const largeur = total > 0 ? (seg.value / total) * contentW : 0
        doc.setFillColor(...(seg.color || couleursDefaut[i % couleursDefaut.length]))
        doc.rect(curseur, y, largeur, 6, 'F')
        curseur += largeur
      })
      y += 9
      if (opts.showLegend !== false) {
        const colW = contentW / 2
        visibles.forEach((seg, i) => {
          const col = i % 2
          const ligne = Math.floor(i / 2)
          const x = margin + col * colW
          const yy = y + ligne * 4.8
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0
          doc.setFillColor(...(seg.color || couleursDefaut[i % couleursDefaut.length]))
          doc.rect(x, yy, 2.5, 2.5, 'F')
          doc.setFont('times', 'normal')
          doc.setFontSize(7.5)
          doc.setTextColor(...PDF_COLORS.dark)
          doc.text(textePdf(`${seg.label} : ${seg.value} (${pct}%)`), x + 4, yy + 2.4)
        })
        y += legendH
      }
      y += 2
      return y
    },

    infoBox(
      text: string,
      opts: { title?: string; tone?: 'red' | 'amber' | 'green' | 'blue'; size?: number; titleSize?: number } = {},
    ) {
      const tone = opts.tone || 'red'
      const bg = tone === 'green' ? PDF_COLORS.lightGreenBg : tone === 'amber' ? PDF_COLORS.lightAmberBg : tone === 'blue' ? PDF_COLORS.lightBlueBg : PDF_COLORS.lightRedBg
      const border = tone === 'green' ? PDF_COLORS.greenBorder : tone === 'amber' ? PDF_COLORS.amberBorder : tone === 'blue' ? PDF_COLORS.blueBorder : PDF_COLORS.redBorder
      const size = opts.size ?? 9
      const titleSize = opts.titleSize ?? 9.5
      const lineH = size * 0.45
      const lines = api.wrapped(text, size, contentW - 16)
      const titleH = opts.title ? titleSize * 0.45 + 3 : 0
      const blockH = lines.length * lineH + titleH + 8
      api.ensure(blockH)
      doc.setFillColor(...bg)
      doc.roundedRect(margin, y, contentW, blockH, 2, 2, 'F')
      doc.setFillColor(...border)
      doc.rect(margin, y, 2.5, blockH, 'F')
      doc.setTextColor(...PDF_COLORS.dark)
      if (opts.title) {
        doc.setFont('times', 'bold')
        doc.setFontSize(titleSize)
        doc.text(textePdf(opts.title), margin + 6, y + 5.5)
        doc.setFont('times', 'normal')
        doc.setFontSize(size)
        doc.text(lines, margin + 6, y + 10.5)
      } else {
        doc.setFont('times', 'normal')
        doc.setFontSize(size)
        doc.text(lines, margin + 6, y + 6.5)
      }
      y += blockH + 6
      return y
    },

    coverPage(opts: CoverPageOptions) {
      const branding = lireBrandingPdf()
      // Métadonnées PDF (titre/auteur) exploitables par les lecteurs et archives.
      doc.setProperties({
        title: textePdf(opts.titre),
        subject: opts.sousTitre ? textePdf(opts.sousTitre) : undefined,
        author: textePdf(branding.nomOrganisme || 'ANACIM'),
        creator: 'AERORISQ — ANACIM',
      })

      // Bandeau supérieur et double filet encadrant la page de garde.
      doc.setFillColor(0x1f, 0x38, 0x64)
      doc.rect(0, 0, pageW, 3.2, 'F')
      doc.setFillColor(0x2f, 0x5f, 0xa5)
      doc.rect(0, 3.2, pageW, 0.9, 'F')
      doc.setDrawColor(0xc9, 0xd8, 0xea)
      doc.setLineWidth(0.45)
      doc.rect(8, 8.5, pageW - 16, pageH - 17, 'S')
      doc.setDrawColor(0xdc, 0xe6, 0xf3)
      doc.setLineWidth(0.3)
      doc.rect(10.5, 11, pageW - 21, pageH - 22, 'S')

      const centreX = pageW / 2

      // 1. République du Sénégal
      doc.setFont('times', 'bold')
      doc.setFontSize(13)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text(textePdf(branding.ligneInstitutionnelle1 || 'République du Sénégal'), centreX, 27, { align: 'center' })

      // 2. Drapeau national
      const drapeau = opts.drapeauDataUrl
      if (drapeau) {
        try {
          const fmtD = drapeau.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG'
          doc.addImage(drapeau, fmtD, centreX - 10.5, 31, 21, 14)
        } catch { /* drapeau illisible : poursuite sans image */ }
      }

      // 3. Devise
      doc.setFont('times', 'italic')
      doc.setFontSize(10.5)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text(textePdf('Un Peuple – Un But – Une Foi'), centreX, 49.5, { align: 'center' })

      // Filet bleu marine
      doc.setDrawColor(0x1f, 0x38, 0x64)
      doc.setLineWidth(0.6)
      doc.line(20, 54, pageW - 20, 54)

      // 4. Ministère
      doc.setFont('times', 'bold')
      doc.setFontSize(11.5)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text(textePdf(opts.ministere || 'MINISTÈRE DES TRANSPORTS TERRESTRES ET AÉRIENS'), centreX, 62, { align: 'center' })

      // 5. Logo ANACIM
      const logo = opts.logoDataUrl !== undefined ? opts.logoDataUrl : branding.logoDataUrl
      if (logo) {
        try {
          const fmt = logo.startsWith('data:image/png') ? 'PNG' : 'JPEG'
          let w = 26
          let h = 20
          try {
            const props = (doc as any).getImageProperties?.(logo)
            if (props?.width && props?.height) {
              const ratio = props.width / props.height
              const maxW = 36
              const maxH = 20
              if (ratio >= 1) { w = maxW; h = maxW / ratio } else { h = maxH; w = maxH * ratio }
            }
          } catch { /* dimensions indisponibles : valeurs par défaut */ }
          doc.addImage(logo, fmt, centreX - w / 2, 66, w, h)
        } catch { /* logo illisible */ }
      }

      // 6. Agence et direction
      doc.setFont('times', 'bold')
      doc.setFontSize(9.8)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text(textePdf(branding.ligneInstitutionnelle2 || 'AGENCE NATIONALE DE L’AVIATION CIVILE ET DE LA MÉTÉOROLOGIE'), centreX, 91.5, { align: 'center' })
      doc.text(textePdf(opts.direction || 'DIRECTION DE LA NAVIGATION AÉRIENNE ET DES AÉRODROMES'), centreX, 98.5, { align: 'center' })

      // Second filet bleu marine
      doc.setDrawColor(0x1f, 0x38, 0x64)
      doc.setLineWidth(0.6)
      doc.line(20, 104, pageW - 20, 104)

      // 7. Carte titre bleu clair arrondie (titre + ornement + sous-titre)
      const titreSize = opts.titreSize ?? 20
      const sousTitreSize = opts.sousTitreSize ?? 13
      const metaSize = opts.metaSize ?? 10.5
      const titreLineH = titreSize * 0.5
      const sousLigneH = sousTitreSize * 0.48
      const cardX = 18
      const cardW = pageW - 36
      const cardY = 110
      const titleLines = api.wrapped(opts.titre, titreSize, cardW - 24, true)
      const subLines = opts.sousTitre ? api.wrapped(opts.sousTitre, sousTitreSize, cardW - 24) : []
      const yTitreBaseline = cardY + 9 + titreSize * 0.35
      let yDernier = yTitreBaseline + Math.max(0, titleLines.length - 1) * titreLineH
      const yOrnement = yDernier + 5.2
      let ySousBaseline = yOrnement
      if (subLines.length > 0) {
        ySousBaseline = yOrnement + 5.4
        yDernier = ySousBaseline + (subLines.length - 1) * sousLigneH
      } else {
        yDernier = yOrnement
      }
      const cardH = Math.max(30, yDernier - cardY + 8)

      doc.setFillColor(0xd9, 0xe4, 0xf2)
      doc.roundedRect(cardX + 0.8, cardY + 0.8, cardW, cardH, 3, 3, 'F')
      doc.setFillColor(0xed, 0xf4, 0xfc)
      doc.roundedRect(cardX, cardY, cardW, cardH, 3, 3, 'F')
      doc.setDrawColor(0x2f, 0x5f, 0xa5)
      doc.setLineWidth(0.6)
      doc.roundedRect(cardX, cardY, cardW, cardH, 3, 3, 'S')

      doc.setFont('times', 'bold')
      doc.setFontSize(titreSize)
      doc.setTextColor(...PDF_COLORS.dark)
      titleLines.forEach((l, i) => doc.text(l, centreX, yTitreBaseline + i * titreLineH, { align: 'center' }))

      doc.setFont('times', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(...PDF_COLORS.dark)
      doc.text('************', centreX, yOrnement, { align: 'center' })

      if (subLines.length > 0) {
        doc.setFont('times', 'italic')
        doc.setFontSize(sousTitreSize)
        doc.setTextColor(...PDF_COLORS.dark)
        subLines.forEach((l, i) => doc.text(l, centreX, ySousBaseline + i * sousLigneH, { align: 'center' }))
      }

      // 8. Informations clés (encadré)
      let yApresCarte = cardY + cardH + 9
      if (opts.meta && opts.meta.length > 0) {
        const metaLineH = metaSize * 0.42
        const metaX = 26
        const metaW = pageW - 52
        const labelW = 37
        const valueX = metaX + 7 + labelW + 4
        const valueW = metaW - (valueX - metaX) - 7
        const lignesMeta = opts.meta.map(([, v]) => api.wrapped(v, metaSize, valueW))
        const totalMeta = lignesMeta.reduce((acc, lignes) => acc + Math.max(1, lignes.length) * metaLineH + 2.2, 0)
        const metaBoxY = yApresCarte
        const metaBoxH = totalMeta + 6
        if (metaBoxY + metaBoxH <= footerY - 36) {
          doc.setFillColor(0xff, 0xff, 0xff)
          doc.roundedRect(metaX, metaBoxY, metaW, metaBoxH, 1.5, 1.5, 'F')
          doc.setDrawColor(0xc9, 0xd8, 0xea)
          doc.setLineWidth(0.35)
          doc.roundedRect(metaX, metaBoxY, metaW, metaBoxH, 1.5, 1.5, 'S')
          let my = metaBoxY + 6
          opts.meta.forEach(([k], index) => {
            const lignes = lignesMeta[index]
            doc.setFont('times', 'bold')
            doc.setFontSize(metaSize)
            doc.setTextColor(...PDF_COLORS.gray)
            doc.text(`${textePdf(k)} :`, metaX + 7, my)
            doc.setFont('times', 'normal')
            doc.setTextColor(...PDF_COLORS.dark)
            lignes.forEach((l, i) => doc.text(l, valueX, my + i * metaLineH))
            my += Math.max(1, lignes.length) * metaLineH + 2.2
          })
          yApresCarte = metaBoxY + metaBoxH + 6
        } else {
          const metaLineH2 = metaSize * 0.48
          let my = metaBoxY
          doc.setFontSize(metaSize)
          for (const [k, v] of opts.meta) {
            if (my > footerY - 20) { doc.addPage(); page++; my = marginTop + 10 }
            doc.setFont('times', 'bold')
            doc.setTextColor(...PDF_COLORS.gray)
            doc.text(`${textePdf(k)} :`, pageW / 2 - 42, my, { align: 'right' })
            doc.setFont('times', 'normal')
            doc.setTextColor(...PDF_COLORS.dark)
            const vLines = api.wrapped(v, metaSize, pageW / 2 - 38)
            vLines.forEach((l, i) => doc.text(l, pageW / 2 - 36, my + i * metaLineH2, { align: 'left' }))
            my += Math.max(1, vLines.length) * metaLineH2 + 2.5
          }
          yApresCarte = my + 4
        }
      }

      // 9. Tableau « Équipe d'inspection » (cadre bleu, colonne libellé bleu clair).
      if (opts.equipe && opts.equipe.length > 0) {
        const eqX = 26
        const eqW = pageW - 52
        const eqLabelW = 40
        const eqListW = eqW - eqLabelW
        const eqFont = 9.3
        const eqLineH = opts.equipe.length > 5 ? 4.1 : 4.5
        const eqPadY = opts.equipe.length > 5 ? 3.5 : 4.5
        const eqPadX = 6
        const eqLignes = opts.equipe.flatMap(ligne => api.wrapped(ligne, eqFont, eqListW - eqPadX * 2))
        const eqH = Math.max(22, eqLignes.length * eqLineH + eqPadY * 2)
        const eqY = yApresCarte
        doc.setFillColor(0xed, 0xf4, 0xfc)
        doc.rect(eqX, eqY, eqLabelW, eqH, 'F')
        doc.setDrawColor(0xc9, 0xd8, 0xea)
        doc.setLineWidth(0.45)
        doc.rect(eqX, eqY, eqW, eqH, 'S')
        doc.line(eqX + eqLabelW, eqY, eqX + eqLabelW, eqY + eqH)
        doc.setFont('times', 'bold')
        doc.setFontSize(10.5)
        doc.setTextColor(0x1f, 0x38, 0x64)
        doc.text('Équipe', eqX + eqLabelW / 2, eqY + eqH / 2 - 1.4, { align: 'center' })
        doc.text("d'inspection", eqX + eqLabelW / 2, eqY + eqH / 2 + 3.4, { align: 'center' })
        doc.setFont('times', 'normal')
        doc.setFontSize(eqFont)
        doc.setTextColor(...PDF_COLORS.dark)
        let ly = eqY + eqPadY + 2.9
        eqLignes.forEach(ligne => {
          doc.text(ligne, eqX + eqLabelW + eqPadX, ly)
          ly += eqLineH
        })
      }

      if (opts.ref) {
        doc.setFont('times', 'normal')
        doc.setFontSize(9)
        doc.setTextColor(...PDF_COLORS.gray)
        const refLines = api.wrapped(`Référence : ${opts.ref}`, 8.5, pageW - 60)
        refLines.forEach((l, i) => {
          doc.text(l, centreX, pageH - 42 - (refLines.length - 1 - i) * 4.5, { align: 'center' })
        })
      }
      doc.setFont('times', 'italic')
      doc.setFontSize(8.5)
      doc.setTextColor(...PDF_COLORS.gray)
      doc.text(
        textePdf(opts.confidentialite || lireBrandingPdf().mentionConfidentialite || 'Document confidentiel — diffusion restreinte'),
        centreX,
        pageH - 34,
        { align: 'center' },
      )

      // Co-branding discret : AERORISQ reste l'IA du SGDA, ANACIM reste
      // l'autorité institutionnelle qui signe le document.
      const logoAerorisq = opts.logoAerorisqDataUrl
      if (logoAerorisq) {
        try {
          const fmtA = logoAerorisq.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG'
          const t1 = 'Rédigé avec AERORISQ IA'
          const t2 = 'Intelligence des risques aéroportuaires · SGDA — ANACIM'
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(7.5)
          const w1 = doc.getTextWidth(t1)
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(6.5)
          const w2 = doc.getTextWidth(t2)
          const iconSize = 7
          const gap = 2.5
          const groupW = iconSize + gap + Math.max(w1, w2)
          const startX = Math.max(margin, centreX - groupW / 2)
          const iconY = pageH - 27
          doc.addImage(logoAerorisq, fmtA, startX, iconY, iconSize, iconSize)
          const textX = startX + iconSize + gap
          doc.setFont('helvetica', 'bold')
          doc.setFontSize(7.5)
          doc.setTextColor(...PDF_COLORS.dark)
          doc.text(textePdf(t1), textX, iconY + 3.1)
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(6.5)
          doc.setTextColor(...PDF_COLORS.gray)
          doc.text(textePdf(t2), textX, iconY + 6.2)
        } catch { /* emblème illisible */ }
      }
    },

    signatureBlock(
      entries: Array<{ label: string; value: string }>,
      opts: { rightTitle?: string } = {},
    ) {
      const leftW = contentW / 2
      api.ensure(55)
      let my = y + 2
      for (const e of entries) {
        doc.setFont('times', 'bold')
        doc.setFontSize(9.5)
        doc.setTextColor(...PDF_COLORS.gray)
        doc.text(textePdf(e.label), margin, my)
        my += 5
        doc.setFont('times', 'normal')
        doc.setTextColor(...PDF_COLORS.dark)
        const vLines = api.wrapped(e.value, 9.5, leftW - 8)
        for (const l of vLines) { doc.text(l, margin, my); my += 4.5 }
        my += 4
      }
      const sigY = Math.max(y + 45, my - 10)
      doc.setDrawColor(0x48, 0x56, 0x6e)
      doc.setLineWidth(0.5)
      doc.line(margin + leftW + 10, sigY, pageW - margin, sigY)
      doc.setFontSize(8.5)
      doc.setTextColor(...PDF_COLORS.gray)
      doc.text(textePdf(opts.rightTitle || `Signature et cachet ${lireBrandingPdf().nomOrganisme}`), margin + leftW + 10, sigY + 5)
      y = my + 2
      return y
    },

    drawFooter(prefix: string) {
      const prefixSain = textePdf(prefix)
      const branding = lireBrandingPdf()
      const piedSain = branding.piedPage ? textePdf(branding.piedPage) : ''
      // Les pages ajoutées en interne par autoTable ne passent pas par addPage() :
      // on numérote toutes les pages réellement présentes dans le document.
      const total = doc.getNumberOfPages()
      for (let i = 1; i <= total; i++) {
        doc.setPage(i)
        doc.setFont('times', 'normal')
        doc.setFontSize(8)
        doc.setTextColor(...PDF_COLORS.gray)
        doc.text(prefixSain, margin, footerY)
        doc.text(`Page ${i}/${total}`, pageW - margin, footerY, { align: 'right' })
        if (piedSain) {
          doc.setFontSize(7)
          doc.text(piedSain, pageW / 2, footerY + 4, { align: 'center' })
        }
      }
    },

    htmlToText(html: string): string[] {
      let t = html || ''
      t = t.replace(/<br\s*\/?>/gi, '\n')
      t = t.replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|ul|ol|blockquote|table|section)>/gi, '\n')
      t = t.replace(/<li[^>]*>/gi, '\n• ')
      t = t.replace(/<\/td>/gi, ' | ')
      t = t.replace(/<[^>]+>/g, '')
      t = t.replace(/&nbsp;/gi, ' ')
      t = t.replace(/&amp;/gi, '&')
      t = t.replace(/&lt;/gi, '<')
      t = t.replace(/&gt;/gi, '>')
      t = t.replace(/&quot;/gi, '"')
      t = t.replace(/&#39;/gi, "'")
      t = t.replace(/&#x27;/gi, "'")
      t = t.replace(/&eacute;/gi, 'é').replace(/&egrave;/gi, 'è').replace(/&agrave;/gi, 'à')
      t = t.replace(/&ccedil;/gi, 'ç').replace(/&ecirc;/gi, 'ê').replace(/&icirc;/gi, 'î')
      t = t.replace(/&ocirc;/gi, 'ô').replace(/&ucirc;/gi, 'û').replace(/&uacute;/gi, 'ú')
      t = t.replace(/&ouml;/gi, 'ö').replace(/&uuml;/gi, 'ü').replace(/&euml;/gi, 'ë')
      return t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
    },

    paragraphsFromHtml(html: string, size = 9.5) {
      const blocks = api.htmlToText(html)
      for (const block of blocks) api.paragraph(block, size)
      return y
    },

    blob(): Blob {
      return doc.output('blob')
    },
  }

  return api
}

export type RapportPdf = Awaited<ReturnType<typeof creerRapportPdf>>

'use client'

import { Extension, Mark } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import TextAlign from '@tiptap/extension-text-align'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'

const Indice = Mark.create({
  name: 'indice',
  excludes: 'exposant',
  parseHTML: () => [{ tag: 'sub' }],
  renderHTML: () => ['sub', 0],
})

const Exposant = Mark.create({
  name: 'exposant',
  excludes: 'indice',
  parseHTML: () => [{ tag: 'sup' }],
  renderHTML: () => ['sup', 0],
})

function nombreCss(valeur: string): number | null {
  const m = /^(-?\d+(?:\.\d+)?)/.exec(String(valeur || '').trim())
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) ? n : null
}

function longueurPx(valeur: string): number | null {
  const brut = String(valeur || '').trim().toLowerCase()
  const m = /^(-?\d+(?:\.\d+)?)\s*(pt|px|em|rem)?$/.exec(brut)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  const unite = m[2] || 'pt'
  if (unite === 'pt') return n
  if (unite === 'px') return n * 0.75
  if (unite === 'em' || unite === 'rem') return n * 12
  return n
}

/** Interligne et espacements avant/après des paragraphes (persistés dans le HTML). */
const MiseEnPageParagraphe = Extension.create({
  name: 'miseEnPageParagraphe',
  addGlobalAttributes() {
    return [{
      types: ['paragraph'],
      attributes: {
        interligne: {
          default: null,
          parseHTML: (element) => {
            const brut = (element.style.lineHeight || '').trim().toLowerCase()
            if (!brut || brut === 'normal') return null
            const nombre = nombreCss(brut)
            if (nombre === null || nombre <= 0) return null
            if (brut.endsWith('%')) return Math.round((nombre / 100) * 100) / 100
            if (brut.endsWith('px')) return Math.round((nombre / 16) * 100) / 100
            if (brut.endsWith('pt')) return Math.round((nombre / 12) * 100) / 100
            return Math.round(nombre * 100) / 100
          },
          renderHTML: (attributes) => attributes.interligne
            ? { style: `line-height: ${attributes.interligne}` }
            : {},
        },
        espaceAvant: {
          default: null,
          parseHTML: (element) => longueurPx(element.style.marginTop),
          renderHTML: (attributes) => attributes.espaceAvant !== null && attributes.espaceAvant !== undefined
            ? { style: `margin-top: ${attributes.espaceAvant}pt` }
            : {},
        },
        espaceApres: {
          default: null,
          parseHTML: (element) => longueurPx(element.style.marginBottom),
          renderHTML: (attributes) => attributes.espaceApres !== null && attributes.espaceApres !== undefined
            ? { style: `margin-bottom: ${attributes.espaceApres}pt` }
            : {},
        },
      },
    }]
  },
})

/**
 * Schéma unique de l'éditeur riche des rapports de surveillance.
 * Toutes les extensions activées ici sont converties par
 * `lib/documents/socle/texteRiche.ts` pour les exports PDF et Word :
 * aucune fonction « vitrine » qui disparaîtrait du document final.
 * Une fabrique est utilisée pour donner à chaque éditeur ses propres instances.
 */
export function creerExtensionsRapport() {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: {
          rel: 'noopener noreferrer nofollow',
          target: '_blank',
        },
      },
      underline: {},
      blockquote: {},
      code: false,
      codeBlock: false,
      horizontalRule: false,
    }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    Indice,
    Exposant,
    MiseEnPageParagraphe,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Placeholder.configure({
      placeholder: 'Rédigez cette section ou demandez à AERORISQ…',
    }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
  ]
}

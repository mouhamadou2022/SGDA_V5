// lib/documents/rapportIA/renduWord.ts
// Rendu Word (.docx) d'un rapport IA normalisé. Mêmes garanties que le PDF :
// page de garde institutionnelle, sommaire, résumé exécutif, en-tête ANACIM,
// pied de page numéroté — le contenu des sections étant libre et adapté.

'use client'

import { lireBrandingPdf } from '@/lib/parametres/branding'
import { chargerLogoAnacim, chargerLogoAerorisq, chargerDrapeauSenegal } from './logo'
import { WORD_CORPS, WORD_NOTE, WORD_SOUS_TITRE, WORD_TITRE } from './theme'
import type {
  BlocRapportIA,
  RapportIANormalise,
  TonRapport,
} from './modele'

// Tailles Word (demi-points), dérivées de la source unique `theme.ts`.
const W_TITRE = WORD_TITRE
const W_SOUS_TITRE = WORD_SOUS_TITRE
const W_CORPS = WORD_CORPS
const W_NOTE = WORD_NOTE

const C_PRIMARY = '965F10'
const C_GRAY = '48566E'
const C_LIGHT = '6B7A90'
const C_DARK = '0D1726'
const C_RULE = 'CBD5E3'

const TONS: Record<TonRapport, { couleur: string; fond: string }> = {
  primary: { couleur: C_PRIMARY, fond: 'F6EFE4' },
  success: { couleur: '0B7A54', fond: 'E7F2EE' },
  warning: { couleur: '945C0C', fond: 'F3EEE5' },
  danger: { couleur: 'BD3434', fond: 'F8EBEB' },
  info: { couleur: '1A63C2', fond: 'E9F0FB' },
}

export function construireSommaireRapportWord(rapport: RapportIANormalise): string[] {
  return [
    rapport.meta.titreResume?.trim() || 'Résumé exécutif',
    ...rapport.sections.map((s, i) => `${i + 1}. ${s.titre}`),
    ...rapport.annexes.map((a, i) => `Annexe ${String.fromCharCode(65 + i)} — ${a.titre}`),
  ]
}

export async function rendreRapportIAWord(rapport: RapportIANormalise): Promise<Blob> {
  const {
    Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Header, Footer,
    PageNumber, PageBreak, BorderStyle, WidthType, Table, TableRow, TableCell,
    VerticalAlign, ShadingType, ImageRun, TableOfContents,
  } = await import('docx')

  const branding = lireBrandingPdf()
  const [logo, logoAerorisq, drapeau] = await Promise.all([chargerLogoAnacim(), chargerLogoAerorisq(), chargerDrapeauSenegal()])
  const meta = rapport.meta
  const dateAffichee = meta.date || new Date().toLocaleDateString('fr-FR')
  const reference = meta.reference || ''

  const bordure = { style: BorderStyle.SINGLE, size: 4, color: C_RULE }
  const borduresCellule = { top: bordure, bottom: bordure, left: bordure, right: bordure }

  const centre = (texte: string, opts: {
    bold?: boolean; size?: number; color?: string; before?: number; after?: number; rule?: boolean; italic?: boolean
  } = {}) => new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: opts.before ?? 0, after: opts.after ?? 0 },
    border: opts.rule ? { bottom: { color: C_RULE, size: 8, style: BorderStyle.SINGLE, space: 6 } } : undefined,
    children: [new TextRun({
      text: texte,
      bold: opts.bold,
      italics: opts.italic,
      size: opts.size ?? W_CORPS,
      color: opts.color ?? C_DARK,
    })],
  })

  const paragraphe = (texte: string, opts: { bold?: boolean; color?: string; size?: number; italic?: boolean; align?: any; after?: number } = {}) =>
    new Paragraph({
      alignment: opts.align ?? AlignmentType.JUSTIFIED,
      spacing: { after: opts.after ?? 120 },
      children: [new TextRun({
        text: texte,
        bold: opts.bold,
        italics: opts.italic,
        size: opts.size ?? W_CORPS,
        color: opts.color ?? C_DARK,
      })],
    })

  const ALIGNEMENTS_WORD: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
    left: AlignmentType.LEFT,
    center: AlignmentType.CENTER,
    right: AlignmentType.RIGHT,
    justify: AlignmentType.JUSTIFIED,
  }

  const runsRiches = (
    segments: import('./modele').SegmentTexte[],
    opts: { size?: number; color?: string } = {},
  ) => {
    const taille = opts.size ?? W_CORPS
    const noeuds: Array<InstanceType<typeof TextRun>> = []
    for (const seg of segments) {
      const morceaux = seg.texte.replace(/\r\n/g, '\n').split('\n')
      morceaux.forEach((morceau, index) => {
        if (index > 0) noeuds.push(new TextRun({ break: 1 }))
        if (!morceau) return
        const m = seg.marques || {}
        noeuds.push(new TextRun({
          text: morceau,
          bold: m.gras,
          italics: m.italique,
          underline: m.souligne || m.lien ? {} : undefined,
          strike: m.barre,
          subScript: m.indice,
          superScript: m.exposant,
          font: m.police,
          color: m.lien ? '1A63C2' : (m.couleur ? m.couleur.replace('#', '').toUpperCase() : (opts.color ?? C_DARK)),
          shading: m.fond ? { type: ShadingType.CLEAR, color: 'auto', fill: m.fond.replace('#', '').toUpperCase() } : undefined,
          size: m.taille ? Math.round(m.taille * 2) : taille,
        }))
      })
    }
    return noeuds
  }

  const paragrapheRiche = (
    segments: import('./modele').SegmentTexte[],
    opts: {
      alignement?: import('./modele').AlignementTexte
      after?: number
      size?: number
      color?: string
      interligne?: number
      espaceAvant?: number
      espaceApres?: number
    } = {},
  ) => new Paragraph({
    alignment: opts.alignement ? ALIGNEMENTS_WORD[opts.alignement] : AlignmentType.JUSTIFIED,
    spacing: {
      after: opts.espaceApres !== undefined ? Math.round(opts.espaceApres * 20) : (opts.after ?? 120),
      ...(opts.espaceAvant !== undefined ? { before: Math.round(opts.espaceAvant * 20) } : {}),
      ...(opts.interligne ? { line: Math.round(opts.interligne * 240), lineRule: 'auto' as const } : {}),
    },
    children: runsRiches(segments, { size: opts.size, color: opts.color }),
  })

  const titre1 = (texte: string) => new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 240, after: 160 },
    border: { bottom: { color: C_PRIMARY, size: 8, style: BorderStyle.SINGLE, space: 4 } },
    children: [new TextRun({ text: texte, bold: true, size: W_TITRE, color: C_PRIMARY })],
  })

  const titre2 = (texte: string) => new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 160, after: 90 },
    children: [new TextRun({ text: texte, bold: true, size: W_SOUS_TITRE, color: C_GRAY })],
  })

  const cellule = (texte: string, opts: {
    bold?: boolean; entete?: boolean; size?: number; color?: string; fond?: string; align?: any; largeurPct?: number
  } = {}) => new TableCell({
    ...(opts.largeurPct ? { width: { size: opts.largeurPct, type: WidthType.PERCENTAGE } } : {}),
    verticalAlign: VerticalAlign.CENTER,
    shading: opts.entete
      ? { type: ShadingType.CLEAR, color: 'auto', fill: C_PRIMARY }
      : opts.fond
        ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fond }
        : undefined,
    borders: borduresCellule,
    margins: { top: 70, bottom: 70, left: 90, right: 90 },
    children: [new Paragraph({
      alignment: opts.align,
      children: [new TextRun({
        text: texte || '',
        bold: opts.bold ?? opts.entete,
        size: opts.size ?? W_CORPS,
        color: opts.entete ? 'FFFFFF' : (opts.color ?? C_DARK),
      })],
    })],
  })

  const tableau = (entetes: string[], lignes: string[][], opts: { dense?: boolean; largeurs?: number[] } = {}) => {
    const taille = W_CORPS
    const poids = opts.largeurs && opts.largeurs.length === entetes.length ? opts.largeurs : null
    const totalPoids = poids ? poids.reduce((s, w) => s + w, 0) : 0
    const pcts = poids && totalPoids > 0
      ? poids.map(w => Math.max(1, Math.round((w / totalPoids) * 100)))
      : null
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: bordure, bottom: bordure, left: bordure, right: bordure,
        insideHorizontal: bordure, insideVertical: bordure,
      },
      rows: [
        new TableRow({
          tableHeader: true,
          cantSplit: true,
          children: entetes.map((h, i) => cellule(h, {
            entete: true,
            size: taille,
            ...(pcts ? { largeurPct: pcts[i] } : {}),
          })),
        }),
        ...lignes.map((ligne, idx) => new TableRow({
          cantSplit: true,
          children: ligne.map((v, i) => cellule(i < entetes.length ? v : '', {
            size: taille,
            ...(idx % 2 === 1 ? { fond: 'F8F6F2' } : {}),
            ...(pcts && i < entetes.length ? { largeurPct: pcts[i] } : {}),
          })),
        })),
      ],
    })
  }

  const encadre = (titre: string | undefined, texte: string, ton: 'info' | 'success' | 'warning' | 'danger') => {
    const c = TONS[ton] || TONS.info
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: c.couleur },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: c.couleur },
        right: { style: BorderStyle.SINGLE, size: 4, color: c.couleur },
        left: { style: BorderStyle.SINGLE, size: 18, color: c.couleur },
        insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
        insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      },
      rows: [new TableRow({
        cantSplit: true,
        children: [new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: c.fond },
          margins: { top: 100, bottom: 100, left: 140, right: 120 },
          children: [
            ...(titre ? [new Paragraph({
              spacing: { after: 60 },
              children: [new TextRun({ text: titre, bold: true, size: W_SOUS_TITRE, color: c.couleur })],
            })] : []),
            new Paragraph({
              children: [new TextRun({ text: texte, size: W_CORPS, color: C_DARK })],
            }),
          ],
        })],
      })],
    })
  }

  const blocsVersDocx = (blocs: BlocRapportIA[]): Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> => {
    const sortie: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = []
    for (const bloc of blocs) {
      if (bloc.type === 'paragraphe') {
        if (bloc.segments && bloc.segments.length > 0) {
          sortie.push(paragrapheRiche(bloc.segments, {
            ...(bloc.alignement ? { alignement: bloc.alignement } : {}),
            ...(bloc.interligne ? { interligne: bloc.interligne } : {}),
            ...(bloc.espaceAvant !== undefined ? { espaceAvant: bloc.espaceAvant } : {}),
            ...(bloc.espaceApres !== undefined ? { espaceApres: bloc.espaceApres } : {}),
          }))
        } else {
          for (const morceau of bloc.texte.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)) {
            sortie.push(paragraphe(morceau))
          }
        }
      } else if (bloc.type === 'puces') {
        if (bloc.itemsSegments && bloc.itemsSegments.length > 0) {
          const compteurs: Record<number, number> = {}
          bloc.itemsSegments.forEach((segments, index) => {
            const niveau = Math.max(0, Math.min(8, bloc.niveaux?.[index] ?? 0))
            let prefixe: InstanceType<typeof TextRun> | null = null
            if (bloc.ordonnee) {
              compteurs[niveau] = (compteurs[niveau] || 0) + 1
              for (const cle of Object.keys(compteurs)) {
                if (Number(cle) > niveau) delete compteurs[Number(cle)]
              }
              prefixe = new TextRun({
                text: `${compteurs[niveau]}. `,
                size: W_CORPS,
                color: C_DARK,
              })
            }
            sortie.push(new Paragraph({
              ...(bloc.ordonnee
                ? { indent: { left: 360 + niveau * 360, hanging: 240 } }
                : { bullet: { level: niveau } }),
              spacing: { after: 60 },
              children: [
                ...(prefixe ? [prefixe] : []),
                ...runsRiches(segments),
              ],
            }))
          })
        } else {
          for (const item of bloc.items) {
            sortie.push(new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 60 },
              children: [new TextRun({ text: item, size: W_CORPS, color: C_DARK })],
            }))
          }
        }
      } else if (bloc.type === 'sousTitre') {
        sortie.push(titre2(bloc.texte))
      } else if (bloc.type === 'tableau') {
        if (bloc.titre) sortie.push(titre2(bloc.titre))
        sortie.push(tableau(bloc.entetes, bloc.lignes, {
          dense: bloc.entetes.length >= 6 || bloc.lignes.length > 25,
          ...(bloc.largeurs ? { largeurs: bloc.largeurs } : {}),
        }))
        if (bloc.note) sortie.push(paragraphe(bloc.note, { italic: true, color: C_LIGHT, size: W_NOTE, after: 160 }))
        else sortie.push(new Paragraph({ spacing: { after: 120 }, children: [] }))
      } else if (bloc.type === 'kpis') {
        const cols = bloc.items.length
        if (cols > 0) {
          const largeur = Math.floor(100 / cols)
          const cellulesValeurs = bloc.items.map(it => {
            const c = TONS[it.ton || 'primary']
            return new TableCell({
              width: { size: largeur, type: WidthType.PERCENTAGE },
              borders: borduresCellule,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: c.fond },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 100, bottom: 60, left: 60, right: 60 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 40 },
                  children: [new TextRun({ text: it.valeur, bold: true, size: W_TITRE, color: c.couleur })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: it.libelle, size: 20, color: C_GRAY })],
                }),
              ],
            })
          })
          sortie.push(new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [new TableRow({ cantSplit: true, children: cellulesValeurs })],
          }))
          sortie.push(new Paragraph({ spacing: { after: 120 }, children: [] }))
        }
      } else if (bloc.type === 'graphique') {
        if (bloc.titre) sortie.push(titre2(bloc.titre))
        if (bloc.variante === 'courbes' && (bloc.series || []).length > 0) {
          const categories = bloc.categories || []
          const max = Math.max(1, bloc.max ?? 100)
          const lignes = (bloc.series || []).map(s => [
            s.nom,
            ...s.valeurs.slice(0, categories.length || 16).map(v => v === null || !Number.isFinite(v) ? '—' : `${Math.round(v)}${max === 100 ? ' %' : ''}`),
          ])
          sortie.push(tableau(['Indicateur', ...categories], lignes))
        } else if (bloc.variante === 'empile') {
          const lignes = bloc.items.map(it => [
            it.libelle,
            (it.segments || []).map(sg => `${sg.libelle || 'Part'} : ${sg.valeur}`).join(' · ') || '—',
            it.affichage || String(it.valeur),
          ])
          sortie.push(tableau(['Libellé', 'Répartition', 'Valeur'], lignes))
        } else {
          const max = Math.max(1, bloc.max ?? Math.max(...bloc.items.map(i => i.valeur)))
          const lignes = bloc.items.map(it => {
            const n = Math.max(0, Math.round((it.valeur / max) * 20))
            return [
              it.libelle,
              it.affichage || String(it.valeur),
              '█'.repeat(n) || '▏',
            ]
          })
          sortie.push(tableau(['Libellé', 'Valeur', 'Progression'], lignes))
        }
        if (bloc.note) sortie.push(paragraphe(bloc.note, { italic: true, color: C_LIGHT, size: W_NOTE, after: 160 }))
        else sortie.push(new Paragraph({ spacing: { after: 120 }, children: [] }))
      } else if (bloc.type === 'encadre') {
        sortie.push(encadre(bloc.titre, bloc.texte, bloc.ton || 'info'))
        sortie.push(new Paragraph({ spacing: { after: 100 }, children: [] }))
      } else if (bloc.type === 'note') {
        sortie.push(paragraphe(bloc.texte, { italic: true, color: C_LIGHT, size: W_NOTE }))
      } else if (bloc.type === 'signatures') {
        sortie.push(titre2('Signatures'))
        const lignes: Array<InstanceType<typeof TableRow>> = []
        for (let i = 0; i < bloc.items.length; i += 2) {
          const pair = [bloc.items[i], bloc.items[i + 1]]
          lignes.push(new TableRow({
            cantSplit: true,
            children: pair.map(item => new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
                bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
                left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
                right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
              },
              margins: { top: 160, bottom: 140, left: 80, right: 120 },
              children: item
                ? [
                    new Paragraph({ children: [new TextRun({ text: item.nom, bold: true, size: W_CORPS, color: C_DARK })] }),
                    ...(item.fonction ? [new Paragraph({ children: [new TextRun({ text: item.fonction, size: W_NOTE, color: C_GRAY })] })] : []),
                    new Paragraph({ spacing: { before: 360 }, children: [new TextRun({ text: 'Signature : ______________', size: W_NOTE, color: C_LIGHT })] }),
                  ]
                : [new Paragraph({ children: [] })],
            })),
          }))
        }
        if (lignes.length > 0) sortie.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: lignes }))
      }
    }
    return sortie
  }

  // ── Contenu ────────────────────────────────────────────────────────
  const contenu: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = []

  // Page de garde — hiérarchie institutionnelle (République, drapeau, devise,
  // ministère, logo ANACIM, agence, direction, puis carte titre bleue).
  const ligne1 = branding.ligneInstitutionnelle1 || 'RÉPUBLIQUE DU SÉNÉGAL'
  const ligne2 = branding.ligneInstitutionnelle2 || "AGENCE NATIONALE DE L'AVIATION CIVILE ET DE LA MÉTÉOROLOGIE"
  const filetNavy = (apres = 140) => new Paragraph({
    spacing: { after: apres },
    border: { bottom: { color: '1F3864', size: 12, style: BorderStyle.SINGLE, space: 1 } },
    children: [],
  })
  contenu.push(centre(ligne1, { bold: true, size: 28, color: C_DARK, before: 80, after: 90 }))
  if (drapeau) {
    contenu.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [new ImageRun({
        type: drapeau.format === 'JPEG' ? 'jpg' : 'png',
        data: drapeau.bytes,
        transformation: { width: 104, height: 69 },
      })],
    }))
  }
  contenu.push(centre('Un Peuple – Un But – Une Foi', { bold: true, size: 21, color: C_DARK, after: 100 }))
  contenu.push(filetNavy(130))
  contenu.push(centre(meta.ministere || 'MINISTÈRE DES TRANSPORTS TERRESTRES ET AÉRIENS', { bold: true, size: 25, color: C_DARK, after: 100 }))
  if (logo) {
    contenu.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [new ImageRun({
        type: logo.format === 'JPEG' ? 'jpg' : 'png',
        data: logo.bytes,
        transformation: { width: 122, height: 86 },
      })],
    }))
  }
  contenu.push(centre(ligne2, { bold: true, size: 20, color: C_DARK, after: 50 }))
  contenu.push(centre(meta.direction || 'DIRECTION DE LA NAVIGATION AÉRIENNE ET DES AÉRODROMES', { bold: true, size: 20, color: C_DARK, after: 100 }))
  contenu.push(filetNavy(150))

  const carteTitle = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 10, color: '2F5FA5' },
      bottom: { style: BorderStyle.SINGLE, size: 10, color: '2F5FA5' },
      left: { style: BorderStyle.SINGLE, size: 10, color: '2F5FA5' },
      right: { style: BorderStyle.SINGLE, size: 10, color: '2F5FA5' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    },
    rows: [new TableRow({
      cantSplit: true,
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EDF4FC' },
        margins: { top: 180, bottom: 190, left: 260, right: 260 },
        children: [
          centre(meta.titre, { bold: true, size: W_TITRE, color: C_DARK, after: 60 }),
          centre('************', { size: 16, color: C_DARK, after: 50 }),
          ...(meta.sousTitre ? [centre(meta.sousTitre, { bold: false, italic: true, size: W_SOUS_TITRE, color: C_DARK, after: 10 })] : []),
        ],
      })],
    })],
  })
  contenu.push(carteTitle)
  contenu.push(new Paragraph({ spacing: { before: 140, after: 0 }, children: [] }))

  const mandataireAffiche = meta.mandataire
    ? (meta.fonctionMandataire ? `${meta.mandataire} — ${meta.fonctionMandataire}` : meta.mandataire)
    : undefined
  const metaLignes: Array<[string, string]> = [
    ['Date', dateAffichee],
    ...(meta.referentiel ? [['Référentiel', meta.referentiel] as [string, string]] : []),
    ...(meta.module ? [['Module', meta.module] as [string, string]] : []),
    ...(meta.aerodrome ? [['Aérodrome / objet', meta.aerodrome] as [string, string]] : []),
    ...(mandataireAffiche ? [['Mandataire', mandataireAffiche] as [string, string]] : []),
    ...(meta.redacteur ? [['Rédacteur', meta.redacteur] as [string, string]] : []),
    ...(meta.destinataire ? [['Destinataire', meta.destinataire] as [string, string]] : []),
    ...(reference ? [['Référence', reference] as [string, string]] : []),
  ]
  contenu.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: C_RULE },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: C_RULE },
      left: { style: BorderStyle.SINGLE, size: 4, color: C_RULE },
      right: { style: BorderStyle.SINGLE, size: 4, color: C_RULE },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: C_RULE },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    },
    rows: metaLignes.map(([k, v], index) => new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: 34, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F7F9FC' },
          margins: { top: 90, bottom: 90, left: 110, right: 90 },
          children: [new Paragraph({ children: [new TextRun({ text: `${k} :`, bold: true, size: W_CORPS, color: C_GRAY })] })],
        }),
        new TableCell({
          width: { size: 66, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: index % 2 === 0 ? 'FFFFFF' : 'FBFCFE' },
          margins: { top: 90, bottom: 90, left: 110, right: 90 },
          children: [new Paragraph({ children: [new TextRun({ text: v, size: W_CORPS, color: C_DARK })] })],
        }),
      ],
    })),
  }))
  if (meta.equipeInspection && meta.equipeInspection.length > 0) {
    contenu.push(new Paragraph({ spacing: { before: 180, after: 0 }, children: [] }))
    contenu.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 6, color: 'C9D8EA' },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: 'C9D8EA' },
        left: { style: BorderStyle.SINGLE, size: 6, color: 'C9D8EA' },
        right: { style: BorderStyle.SINGLE, size: 6, color: 'C9D8EA' },
        insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
        insideVertical: { style: BorderStyle.SINGLE, size: 6, color: 'C9D8EA' },
      },
      rows: [new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 30, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EDF4FC' },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 110, bottom: 110, left: 100, right: 100 },
            children: [
              centre('Équipe', { bold: true, size: 22, color: '1F3864', after: 10 }),
              centre("d'inspection", { bold: true, size: 22, color: '1F3864' }),
            ],
          }),
          new TableCell({
            width: { size: 70, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 100, bottom: 100, left: 140, right: 120 },
            children: meta.equipeInspection.map(ligne => new Paragraph({
              spacing: { after: 30 },
              children: [new TextRun({ text: ligne, size: W_NOTE, color: C_DARK })],
            })),
          }),
        ],
      })],
    }))
  }
  const confidentialite = meta.confidentialite || branding.mentionConfidentialite || 'Document confidentiel — diffusion restreinte'
  contenu.push(new Paragraph({ spacing: { before: 260 }, children: [] }))
  contenu.push(centre(confidentialite, { size: 20, color: C_LIGHT, italic: true }))
  // Co-branding discret en pied de garde : ANACIM signe, AERORISQ rédige.
  contenu.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 170, after: 30 },
    children: [
      ...(logoAerorisq ? [new ImageRun({
        type: logoAerorisq.format === 'JPEG' ? 'jpg' : 'png',
        data: logoAerorisq.bytes,
        transformation: { width: 20, height: 20 },
      }), new TextRun({ text: '  ', size: 18, color: C_DARK })] : []),
      new TextRun({ text: 'Rédigé avec AERORISQ IA', bold: true, size: 18, color: C_DARK }),
    ],
  }))
  contenu.push(centre('Intelligence des risques aéroportuaires · SGDA — ANACIM', { size: 15, color: C_GRAY, after: 80 }))

  // Sommaire : champ TOC Word (entrées en cache paginées, mis à jour à l'ouverture).
  contenu.push(new Paragraph({ children: [new PageBreak()] }))
  contenu.push(titre1('SOMMAIRE'))
  const entreesSommaireWord = [
    { title: meta.titreResume?.trim() || 'Résumé exécutif', level: 1, page: 3 },
    ...rapport.sections.map((s, index) => ({
      title: `${index + 1}. ${s.titre}`,
      level: 1,
      page: 4 + index,
    })),
    ...rapport.annexes.map((a, index) => ({
      title: `Annexe ${String.fromCharCode(65 + index)} — ${a.titre}`,
      level: 1,
      page: 4 + rapport.sections.length + index,
    })),
  ]
  contenu.push(new TableOfContents('Sommaire', {
    hyperlink: true,
    headingStyleRange: '1-3',
    cachedEntries: entreesSommaireWord,
  }))
  contenu.push(new Paragraph({
    spacing: { before: 160 },
    children: [new TextRun({
      text: 'Numéros de page : champ sommaire mis à jour automatiquement dans Word (F9) et paginé en pied de page.',
      italics: true,
      size: W_NOTE,
      color: C_LIGHT,
    })],
  }))

  // Résumé exécutif
  contenu.push(new Paragraph({ children: [new PageBreak()] }))
  contenu.push(titre1((meta.titreResume?.trim() || 'RÉSUMÉ EXÉCUTIF').toUpperCase()))
  contenu.push(...blocsVersDocx(rapport.resume))

  // Sections
  rapport.sections.forEach((section, index) => {
    contenu.push(new Paragraph({ children: [new PageBreak()] }))
    contenu.push(titre1(`${index + 1}. ${section.titre}`))
    contenu.push(...blocsVersDocx(section.blocs))
  })

  // Annexes
  rapport.annexes.forEach((annexe, index) => {
    contenu.push(new Paragraph({ children: [new PageBreak()] }))
    contenu.push(titre1(`ANNEXE ${String.fromCharCode(65 + index)} — ${annexe.titre}`))
    contenu.push(...blocsVersDocx(annexe.blocs))
  })

  const borduresNulles = {
    top: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    left: { style: BorderStyle.NONE, size: 0, color: 'auto' },
    right: { style: BorderStyle.NONE, size: 0, color: 'auto' },
  }
  const titreEnteteWord = [
    meta.titre,
    meta.sousTitre || '',
    meta.annee || '',
  ].filter(Boolean).join(' — ')
  const sousTitreEnteteWord = [reference ? `Réf. : ${reference}` : '', meta.periode || ''].filter(Boolean).join(' · ')
  const enTete = new Header({
    children: [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          ...borduresNulles,
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'auto' },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: 'auto' },
        },
        rows: [new TableRow({
          children: [
            new TableCell({
              width: { size: 14, type: WidthType.PERCENTAGE },
              borders: borduresNulles,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 0, bottom: 0, left: 0, right: 80 },
              children: logo ? [new Paragraph({
                children: [new ImageRun({
                  type: logo.format === 'JPEG' ? 'jpg' : 'png',
                  data: logo.bytes,
                  transformation: { width: 44, height: 30 },
                })],
              })] : [new Paragraph({ children: [] })],
            }),
            new TableCell({
              width: { size: 66, type: WidthType.PERCENTAGE },
              borders: borduresNulles,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 0, bottom: 0, left: 40, right: 40 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 20 },
                  children: [new TextRun({ text: titreEnteteWord, bold: true, size: 19, color: C_GRAY })],
                }),
                ...(sousTitreEnteteWord ? [new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: sousTitreEnteteWord, italics: true, size: 15, color: C_LIGHT })],
                })] : []),
              ],
            }),
            new TableCell({
              width: { size: 20, type: WidthType.PERCENTAGE },
              borders: borduresNulles,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 0, bottom: 0, left: 40, right: 0 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 20 },
                  children: [
                    new TextRun({ text: 'Page ', bold: true, size: 17, color: C_GRAY }),
                    new TextRun({ children: [PageNumber.CURRENT], bold: true, size: 17, color: C_GRAY }),
                    new TextRun({ text: ' sur ', bold: true, size: 17, color: C_GRAY }),
                    new TextRun({ children: [PageNumber.TOTAL_PAGES], bold: true, size: 17, color: C_GRAY }),
                  ],
                }),
                ...(meta.periode ? [new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [new TextRun({ text: meta.periode, size: 15, color: C_LIGHT })],
                })] : []),
              ],
            }),
          ],
        })],
      }),
      new Paragraph({
        spacing: { before: 80 },
        border: { bottom: { color: '1F3864', size: 8, style: BorderStyle.SINGLE, space: 2 } },
        children: [],
      }),
    ],
  })

  const piedDePage = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        border: { top: { color: C_RULE, size: 4, style: BorderStyle.SINGLE, space: 2 } },
        children: [
          new TextRun({ text: `ANACIM — ${reference || 'Document institutionnel'} — Page `, size: 14, color: C_GRAY }),
          new TextRun({ children: [PageNumber.CURRENT], size: 14, color: C_GRAY }),
          new TextRun({ text: ' / ', size: 14, color: C_GRAY }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: C_GRAY }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 40 },
        children: [
          ...(logoAerorisq ? [new ImageRun({
            type: logoAerorisq.format === 'JPEG' ? 'jpg' : 'png',
            data: logoAerorisq.bytes,
            transformation: { width: 12, height: 12 },
          }), new TextRun({ text: '  ', size: 12, color: C_LIGHT })] : []),
          new TextRun({
            text: 'Propulsé par AERORISQ IA — Intelligence des risques aéroportuaires',
            size: 12,
            color: C_LIGHT,
          }),
        ],
      }),
    ],
  })

  const doc = new Document({
    title: meta.titre,
    subject: meta.sousTitre || '',
    creator: 'AERORISQ — ANACIM',
    description: 'Rapport institutionnel ANACIM rédigé par AERORISQ',
    keywords: 'ANACIM, aviation civile, sécurité aérienne, rapport',
    lastModifiedBy: 'AERORISQ — ANACIM',
    features: { updateFields: true },
    styles: {
      default: {
        document: { run: { font: 'Times New Roman', size: W_CORPS, language: { value: 'fr-FR' } } },
      },
    },
    sections: [{
      properties: {
        titlePage: true,
        page: { margin: { top: 1500, bottom: 1050, left: 950, right: 950 } },
      },
      headers: {
        first: new Header({ children: [] }),
        default: enTete,
      },
      footers: {
        // Page de garde : son co-branding est déjà dans le corps (pas de pied
        // de page courant) pour éviter le chevauchement avec la référence.
        first: new Footer({ children: [] }),
        default: piedDePage,
      },
      children: contenu,
    }],
  })

  return Packer.toBlob(doc)
}

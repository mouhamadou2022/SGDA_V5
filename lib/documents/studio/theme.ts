// lib/documents/studio/theme.ts
// Design system documentaire ANACIM (AERORISQ Document Studio).
// Source unique des couleurs, polices et métriques pour les sorties
// PDF / Word / HTML — identité sobre, lisible et imprimable.

export type CouleurRgb = [number, number, number]

export const PALETTE_DOCUMENT = {
  primaire: { hex: '#965f10', rgb: [0x96, 0x5f, 0x10] as CouleurRgb },
  vert: { hex: '#0b7a54', rgb: [0x0b, 0x7a, 0x54] as CouleurRgb },
  rouge: { hex: '#bd3434', rgb: [0xbd, 0x34, 0x34] as CouleurRgb },
  ambre: { hex: '#945c0c', rgb: [0x94, 0x5c, 0x0c] as CouleurRgb },
  bleu: { hex: '#1a63c2', rgb: [0x1a, 0x63, 0xc2] as CouleurRgb },
  gris: { hex: '#48566e', rgb: [0x48, 0x56, 0x6e] as CouleurRgb },
  encre: { hex: '#0d1726', rgb: [0x0d, 0x17, 0x26] as CouleurRgb },
  fondVert: { hex: '#e7f2ee', rgb: [0xe7, 0xf2, 0xee] as CouleurRgb },
  bordVert: { hex: '#b9d9cc', rgb: [0xb9, 0xd9, 0xcc] as CouleurRgb },
  fondRouge: { hex: '#f8ebeb', rgb: [0xf8, 0xeb, 0xeb] as CouleurRgb },
  bordRouge: { hex: '#e9c2c2', rgb: [0xe9, 0xc2, 0xc2] as CouleurRgb },
  fondAmbre: { hex: '#f3eee5', rgb: [0xf3, 0xee, 0xe5] as CouleurRgb },
  bordAmbre: { hex: '#e2d0b6', rgb: [0xe2, 0xd0, 0xb6] as CouleurRgb },
  filet: { hex: '#cbd5e3', rgb: [0xcb, 0xd5, 0xe3] as CouleurRgb },
  fondLigne: { hex: '#f8f6f2', rgb: [0xf8, 0xf6, 0xf2] as CouleurRgb },
  fondPiste: { hex: '#f1f4f8', rgb: [0xf1, 0xf4, 0xf8] as CouleurRgb },
} as const

export const THEME_DOCUMENT = {
  polices: {
    titres: 'Times New Roman',
    corps: 'Times New Roman',
    interface: 'Helvetica Neue',
  },
  tailles: {
    titreCouverture: 22,
    titreSection: 13,
    sousTitre: 10.5,
    corps: 9.5,
    tableau: 8,
    piedPage: 8,
  },
  couleurs: PALETTE_DOCUMENT,
} as const

/** Couleur sémantique d'un score sur 100 (seuils conformité : 60 / 40). */
export function couleurScoreDocument(score: number | null | undefined): CouleurRgb {
  if (score == null || !Number.isFinite(score)) return PALETTE_DOCUMENT.bleu.rgb
  if (score >= 60) return PALETTE_DOCUMENT.vert.rgb
  if (score >= 40) return PALETTE_DOCUMENT.ambre.rgb
  return PALETTE_DOCUMENT.rouge.rgb
}

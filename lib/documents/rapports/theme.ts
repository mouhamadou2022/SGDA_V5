// lib/documents/rapports/theme.ts
// SOURCE UNIQUE de la charte typographique des rapports ANACIM (PDF et Word) :
// titres 14 pt, sous-titres 13 pt, corps 12 pt, notes 10,5 pt.

export const TAILLE_TITRE_RAPPORT = 14
export const TAILLE_SOUS_TITRE_RAPPORT = 13
export const TAILLE_CORPS_RAPPORT = 12
export const TAILLE_NOTE_RAPPORT = 10.5

/** Même échelle exprimée en demi-points pour la librairie docx (Word). */
export const WORD_TITRE = TAILLE_TITRE_RAPPORT * 2
export const WORD_SOUS_TITRE = TAILLE_SOUS_TITRE_RAPPORT * 2
export const WORD_CORPS = TAILLE_CORPS_RAPPORT * 2
export const WORD_NOTE = Math.round(TAILLE_NOTE_RAPPORT * 2)

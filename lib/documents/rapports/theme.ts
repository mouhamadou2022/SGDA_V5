// lib/documents/rapports/theme.ts
// SOURCE UNIQUE de la charte typographique des rapports ANACIM (PDF, Word et écran) :
// titres 16 pt, sous-titres 14 pt, corps 12 pt, notes 10,5 pt — police Times New Roman.

export const TAILLE_TITRE_RAPPORT = 16
export const TAILLE_SOUS_TITRE_RAPPORT = 14
export const TAILLE_CORPS_RAPPORT = 12
export const POLICE_RAPPORT = 'Times New Roman'
export const TAILLE_NOTE_RAPPORT = 10.5

/** Même échelle exprimée en demi-points pour la librairie docx (Word). */
export const WORD_TITRE = TAILLE_TITRE_RAPPORT * 2
export const WORD_SOUS_TITRE = TAILLE_SOUS_TITRE_RAPPORT * 2
export const WORD_CORPS = TAILLE_CORPS_RAPPORT * 2
export const WORD_NOTE = Math.round(TAILLE_NOTE_RAPPORT * 2)

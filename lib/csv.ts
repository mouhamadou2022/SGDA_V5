// lib/csv.ts
// Moteur CSV unique SGDA : échappement RFC 4180, séparateur `;` (Excel FR),
// BOM UTF-8 au téléchargement, neutralisation des formules tableur.

export const SEPARATEUR_CSV = ';'

export interface CsvOptions {
  /** Séparateur de colonnes (par défaut « ; » pour Excel français). */
  separateur?: string
  /** Ajoute le BOM UTF-8 (utile pour Excel). Désactivé par défaut pour les chaînes. */
  bom?: boolean
}

export function echapperCelluleCsv(valeur: unknown, separateur: string = SEPARATEUR_CSV): string {
  if (valeur === null || valeur === undefined) return ''

  let texte: string
  if (valeur instanceof Date) {
    texte = valeur.toLocaleString('fr-FR')
  } else if (typeof valeur === 'object') {
    try { texte = JSON.stringify(valeur) } catch { texte = String(valeur) }
  } else {
    texte = String(valeur)
  }

  // Sécurité CSV injection : neutralise les débuts de formule tableur.
  if (typeof valeur === 'string' && /^[=+\-@\t\r]/.test(texte)) {
    texte = `'${texte}`
  }

  if (texte.includes(separateur) || /["\n\r]/.test(texte)) {
    texte = `"${texte.replace(/"/g, '""')}"`
  }
  return texte
}

export function genererCSV(
  headers: readonly unknown[],
  rows: readonly (readonly unknown[])[],
  options: CsvOptions = {},
): string {
  const separateur = options.separateur ?? SEPARATEUR_CSV
  const lignes = [headers, ...rows].map(row =>
    row.map(cellule => echapperCelluleCsv(cellule, separateur)).join(separateur),
  )
  const contenu = lignes.join('\n')
  return options.bom ? `\uFEFF${contenu}` : contenu
}

/** Télécharge un CSV prêt pour Excel (séparateur « ; », UTF-8 avec BOM). */
export function telechargerCSV(
  nomFichier: string,
  headers: readonly unknown[],
  rows: readonly (readonly unknown[])[],
  options: CsvOptions = {},
): void {
  if (typeof window === 'undefined') return
  const contenu = genererCSV(headers, rows, { ...options, bom: options.bom ?? true })
  const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomFichier.endsWith('.csv') ? nomFichier : `${nomFichier}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

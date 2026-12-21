// lib/documents/socle/texte.ts
// Utilitaires texte/HTML partagés par le socle documentaire et le préflight.
// Pur, sans dépendance DOM : utilisable côté serveur, tests et navigateur.

export function decoderEntitesHtml(texte: string): string {
  return texte
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&eacute;/gi, 'é')
    .replace(/&egrave;/gi, 'è')
    .replace(/&agrave;/gi, 'à')
    .replace(/&ccedil;/gi, 'ç')
    .replace(/&ecirc;/gi, 'ê')
    .replace(/&ocirc;/gi, 'ô')
    .replace(/&ucirc;/gi, 'û')
    .replace(/&icirc;/gi, 'î')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ouml;/gi, 'ö')
    .replace(/&uuml;/gi, 'ü')
    .replace(/&euml;/gi, 'ë')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
}

/** Convertit un fragment HTML en texte lisible (paragraphes/listes conservés en lignes). */
export function texteBrutHtml(html: unknown): string {
  const brut = String(html ?? '')
  const sansBalises = brut
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ')
  return decoderEntitesHtml(sansBalises)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

export interface TableauHtmlAnalyse {
  /** Lignes du tableau (texte brut, cellules décodées). */
  lignes: string[][]
  /** Vrai si la première ligne contient des cellules `<th>` ou si `<thead>` existe. */
  aEntete: boolean
  nbColonnes: number
}

/** Extrait et analyse les tableaux HTML d'un fragment (sans DOM). */
export function analyserTableauxHtml(html: unknown): TableauHtmlAnalyse[] {
  const source = String(html ?? '')
  const tableaux: TableauHtmlAnalyse[] = []
  const reTable = /<table\b[^>]*>([\s\S]*?)<\/table>/gi
  let m: RegExpExecArray | null
  while ((m = reTable.exec(source)) !== null) {
    const contenu = m[1] || ''
    const lignes: string[][] = []
    let premiereLigneEntete = false
    const reLigne = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
    let lr: RegExpExecArray | null
    let indexLigne = 0
    while ((lr = reLigne.exec(contenu)) !== null) {
      const cellules: string[] = []
      let aTh = false
      const reCellule = /<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi
      let lc: RegExpExecArray | null
      while ((lc = reCellule.exec(lr[1] || '')) !== null) {
        if ((lc[1] || '').toLowerCase() === 'th') aTh = true
        cellules.push(texteBrutHtml(lc[2]))
      }
      if (indexLigne === 0) premiereLigneEntete = aTh
      lignes.push(cellules)
      indexLigne++
    }
    tableaux.push({
      lignes,
      aEntete: premiereLigneEntete || /<thead\b/i.test(contenu),
      nbColonnes: lignes.reduce((max, l) => Math.max(max, l.length), 0),
    })
  }
  return tableaux
}

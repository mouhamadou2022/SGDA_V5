// lib/nomAerodrome.ts
// Normalisation des libellés d'aérodrome/aéroport pour les couvertures et
// rapports : évite « Aéroport de Aéroport de Tambacounda » lorsque le nom
// stocké contient déjà le type de site.

const DEBUT_TYPE_SITE = /^(a[ée]roport|a[ée]rodrome)\b/i
const DOUBLE_PREFIXE_SITE = /\b(a[ée]roport|a[ée]rodrome)(?:\s+de)?\s+(?:a[ée]roport|a[ée]rodrome)(?:\s+de)?\s+/gi

/** Réduit un titre déjà stocké en double préfixe (« Aéroport de Aéroport de X »). */
export function corrigerDoublePrefixeSite(texte?: string | null): string {
  return String(texte ?? '').replace(DOUBLE_PREFIXE_SITE, (_m, premier: string) => `${premier} de `)
}

/** Ajoute le préfixe une seule fois si le nom ne commence pas déjà par Aéroport/Aérodrome. */
export function nomSiteSansDoublePrefixe(nom?: string | null, prefixe = 'Aéroport'): string {
  const brut = corrigerDoublePrefixeSite(String(nom ?? '').trim())
  if (!brut) return ''
  return DEBUT_TYPE_SITE.test(brut) ? brut : `${prefixe} de ${brut}`
}

/** Nom de site suivi du code OACI, sans double préfixe (ex. « Aéroport de Tambacounda (GOTT) »). */
export function nomAerodromeAvecCode(
  nom?: string | null,
  code?: string | null,
  prefixe = 'Aéroport',
): string {
  const base = nomSiteSansDoublePrefixe(nom, prefixe) || prefixe
  const codeSain = String(code ?? '').trim()
  return codeSain ? `${base} (${codeSain})` : base
}

// lib/surveillanceUtils.ts
// Utilitaires pour le module Surveillance

// ── Mapping type surveillance → abréviation pour références d'écarts ──
export const SURVEILLANCE_TYPE_ABBR: Record<string, string> = {
  certification: 'CERT',
  homologation: 'HOMOL',
  audit_complet: 'AUDIT',
  periodique: 'PERIO',
  suivi_ecarts: 'SUIVI',
  inopinee: 'INOP',
  inopine: 'INOP',
  mise_oeuvre_pac: 'MEP',
  speciale: 'SPEC',
  urgence: 'URG',
  programmee: 'PROG',
  maintien: 'MAINT',
};

export function getTypeAbbr(type: string): string {
  return SURVEILLANCE_TYPE_ABBR[type] || type.substring(0, 4).toUpperCase();
}

/**
 * Génère la référence d'un écart au nouveau format : YYYY-OACI-TYPE-PREFIX-NN
 */
export function generateEcartReference(
  aerodromeCode: string,
  year: number,
  typeAbbr: string,
  prefix: 'SDT' | 'SGS',
  numero: number
): string {
  return `${year}-${aerodromeCode}-${typeAbbr}-${prefix}-${String(numero).padStart(2, '0')}`;
}

/**
 * Calcule le prochain numéro de compteur pour une combinaison année+aéro+type+prefix
 */
export function computeNextEcartCounter(
  existingRedactions: { reference?: string }[],
  existingOfficialEcarts: { reference?: string }[],
  year: number,
  aerodromeCode: string,
  typeAbbr: string,
  prefix: 'SDT' | 'SGS'
): number {
  const pattern = `${year}-${aerodromeCode}-${typeAbbr}-${prefix}-`;
  const allExisting = [...existingRedactions, ...existingOfficialEcarts];
  const counters = allExisting
    .filter(e => e.reference?.startsWith(pattern))
    .map(e => {
      const num = parseInt(e.reference!.split('-').pop() || '0', 10);
      return isNaN(num) ? 0 : num;
    });
  return counters.length > 0 ? Math.max(...counters) + 1 : 1;
}

/**
 * Garantit qu'une référence d'écart ne collisionne pas avec une référence
 * déjà utilisée (l'index unique `ecarts(reference)` est global). En cas de
 * collision, incrémente au-delà du plus grand numéro partageant le même préfixe
 * (« …-SDT-01 » → « …-SDT-04 »), en conservant la largeur de zéro-padding.
 */
export function garantirReferenceEcartUnique(
  referenceSouhaitee: string,
  referencesExistantes: Iterable<string | null | undefined>,
): string {
  const prises = new Set(
    Array.from(referencesExistantes).filter((r): r is string => typeof r === 'string' && r.length > 0),
  )
  if (!prises.has(referenceSouhaitee)) return referenceSouhaitee
  const match = /^(.*-)(\d+)$/.exec(referenceSouhaitee)
  if (!match) {
    let i = 2
    while (prises.has(`${referenceSouhaitee}-${i}`)) i++
    return `${referenceSouhaitee}-${i}`
  }
  const [, prefix, numero] = match
  const largeur = numero.length
  let max = parseInt(numero, 10)
  for (const ref of prises) {
    if (!ref.startsWith(prefix)) continue
    const suffixe = ref.slice(prefix.length)
    if (!/^\d+$/.test(suffixe)) continue
    const n = parseInt(suffixe, 10)
    if (Number.isFinite(n) && n > max) max = n
  }
  let next = max + 1
  let candidate = `${prefix}${String(next).padStart(largeur, '0')}`
  while (prises.has(candidate)) {
    next++
    candidate = `${prefix}${String(next).padStart(largeur, '0')}`
  }
  return candidate
}

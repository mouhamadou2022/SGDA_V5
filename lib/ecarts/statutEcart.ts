// lib/ecarts/statutEcart.ts
// Source unique d'affichage des statuts d'écart/PAC en français.
// La clé technique (pac_accepte, preuves_soumises…) reste la valeur stockée
// et transitée dans les données ; ce helper ne sert qu'à l'affichage
// (PDF, Word, HTML, notifications).

export const LIBELLES_STATUT_ECART: Record<string, string> = {
  ouvert: 'Ouvert',
  pac_attendu: 'PAC attendu',
  pac_soumis: 'PAC soumis',
  en_attente_validation_chef: 'En attente de validation',
  pac_refuse: 'PAC refusé',
  pac_accepte: 'PAC accepté',
  preuves_soumises: 'Preuves soumises',
  preuves_evaluees: 'Preuves évaluées',
  en_retard: 'En retard',
  cloture: 'Clôturé',
  clos: 'Clôturé',
}

/** Libellé français d'un statut d'écart/PAC ; clé inconnue conservée telle quelle. */
export function libelleStatutEcart(statut?: string | null): string {
  const brut = String(statut ?? '').trim()
  if (!brut) return '—'
  return LIBELLES_STATUT_ECART[brut] || brut
}

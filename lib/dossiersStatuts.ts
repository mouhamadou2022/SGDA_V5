// lib/dossiersStatuts.ts
// SOURCE UNIQUE des statuts dossiers + assignations : mêmes libellés et
// couleurs pour tous les rôles (évite « terminé ici, en cours ailleurs »).

export interface StatutDossierInfo {
  value: string
  label: string
  className: string
}

export const STATUTS_DOSSIER: StatutDossierInfo[] = [
  { value: 'en_attente', label: 'En attente', className: 'badge warning' },
  { value: 'en_cours', label: 'En cours', className: 'badge primary' },
  { value: 'termine', label: 'Terminé', className: 'badge success' },
  { value: 'archive', label: 'Archivé', className: 'badge neutral' },
]

export const STATUTS_ASSIGNMENT: StatutDossierInfo[] = [
  { value: 'attribue', label: 'Attribué', className: 'badge neutral' },
  { value: 'accuse', label: 'Accusé réception', className: 'badge primary' },
  { value: 'en_cours', label: 'En cours', className: 'badge primary' },
  { value: 'en_validation', label: 'En validation', className: 'badge warning' },
  { value: 'valide', label: 'Validé', className: 'badge success' },
  { value: 'termine', label: 'Terminé', className: 'badge success' },
]

function chercher(liste: StatutDossierInfo[], statut: string): StatutDossierInfo {
  return liste.find(s => s.value === statut) || { value: statut, label: statut, className: 'badge neutral' }
}

export function infoStatutDossier(statut: string): StatutDossierInfo {
  return chercher(STATUTS_DOSSIER, statut)
}

export function infoStatutAssignment(statut: string): StatutDossierInfo {
  return chercher(STATUTS_ASSIGNMENT, statut)
}

/**
 * Statut effectif d'un dossier pour l'affichage : un dossier encore marqué
 * « en_attente » dont l'assignation a été accusée / démarrée est en réalité
 * « en_cours », et un travail soumis apparaît « en_validation » côté admin.
 */
export function statutEffectifDossier(dossier: {
  statut: string
  assignments?: Array<{ statut?: string; progression?: number }> | null
}): string {
  if (dossier.statut === 'termine' || dossier.statut === 'archive') return dossier.statut
  const assignments = dossier.assignments || []
  if (assignments.some(a => a.statut === 'en_validation')) return 'en_validation'
  if (dossier.statut === 'en_cours') return 'en_cours'
  if (assignments.some(a =>
    (a.progression || 0) > 0 ||
    ['accuse', 'en_cours', 'valide', 'termine'].includes(a.statut || ''),
  )) return 'en_cours'
  return dossier.statut
}

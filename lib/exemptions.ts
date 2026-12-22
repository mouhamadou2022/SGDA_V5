// lib/exemptions.ts
// Modèle métier des exemptions : une exemption est rattachée à un écart que
// l'exploitant ne peut pas corriger dans les délais requis en raison de
// contraintes (financières, topographiques, environnementales, techniques,
// réglementaires, opérationnelles ou autres).
//
// Fonctions pures, sans accès au store : utilisables côté client, serveur,
// cron et tests.

export const CONTRAINTES_EXEMPTION = [
  { value: 'financiere', label: 'Contrainte financière' },
  { value: 'topographique', label: 'Contrainte topographique' },
  { value: 'environnementale', label: 'Contrainte environnementale' },
  { value: 'technique', label: 'Contrainte technique' },
  { value: 'reglementaire', label: 'Contrainte réglementaire' },
  { value: 'operationnelle', label: 'Contrainte opérationnelle' },
  { value: 'autre', label: 'Autre contrainte' },
] as const

export type ContrainteExemption = (typeof CONTRAINTES_EXEMPTION)[number]['value']

export const LIBELLES_CONTRAINTES_EXEMPTION: Record<string, string> = Object.fromEntries(
  CONTRAINTES_EXEMPTION.map(c => [c.value, c.label]),
)

export function libelleContrainteExemption(code: string): string {
  return LIBELLES_CONTRAINTES_EXEMPTION[code] || code
}

export function estContrainteExemptionValide(code: unknown): code is ContrainteExemption {
  return typeof code === 'string' && CONTRAINTES_EXEMPTION.some(c => c.value === code)
}

/** Nombre minimal de mesures d'atténuation à joindre à toute demande d'exemption. */
export const MESURES_ATTENUATION_MIN = 2

/**
 * Les mesures d'atténuation sont obligatoires (au moins deux, avec description
 * et responsable) : elles sont intégrées aux checklists de surveillance continue.
 */
export function mesuresAttenuationValides(mesures: unknown): boolean {
  if (!Array.isArray(mesures) || mesures.length < MESURES_ATTENUATION_MIN) return false
  return mesures.every((m: any) =>
    !!m
    && typeof m === 'object'
    && String(m.description || '').trim().length > 0
    && String(m.responsable || '').trim().length > 0
  )
}

/** Normalise une liste de contraintes venant du store/BD (code ou libellé). */
export function normaliserContraintesExemption(valeur: unknown): ContrainteExemption[] {
  if (!Array.isArray(valeur)) return []
  const resultat: ContrainteExemption[] = []
  for (const element of valeur) {
    const code = typeof element === 'string'
      ? CONTRAINTES_EXEMPTION.find(c => c.value === element || c.label === element)?.value
      : undefined
    if (code && !resultat.includes(code)) resultat.push(code)
  }
  return resultat
}

export interface ExemptionPourCouverture {
  id?: string
  ecart_id?: string | null
  parent_id?: string | null
  avis_final?: string | null
  decision?: string | null
  statut?: string | null
  date_debut?: string | null
  date_fin?: string | null
  date_fin_prevue?: string | null
}

/**
 * Une exemption est accordée (favorable) : c'est la seule situation qui
 * permet de couvrir un écart dans le cadre d'une décision. Une demande en
 * attente, à réviser, refusée ou clôturée ne couvre rien.
 */
export function estExemptionAcceptee(ex: ExemptionPourCouverture | null | undefined): boolean {
  if (!ex) return false
  if (['cloturee', 'revoquee', 'expiree'].includes(String(ex.statut || ''))) return false
  return ex.avis_final === 'favorable' || ex.decision === 'acceptee' || ex.decision === 'acceptee_partiellement'
}

/**
 * Exemption active à la date donnée : accordée, non expirée, déjà entrée en
 * vigueur. La date de fin prévisionnelle est requise (règle historique du
 * store, cf. getExemptionsActives).
 */
export function estExemptionActive(
  ex: ExemptionPourCouverture | null | undefined,
  maintenant: Date = new Date(),
): boolean {
  if (!estExemptionAcceptee(ex)) return false
  if (!ex?.date_fin_prevue) return false
  if (new Date(ex.date_fin_prevue) < maintenant) return false
  if (ex.date_debut && new Date(ex.date_debut) > maintenant) return false
  return true
}

/** Vrai si un écart est couvert par une exemption accordée (et active). */
export function ecartCouvertParExemptionAcceptee(
  ecartId: string | undefined | null,
  exemptions: readonly ExemptionPourCouverture[] | null | undefined,
  options: { parentId?: string | null; maintenant?: Date } = {},
): boolean {
  if (!ecartId || !exemptions || exemptions.length === 0) return false
  const { parentId, maintenant = new Date() } = options
  return exemptions.some(ex =>
    ex.ecart_id === ecartId
    && estExemptionActive(ex, maintenant)
    && (!parentId || !ex.parent_id || ex.parent_id === parentId),
  )
}

/** Renvoie l'exemption accordée qui couvre un écart, s'il y en a une. */
export function trouverExemptionCouvrantEcart<T extends ExemptionPourCouverture>(
  ecartId: string | undefined | null,
  exemptions: readonly T[] | null | undefined,
  options: { parentId?: string | null; maintenant?: Date } = {},
): T | undefined {
  if (!ecartId || !exemptions) return undefined
  const { parentId, maintenant = new Date() } = options
  return exemptions.find(ex =>
    ex.ecart_id === ecartId
    && estExemptionActive(ex, maintenant)
    && (!parentId || !ex.parent_id || ex.parent_id === parentId),
  )
}

// lib/domainesInspecteur.ts
// Domaines d'inspection fixes des inspecteurs (référentiel unique).
// Un inspecteur exerce dans un seul de ces 4 domaines, dans lequel il
// progresse par nomination (Cadre technique → Stagiaire → Titulaire → Principal).

export const DOMAINES_INSPECTEUR = [
  { id: 'exploitation', label: 'Exploitation', specialite: 'EXPL' },
  { id: 'sli', label: 'SLI-RA', specialite: 'SLI_RA' },
  { id: 'genie_civil', label: 'Génie civil', specialite: 'GC' },
  { id: 'genie_electrique', label: 'Génie électrique', specialite: 'GE' },
] as const

export type DomaineInspecteur = (typeof DOMAINES_INSPECTEUR)[number]['id']
export type SpecialiteInspecteur = (typeof DOMAINES_INSPECTEUR)[number]['specialite']

function sansAccent(valeur: string): string {
  return valeur
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

// Alias tolérés : identifiants historiques, codes de spécialité, codes de
// compétences déclaratives (SGS/COP/OPS, PHY/OLS, ELEC/MFP, SLI/RA), sous-domaines AGA.
const ALIAS: Record<string, DomaineInspecteur> = {
  // Exploitation
  exploitation: 'exploitation',
  explo: 'exploitation',
  expl: 'exploitation',
  'aga/exploit': 'exploitation',
  sgs: 'exploitation',
  cop: 'exploitation',
  ops: 'exploitation',
  'exploitation (aga)': 'exploitation',
  // SLI-RA (inclut l'ancien domaine séparé « risque animalier »)
  sli: 'sli',
  'sli-ra': 'sli',
  'sli ra': 'sli',
  sli_ra: 'sli',
  slira: 'sli',
  ra: 'sli',
  'risque animalier': 'sli',
  risque_animalier: 'sli',
  'risque-animalier': 'sli',
  'sauvetage et lutte incendie (sli)': 'sli',
  'sauvetage et lutte contre l incendie': 'sli',
  'sli et risque animalier': 'sli',
  'aga/sli_ra': 'sli',
  // Génie civil
  genie_civil: 'genie_civil',
  'genie-civil': 'genie_civil',
  'genie civil': 'genie_civil',
  gc: 'genie_civil',
  phy: 'genie_civil',
  ols: 'genie_civil',
  'aga/genie_civ': 'genie_civil',
  // Génie électrique
  genie_electrique: 'genie_electrique',
  'genie-electrique': 'genie_electrique',
  'genie electrique': 'genie_electrique',
  ge: 'genie_electrique',
  elec: 'genie_electrique',
  mfp: 'genie_electrique',
  'aga/genie_elec': 'genie_electrique',
}

const SPECIALITE_VERS_DOMAINE: Record<string, DomaineInspecteur> = {
  EXPL: 'exploitation',
  SLI_RA: 'sli',
  GC: 'genie_civil',
  GE: 'genie_electrique',
}

/**
 * Normalise une valeur (id, libellé, code de spécialité, code de compétence)
 * vers l'un des 4 domaines canoniques. Retourne undefined si non reconnue.
 */
export function normaliserDomaineInspecteur(valeur: unknown): DomaineInspecteur | undefined {
  if (typeof valeur !== 'string') return undefined
  const brut = valeur.trim()
  if (!brut) return undefined
  const specialite = SPECIALITE_VERS_DOMAINE[brut.toUpperCase()]
  if (specialite) return specialite
  return ALIAS[sansAccent(brut)]
}

/** Libellé affichable d'un domaine inspecteur. */
export function libelleDomaineInspecteur(valeur: unknown): string {
  const normalise = normaliserDomaineInspecteur(valeur)
  if (normalise) return DOMAINES_INSPECTEUR.find(d => d.id === normalise)?.label || normalise
  return typeof valeur === 'string' && valeur.trim() ? valeur : 'Non renseigné'
}

/** Domaine principal déduit de la première spécialité reconnue du compte. */
export function domaineDepuisSpecialites(specialites: unknown): DomaineInspecteur | undefined {
  if (!Array.isArray(specialites)) return undefined
  for (const sp of specialites) {
    if (typeof sp !== 'string') continue
    const parSpecialite = SPECIALITE_VERS_DOMAINE[sp.trim().toUpperCase()]
    if (parSpecialite) return parSpecialite
    const parAlias = normaliserDomaineInspecteur(sp)
    if (parAlias) return parAlias
  }
  return undefined
}

/** Domaine principal déduit des compétences déclaratives du compte. */
export function domaineDepuisCompetences(
  competences: Array<{ domaine?: unknown }> | undefined | null,
): DomaineInspecteur | undefined {
  if (!Array.isArray(competences)) return undefined
  for (const c of competences) {
    const domaine = c && typeof c === 'object' ? c.domaine : c
    const normalise = normaliserDomaineInspecteur(domaine)
    if (normalise) return normalise
  }
  return undefined
}

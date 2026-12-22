// lib/usoap/constantes.ts
// Constantes métier USOAP CMA — AGA (termes français : PAC, EC, déficience, etc.)

export const USOAP_DOMAINE_DEFAUT = 'AGA'
export const USOAP_NB_PQ_AGA_2024 = 153

export const EC_CODES = ['EC-1', 'EC-2', 'EC-3', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8'] as const
export type EcCode = (typeof EC_CODES)[number]

export const EC_LIBELLES: Record<EcCode, string> = {
  'EC-1': 'Législation primaire de l’aviation civile',
  'EC-2': 'Organisation de l’aviation civile',
  'EC-3': 'Personnel navigant et licences',
  'EC-4': 'Exploitation technique des aéronefs',
  'EC-5': 'Navigabilité des aéronefs',
  'EC-6': 'Aérodromes',
  'EC-7': 'Services de la navigation aérienne',
  'EC-8': 'Enquêtes sur les accidents et incidents d’aviation civile',
}

export const STATUTS_EDITION = ['brouillon', 'active', 'remplacee', 'archivee'] as const
export const STATUTS_CYCLE = ['en_cours', 'cloture', 'archive'] as const
export const STATUTS_MISSION = ['confirmee_oaci', 'realisee', 'annulee'] as const
export const TYPES_MISSION = ['full_scope', 'icvm'] as const

export const STATUTS_OFFICIELS = [
  'satisfaisant',
  'non_satisfaisant',
  'non_applicable',
  'non_evalue',
] as const
export type StatutOfficiel = (typeof STATUTS_OFFICIELS)[number]

export const STATUTS_INTERNES = [
  'satisfaisant',
  'non_satisfaisant',
  'en_cours_analyse',
  'a_verifier',
  'na',
] as const
export type StatutInterne = (typeof STATUTS_INTERNES)[number]

export const STATUTS_INTERNES_LIBELLES: Record<StatutInterne, string> = {
  satisfaisant: 'Satisfaisant',
  non_satisfaisant: 'Non satisfaisant',
  en_cours_analyse: 'En cours d’analyse',
  a_verifier: 'À vérifier',
  na: 'N/A',
}

export const STATUTS_OFFICIELS_LIBELLES: Record<StatutOfficiel, string> = {
  satisfaisant: 'Satisfaisant',
  non_satisfaisant: 'Non satisfaisant',
  non_applicable: 'Non applicable',
  non_evalue: 'Non évalué',
}

export const STATUTS_SOUMISSION_PAC = [
  'non_soumis',
  'soumis_en_attente',
  'accepte',
  'retourne_complement',
  'rejete',
] as const
export type StatutSoumissionPac = (typeof STATUTS_SOUMISSION_PAC)[number]

export const STATUTS_SOUMISSION_PAC_LIBELLES: Record<StatutSoumissionPac, string> = {
  non_soumis: 'Non soumis',
  soumis_en_attente: 'Soumis — en attente d’évaluation OACI',
  accepte: 'Accepté par l’OACI',
  retourne_complement: 'Retourné pour complément',
  rejete: 'Rejeté',
}

export const ETAPES_PAC = [
  'planifiee',
  'en_cours',
  'declaree_realisee',
  'mise_en_oeuvre_demontree',
  'efficacite_verifiee',
  'deficience_resolue',
] as const
export type EtapePac = (typeof ETAPES_PAC)[number]

export const ETAPES_PAC_LIBELLES: Record<EtapePac, string> = {
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  declaree_realisee: 'Déclarée réalisée',
  mise_en_oeuvre_demontree: 'Mise en œuvre démontrée',
  efficacite_verifiee: 'Efficacité vérifiée',
  deficience_resolue: 'Déficience résolue',
}

export const STATUTS_ETAPE_PAC = [
  'a_faire',
  'en_cours',
  'atteinte',
  'non_atteinte',
  'non_applicable',
] as const
export type StatutEtapePac = (typeof STATUTS_ETAPE_PAC)[number]

export const STATUTS_MISE_EN_OEUVRE_PAC = [
  'planifie',
  'en_cours',
  'declare_realise',
  'mise_en_oeuvre_demontree',
  'efficacite_verifiee',
  'deficience_resolue',
  'annule',
] as const

export const STATUTS_VALIDATION_PREUVE = [
  'brouillon',
  'proposee_ia',
  'en_attente',
  'validee',
  'rejetee',
  'obsolete',
] as const

export const NATURES_PREUVE = [
  'documentaire',
  'operationnelle',
  'conception',
  'mise_en_oeuvre',
  'efficacite',
] as const

export const PERTINENCES_PREUVE = [
  'directe',
  'indirecte',
  'complementaire',
  'faible',
  'non_pertinente',
] as const

export const RUBRIQUES_PREUVES_DEFAUT = [
  { code: 'R1', libelle: 'Cadre légal et réglementaire', ordre: 1 },
  { code: 'R2', libelle: 'Politiques, manuels et procédures', ordre: 2 },
  { code: 'R3', libelle: 'Organisation, rôles et responsabilités', ordre: 3 },
  { code: 'R4', libelle: 'Programmes, plans et objectifs', ordre: 4 },
  { code: 'R5', libelle: 'Ressources humaines, formation et compétences', ordre: 5 },
  { code: 'R6', libelle: 'Ressources techniques, infrastructures et outils', ordre: 6 },
  { code: 'R7', libelle: 'Enregistrements de mise en œuvre et données d’exploitation', ordre: 7 },
  { code: 'R8', libelle: 'Activités de surveillance, contrôle et inspections', ordre: 8 },
  { code: 'R9', libelle: 'Traitement des écarts, actions correctives et amélioration continue', ordre: 9 },
  { code: 'R10', libelle: 'Preuves d’efficacité et résultats mesurés', ordre: 10 },
] as const

export const FORMULE_EI_VERSION = 'USOAP-EI-v1'
export const FORMULE_EI_TEXTE = 'EI = (Nombre de PQ satisfaisantes / Nombre de PQ applicables) × 100'

export const ROLES_USOAP_LECTURE = ['admin', 'inspector', 'dg_anacim'] as const
export const ROLES_USOAP_ECRITURE = ['admin', 'inspector'] as const
export const ROLES_USOAP_VALIDATION = ['admin'] as const
export const ROLES_USOAP_DG = ['admin', 'dg_anacim'] as const

export const STATUTS_CONTRIBUTION = ['ouverte', 'en_revue', 'acceptee', 'refusee', 'appliquee', 'cloturee'] as const
export type StatutContribution = (typeof STATUTS_CONTRIBUTION)[number]

export const TYPES_DEMANDE_CONTRIBUTION = ['correction', 'suggestion', 'demande_preuve', 'demande_evaluation'] as const
export type TypeDemandeContribution = (typeof TYPES_DEMANDE_CONTRIBUTION)[number]

export const CIBLES_CONTRIBUTION = [
  'pq', 'preuve', 'evaluation', 'document', 'pac',
  'resultat_officiel', 'deficience', 'referentiel', 'autre',
] as const
export type CibleContribution = (typeof CIBLES_CONTRIBUTION)[number]

export const PRIORITES_CONTRIBUTION = ['basse', 'moyenne', 'haute', 'critique'] as const
export type PrioriteContribution = (typeof PRIORITES_CONTRIBUTION)[number]

export const LIBELLES_TYPES_DEMANDE_CONTRIBUTION: Record<TypeDemandeContribution, string> = {
  correction: 'Correction',
  suggestion: 'Suggestion',
  demande_preuve: 'Demande de preuve',
  demande_evaluation: 'Demande d’évaluation',
}

export const LIBELLES_STATUTS_CONTRIBUTION: Record<StatutContribution, string> = {
  ouverte: 'Ouverte',
  en_revue: 'En revue',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  appliquee: 'Appliquée',
  cloturee: 'Clôturée',
}

export function normaliserCodeEc(valeur: string): EcCode | null {
  const brut = String(valeur || '').trim().toUpperCase()
    .replace(/É/g, 'E')
    .replace(/\s+/g, '')
  const m = brut.match(/^EC-?([1-8])$/)
  if (!m) return null
  return (`EC-${m[1]}`) as EcCode
}

export function estEcCode(valeur: string | null | undefined): valeur is EcCode {
  return !!valeur && (EC_CODES as readonly string[]).includes(valeur)
}

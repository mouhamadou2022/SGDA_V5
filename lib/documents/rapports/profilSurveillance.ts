// lib/documents/rapports/profilSurveillance.ts
// Profils de rapport adaptés au type de surveillance (périodique, inopinée,
// suivi des écarts, mise en œuvre PAC, mixte, certification, homologation…).
// Source unique utilisée par l'éditeur, l'impression et les exports PDF/Word.

export type CleSectionRapport =
  | 'resume'
  | 'introduction'
  | 'methodologie'
  | 'equipe'
  | 'deroulement'
  | 'resultats'
  | 'preoccupations'
  | 'nonConformites'
  | 'recommandations'
  | 'conclusion'
  | 'annexes'

export type ProfilRapportSurveillance =
  | 'periodique'
  | 'inopine'
  | 'speciale'
  | 'maintien'
  | 'certification'
  | 'homologation'
  | 'suivi_ecarts'
  | 'mise_oeuvre_pac'
  | 'mixte'
  | 'audit'

export interface DefinitionProfilRapport {
  code: ProfilRapportSurveillance
  label: string
  focus: string
  iaFocus: string
  sections: CleSectionRapport[]
  titresDefaut?: Partial<Record<CleSectionRapport, string>>
}

export const TITRES_RACINE_BASE: Record<CleSectionRapport, string> = {
  resume: 'RÉSUMÉ EXÉCUTIF DÉCISIONNEL',
  introduction: 'INTRODUCTION ET CONTEXTE',
  methodologie: 'MÉTHODOLOGIE ET DÉMARCHE',
  equipe: "ÉQUIPE D'INSPECTION",
  deroulement: "DÉROULEMENT DE L'INSPECTION",
  resultats: "RÉSULTATS DE L'INSPECTION",
  preoccupations: 'PRÉOCCUPATIONS DE SÉCURITÉ',
  nonConformites: 'NON-CONFORMITÉS IDENTIFIÉES',
  recommandations: 'RECOMMANDATIONS',
  conclusion: 'CONCLUSION',
  annexes: 'ANNEXES',
}

const TOUTES_SECTIONS: CleSectionRapport[] = [
  'resume', 'introduction', 'methodologie', 'equipe', 'deroulement',
  'resultats', 'preoccupations', 'nonConformites', 'recommandations', 'conclusion', 'annexes',
]

const SECTIONS_SUIVI: CleSectionRapport[] = [
  'resume', 'introduction', 'methodologie', 'equipe', 'resultats', 'preoccupations', 'recommandations', 'conclusion', 'annexes',
]

const SECTIONS_INOPINE: CleSectionRapport[] = [
  'resume', 'introduction', 'methodologie', 'equipe', 'deroulement', 'resultats', 'preoccupations', 'nonConformites', 'recommandations', 'conclusion', 'annexes',
]

export const PROFILS_RAPPORT_SURVEILLANCE: Record<ProfilRapportSurveillance, DefinitionProfilRapport> = {
  periodique: {
    code: 'periodique',
    label: 'Surveillance périodique',
    focus: 'conformité continue, PAC antérieurs et tendance du profil de risque',
    iaFocus: "Accentue le suivi de la conformité continue, l'évolution des PAC depuis la dernière inspection et les tendances du profil de risque C1-C5.",
    sections: TOUTES_SECTIONS,
  },
  certification: {
    code: 'certification',
    label: 'Certification initiale / renouvellement',
    focus: 'conformité au référentiel de certification et PAC issus de la certification',
    iaFocus: "Accentue la vérification de conformité au référentiel de certification, l'analyse des PAC issus du processus de certification et les prérequis réglementaires.",
    sections: TOUTES_SECTIONS,
  },
  homologation: {
    code: 'homologation',
    label: 'Homologation',
    focus: 'conformité aux normes d’homologation, infrastructures et équipements',
    iaFocus: "Concentre-toi sur la conformité aux normes d'homologation OACI, l'état des infrastructures, les équipements de navigation aérienne et les aides visuelles.",
    sections: TOUTES_SECTIONS,
  },
  maintien: {
    code: 'maintien',
    label: 'Maintien de la surveillance continue',
    focus: 'maintien du niveau de sécurité, PAC en cours et tendances',
    iaFocus: "Analyse le maintien du niveau de sécurité, l'état d'avancement des PAC en cours et les tendances du profil de risque. Mets en évidence les régressions ou améliorations.",
    sections: TOUTES_SECTIONS,
    titresDefaut: {
      resultats: 'RÉSULTATS DU MAINTIEN DE LA SURVEILLANCE',
      recommandations: 'RECOMMANDATIONS DE MAINTIEN',
    },
  },
  audit: {
    code: 'audit',
    label: 'Audit complet',
    focus: 'conformité globale du système de gestion de la sécurité',
    iaFocus: "Mène une analyse globale du système de gestion de la sécurité : conformité, maturité SGS, écarts structurants et capacité d'amélioration continue.",
    sections: TOUTES_SECTIONS,
  },
  inopine: {
    code: 'inopine',
    label: 'Inspection inopinée',
    focus: 'constats immédiats, non-conformités critiques et sécurité immédiate',
    iaFocus: "Priorise les constats de sécurité immédiats et les non-conformités critiques ou élevées. Sois direct et factuel. Limite l'analyse historique pour te concentrer sur l'instant présent.",
    sections: SECTIONS_INOPINE,
    titresDefaut: {
      introduction: "OBJET ET CONTEXTE DE L'INSPECTION INOPINÉE",
      methodologie: "MÉTHODOLOGIE ET DÉMARCHE DE L'INSPECTION INOPINÉE",
      resultats: "CONSTATS DE L'INSPECTION INOPINÉE",
      preoccupations: 'PRÉOCCUPATIONS DE SÉCURITÉ IMMÉDIATES',
    },
  },
  speciale: {
    code: 'speciale',
    label: 'Surveillance spéciale / urgence',
    focus: 'constats ciblés, risques immédiats et mesures conservatoires',
    iaFocus: "Concentre-toi sur l'objet précis de la surveillance spéciale ou de l'urgence, les risques immédiats et les mesures conservatoires attendues.",
    sections: SECTIONS_INOPINE,
    titresDefaut: {
      introduction: 'OBJET ET CONTEXTE DE LA SURVEILLANCE SPÉCIALE',
      methodologie: 'MÉTHODOLOGIE ET DÉMARCHE DE LA SURVEILLANCE SPÉCIALE',
      resultats: 'CONSTATS DE LA SURVEILLANCE SPÉCIALE',
    },
  },
  suivi_ecarts: {
    code: 'suivi_ecarts',
    label: 'Suivi des écarts',
    focus: 'vérification de la levée des écarts, PAC soumis, preuves et clôture',
    iaFocus: "Analyse en détail l'état de chaque écart, la qualité des PAC et preuves soumis, ainsi que les délais de régularisation. Vérifie l'efficacité des actions correctives et le taux de clôture.",
    sections: SECTIONS_SUIVI,
    titresDefaut: {
      introduction: 'OBJET ET CONTEXTE DU SUIVI DES ÉCARTS',
      methodologie: 'MÉTHODOLOGIE ET DÉMARCHE DU SUIVI DES ÉCARTS',
      resultats: 'RÉSULTATS DU SUIVI DES ÉCARTS',
      preoccupations: 'POINTS DE VIGILANCE DU SUIVI',
      recommandations: 'SUITES À DONNER ET ACTIONS ATTENDUES',
      conclusion: 'CONCLUSION DU SUIVI',
    },
  },
  mise_oeuvre_pac: {
    code: 'mise_oeuvre_pac',
    label: 'Mise en œuvre des PAC',
    focus: 'avancement des plans d’actions correctives et preuves de réalisation',
    iaFocus: "Évalue l'avancement de chaque PAC, la qualité des preuves fournies et les délais de réalisation. Propose des ajustements si nécessaire.",
    sections: SECTIONS_SUIVI,
    titresDefaut: {
      introduction: 'OBJET ET CONTEXTE DE LA MISE EN ŒUVRE DES PAC',
      methodologie: 'MÉTHODOLOGIE ET DÉMARCHE DE SUIVI DES PAC',
      resultats: 'RÉSULTATS ET AVANCEMENT DES PAC',
      preoccupations: 'POINTS DE VIGILANCE SUR LES PAC',
      recommandations: 'ACTIONS ATTENDUES ET ÉCHÉANCES',
      conclusion: 'CONCLUSION SUR LA MISE EN ŒUVRE DES PAC',
    },
  },
  mixte: {
    code: 'mixte',
    label: 'Surveillance mixte (conformité et suivi)',
    focus: 'conformité du site et suivi des écarts/PAC dans un même rapport',
    iaFocus: "Traite à la fois la conformité constatée (checklist standard) et le suivi des écarts/PAC. Distingue clairement les nouvelles non-conformités de l'état de traitement des écarts antérieurs.",
    sections: TOUTES_SECTIONS,
    titresDefaut: {
      resume: 'RÉSUMÉ EXÉCUTIF DÉCISIONNEL — CONFORMITÉ ET SUIVI',
      methodologie: "MÉTHODOLOGIE ET DÉMARCHE D'ÉVALUATION",
      resultats: 'RÉSULTATS DE CONFORMITÉ ET DU SUIVI',
      recommandations: 'RECOMMANDATIONS ET SUITES À DONNER',
    },
  },
}

export interface ContexteProfilRapport {
  type?: string | null
  aChecklistStandard?: boolean
  aSuiviEcarts?: boolean
  aPac?: boolean
}

export function resoudreProfilRapport(ctx: ContexteProfilRapport): DefinitionProfilRapport {
  const type = String(ctx.type || '').trim().toLowerCase()
  const aSuivi = Boolean(ctx.aSuiviEcarts)
  const aPac = Boolean(ctx.aPac)
  const aStandard = Boolean(ctx.aChecklistStandard)

  if (type === 'suivi_ecarts') return aStandard ? PROFILS_RAPPORT_SURVEILLANCE.mixte : PROFILS_RAPPORT_SURVEILLANCE.suivi_ecarts
  if (type === 'mise_oeuvre_pac') return aStandard ? PROFILS_RAPPORT_SURVEILLANCE.mixte : PROFILS_RAPPORT_SURVEILLANCE.mise_oeuvre_pac
  if (type === 'inopine' || type === 'inopinee') return PROFILS_RAPPORT_SURVEILLANCE.inopine
  if (type === 'speciale' || type === 'urgence') return PROFILS_RAPPORT_SURVEILLANCE.speciale
  if (type === 'certification') return PROFILS_RAPPORT_SURVEILLANCE.certification
  if (type === 'homologation') return PROFILS_RAPPORT_SURVEILLANCE.homologation
  if (type === 'audit_complet') return PROFILS_RAPPORT_SURVEILLANCE.audit
  if (type === 'maintien') return (aSuivi || aPac) ? PROFILS_RAPPORT_SURVEILLANCE.mixte : PROFILS_RAPPORT_SURVEILLANCE.maintien
  if (aSuivi || aPac) return PROFILS_RAPPORT_SURVEILLANCE.mixte
  return PROFILS_RAPPORT_SURVEILLANCE.periodique
}

/**
 * Déduit le profil depuis l'objet surveillance : le type et les briques de
 * checklist réellement utilisées (standard, suivi des écarts, PAC).
 */
export function resoudreProfilDepuisSurveillance(
  surveillance: Record<string, unknown> | null | undefined,
  nbPointsChecklistStandard = 0,
): DefinitionProfilRapport {
  const surv = (surveillance || {}) as Record<string, any>
  const itemsSuivi = surv?.checklist_suivi_ecarts?.items
  const itemsPac = surv?.checklist_pac?.items
  const aSuiviEcarts = Array.isArray(itemsSuivi) && itemsSuivi.length > 0
  const aPac = Array.isArray(itemsPac) && itemsPac.length > 0
  const hierarchie = surv?.checklist_hierarchy && typeof surv.checklist_hierarchy === 'object'
    ? Object.keys(surv.checklist_hierarchy).length > 0
    : false
  const aChecklistStandard = nbPointsChecklistStandard > 0 || hierarchie
  return resoudreProfilRapport({
    type: typeof surv?.type === 'string' ? surv.type : null,
    aChecklistStandard,
    aSuiviEcarts,
    aPac,
  })
}

export function titreRacineBase(profil: DefinitionProfilRapport, cle: CleSectionRapport): string {
  return profil.titresDefaut?.[cle] || TITRES_RACINE_BASE[cle]
}

/** Numéro de la section racine dans l'ordre du profil (les sections libres s'insèrent avant les annexes). */
export function numeroSectionRacine(
  profil: DefinitionProfilRapport,
  cle: CleSectionRapport,
  nombreSectionsPersonnalisees = 0,
): number {
  const index = profil.sections.indexOf(cle)
  if (index < 0) return 0
  const numero = index + 1
  if (cle === 'annexes') return numero + Math.max(0, nombreSectionsPersonnalisees)
  return numero
}

export function titreRacineNumerote(
  profil: DefinitionProfilRapport,
  cle: CleSectionRapport,
  nombreSectionsPersonnalisees = 0,
): string {
  const numero = numeroSectionRacine(profil, cle, nombreSectionsPersonnalisees)
  const titre = titreRacineBase(profil, cle)
  return numero > 0 ? `${numero}. ${titre}` : titre
}

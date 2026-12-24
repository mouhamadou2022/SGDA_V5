// lib/workflow/decisionChecklists.ts
// Moteur unique de décision des checklists d'une surveillance.
// Source de vérité pure (aucun store, aucun réseau) consommée par :
//  - la navigation (page surveillance, cartes, module surveillance) ;
//  - l'affichage des checklists / onglets (page checklist) ;
//  - la signature (checklistsUtilisees) ;
//  - le moteur de risque (règles d'override par type de mission).
//
// Règles :
//  1. Missions dédiées : suivi_ecarts → suivi seul ; mise_oeuvre_pac → PAC seul.
//  2. Portée SGS seule → évaluation PAOE seule (aucune checklist standard/suivi/PAC).
//  3. Maintien / audit complet → standard + suivi des écarts + PAC (module mixte).
//  4. Certification / homologation → checklist standard.
//  5. Autre mission → checklist standard (socle) + briques recommandées par le
//     moteur de risque (profil + écarts), sans jamais masquer une brique déjà
//     renseignée en base.
//  6. Pour la signature, seules les briques réellement utilisées comptent :
//     standard (socle) + missions dédiées + briques non vides en base.

import type { TypeChecklist } from '../domaines'

export type ModeChecklistSurveillance = 'standard' | 'suivi' | 'pac' | 'mixte' | 'sgs'
export type OngletChecklist = 'standard' | 'suivi' | 'pac'
export type TypeUrlChecklist = 'standard' | 'sgs' | 'suivi' | 'pac' | 'mixte'

export const ORDRE_CHECKLISTS: readonly TypeChecklist[] = ['standard', 'suivi_ecarts', 'pac']

export type SourceDecisionChecklists = 'mission' | 'sgs' | 'recommandation' | 'defaut'

export interface EntreeDecisionChecklists {
  type?: string | null
  portee?: readonly string[] | null
  /** Recommandation du moteur de risque (profil + écarts) pour une mission générique. */
  recommandation?: readonly TypeChecklist[] | null
  /** Briques déjà renseignées en base : ne jamais masquer un travail existant. */
  checklistsPersistees?: Partial<Record<TypeChecklist, boolean>> | null
}

export interface DecisionChecklists {
  /** Checklists pertinentes (onglets / écrans) dans l'ordre canonique. */
  types: TypeChecklist[]
  /** Checklists réellement utilisées pour la signature (onglets vides ignorés). */
  utilisees: TypeChecklist[]
  mode: ModeChecklistSurveillance
  initialTab: OngletChecklist
  source: SourceDecisionChecklists
  sgsSeul: boolean
}

/**
 * Override explicite imposé par le type de mission.
 * Retourne null pour les missions génériques (périodique, inopinée, spéciale…)
 * où la recommandation du moteur de risque s'applique.
 */
export function typesChecklistImposesParMission(typeMission?: string | null): TypeChecklist[] | null {
  const type = (typeMission || '').trim().toLowerCase()
  if (type === 'certification' || type === 'homologation') return ['standard']
  if (type === 'suivi_ecarts') return ['suivi_ecarts']
  if (type === 'mise_oeuvre_pac') return ['pac']
  if (type === 'maintien' || type === 'audit_complet') return ['standard', 'suivi_ecarts', 'pac']
  return null
}

export function normaliserTypesChecklist(types: readonly TypeChecklist[]): TypeChecklist[] {
  return ORDRE_CHECKLISTS.filter(t => types.includes(t))
}

export function modeChecklistDepuisTypes(
  types: readonly TypeChecklist[],
): { mode: Exclude<ModeChecklistSurveillance, 'sgs'>; initialTab: OngletChecklist } {
  const hasStandard = types.includes('standard')
  const hasSuivi = types.includes('suivi_ecarts')
  const hasPac = types.includes('pac')

  if ((hasStandard && (hasSuivi || hasPac)) || (hasSuivi && hasPac)) {
    return {
      mode: 'mixte',
      initialTab: hasStandard ? 'standard' : hasSuivi ? 'suivi' : 'pac',
    }
  }
  if (hasSuivi) return { mode: 'suivi', initialTab: 'suivi' }
  if (hasPac) return { mode: 'pac', initialTab: 'pac' }
  return { mode: 'standard', initialTab: 'standard' }
}

export function estPorteeSgsSeule(portee?: readonly string[] | null): boolean {
  return !!portee && portee.length === 1 && portee[0] === 'SGS'
}

export function deciderChecklistsSurveillance(entree: EntreeDecisionChecklists): DecisionChecklists {
  const type = (entree.type || '').trim().toLowerCase()
  const portee = entree.portee || []
  const dedieSuivi = type === 'suivi_ecarts'
  const dediePac = type === 'mise_oeuvre_pac'
  const persistees = entree.checklistsPersistees || {}

  // 1. Missions dédiées : une seule checklist, même si la portée inclut SGS.
  if (dedieSuivi || dediePac) {
    const seul: TypeChecklist = dedieSuivi ? 'suivi_ecarts' : 'pac'
    const info = modeChecklistDepuisTypes([seul])
    return {
      types: [seul],
      utilisees: [seul],
      mode: info.mode,
      initialTab: info.initialTab,
      source: 'mission',
      sgsSeul: false,
    }
  }

  // 2. Portée SGS seule : l'évaluation PAOE est la seule checklist.
  if (estPorteeSgsSeule(portee)) {
    return {
      types: [],
      utilisees: [],
      mode: 'sgs',
      initialTab: 'standard',
      source: 'sgs',
      sgsSeul: true,
    }
  }

  const imposes = typesChecklistImposesParMission(type)
  let base: TypeChecklist[]
  let source: SourceDecisionChecklists
  if (imposes) {
    base = imposes
    source = 'mission'
  } else {
    const reco = normaliserTypesChecklist(entree.recommandation || [])
    // Le standard reste le socle pour toute mission non dédiée.
    base = reco.length > 0 ? normaliserTypesChecklist(['standard', ...reco]) : ['standard']
    source = reco.length > 0 ? 'recommandation' : 'defaut'
  }

  const persisteesListe = ORDRE_CHECKLISTS.filter(t => !!persistees[t])
  const types = normaliserTypesChecklist([...base, ...persisteesListe])

  // Signature : standard toujours requis (socle), briques dédiées déjà
  // traitées plus haut, autres briques requises seulement si non vides.
  const utilisees = types.filter(t => t === 'standard' || !!persistees[t])

  const info = modeChecklistDepuisTypes(types)
  return {
    types,
    utilisees,
    mode: info.mode,
    initialTab: info.initialTab,
    source,
    sgsSeul: false,
  }
}

/**
 * Résout la vue affichée : l'URL reste prioritaire pour l'accès direct
 * (?type=pac, ?type=suivi…), sauf pour la checklist standard d'un module
 * mixte (maintien/audit) qui doit ouvrir le module mixte complet.
 */
export function resoudreVueChecklist(
  decision: DecisionChecklists,
  typeUrl?: string | null,
): { mode: ModeChecklistSurveillance; initialTab: OngletChecklist } {
  const url = (typeUrl || '').trim().toLowerCase()
  if (!url) return { mode: decision.mode, initialTab: decision.initialTab }
  if (url === 'mixte') return { mode: 'mixte', initialTab: decision.initialTab }
  if (url === 'standard') {
    // Seules les missions qui imposent le module mixte (maintien/audit) ou une
    // brique persistée avec la mission ouvrent le mixte depuis `?type=standard`.
    if (decision.mode === 'mixte' && decision.source === 'mission') {
      return { mode: 'mixte', initialTab: 'standard' }
    }
    return { mode: 'standard', initialTab: 'standard' }
  }
  if (url === 'suivi') return { mode: 'suivi', initialTab: 'suivi' }
  if (url === 'pac') return { mode: 'pac', initialTab: 'pac' }
  if (url === 'sgs') return { mode: 'sgs', initialTab: 'standard' }
  return { mode: decision.mode, initialTab: decision.initialTab }
}

export function routeChecklistDepuisDecision(decision: DecisionChecklists): TypeUrlChecklist {
  return decision.mode
}

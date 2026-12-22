// lib/ia/skills/constantes.ts
// Constantes partagées du système de Skills AERORISQ.

import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import type { IntentionOrchestrateur } from '@/lib/ia/orchestrateur/typesTaches'
import type { NiveauComplexite } from './types'

/** Nombre maximal absolu de Skills mobilisés sur une même demande. */
export const MAX_SKILLS_ABSOLU = 5

/** Limites par défaut selon la complexité de la tâche (surchargées par env). */
export const LIMITES_SKILLS_DEFAUT: Record<NiveauComplexite, number> = {
  simple: 1,
  moyenne: 2,
  complexe: 3,
}

/** Complexité déduite de l'intention d'orchestration (déterministe). */
export const COMPLEXITE_PAR_INTENTION: Record<IntentionOrchestrateur, NiveauComplexite> = {
  general: 'simple',
  planning: 'simple',
  checklist: 'simple',
  formation: 'simple',
  surveillance: 'moyenne',
  registre: 'moyenne',
  certification: 'moyenne',
  homologation: 'moyenne',
  evenement: 'moyenne',
  dossier: 'complexe',
  dg: 'moyenne',
  portail: 'simple',
  risque: 'moyenne',
  ecart: 'complexe',
  document: 'complexe',
}

/** Bornes de formatage du prompt (caractères). */
export const MAX_CARACTERES_SKILL = 3500
export const MAX_CARACTERES_TOTAL_SKILLS = 6000

/** Bornes de contenu validées à l'écriture. */
export const BORNES_SKILL = {
  instructionsMin: 20,
  instructionsMax: 4000,
  methodologieMax: 15,
  etapeLibelleMax: 150,
  etapeConsigneMax: 800,
  referencesMax: 20,
  referenceMax: 200,
  reglesMax: 20,
  regleTexteMax: 300,
  formatMax: 2000,
  declencheursMax: 20,
  declencheurMin: 2,
  declencheurMax: 80,
  documentsMax: 15,
  descriptionMax: 1000,
} as const

export const RANGS_CONFIDENTIALITE: Record<NiveauConfidentialite, number> = {
  public: 1,
  interne: 2,
  confidentiel: 3,
}

/**
 * Tâches AI Gateway pouvant porter un Skill. `Record<TacheIA, true>` force le
 * compilateur à signaler toute tâche nouvellement ajoutée au type `TacheIA`.
 */
const TACHES_SKILL_MAP: Record<TacheIA, true> = {
  assistant_public: true,
  supervision_publique: true,
  quiz_public: true,
  chat_interne: true,
  copilote_document: true,
  redaction_ecart: true,
  analyse_risque: true,
  analyse_evenement: true,
  synthese_risque: true,
  recommandations: true,
  bowtie: true,
  plan_actions: true,
  rapport_surveillance: true,
  certification: true,
  checklist: true,
  registre: true,
  generation_contenu: true,
  analyse_generique: true,
  transcription_audio: true,
}

export const TACHES_IA_SKILLS = Object.keys(TACHES_SKILL_MAP) as TacheIA[]

export function estTacheSkillAutorisee(valeur: unknown): valeur is TacheIA {
  return typeof valeur === 'string' && TACHES_IA_SKILLS.includes(valeur as TacheIA)
}

/** Comparaison de niveaux : `niveau` est-il au moins aussi strict que `plancher` ? */
export function confidentialiteCompatible(
  niveauTache: NiveauConfidentialite,
  plancherSkill: NiveauConfidentialite,
): boolean {
  return RANGS_CONFIDENTIALITE[niveauTache] >= RANGS_CONFIDENTIALITE[plancherSkill]
}

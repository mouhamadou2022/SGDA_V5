// lib/certification/equipeCertification.ts
// Équipe de certification : désignée une fois (phase 1, clé partagée
// `instruction`), elle reste la référence pour la phase 3 et le planning.
// Elle reste modifiable par l'administrateur (phase 1, 2 ou 3) avec
// propagation vers la phase 3, les groupes et le planning lié.
// Fonctions pures, sans accès au store.

import { lireInstruction } from '@/lib/instructionHabilitation'
import { normaliserExpertsExternes, type ExpertExterne } from './expertsExternes'
import {
  normaliserGroupes,
  synchroniserExpertsDansGroupes,
} from './groupesVerification'

export interface EquipeCertification {
  chef_id?: string
  equipe_ids: string[]
  experts: ExpertExterne[]
}

/** Équipe de certification effective : instruction (phase 1) prioritaire, experts fusionnés avec leurs accès. */
export function equipeDepuisPhases(phasesData: unknown): EquipeCertification {
  const phases = (phasesData && typeof phasesData === 'object' ? phasesData : {}) as Record<string, any>
  const instruction = lireInstruction(phases as never)
  const p3 = phases.phase3 || {}
  const expertsInstruction = normaliserExpertsExternes(instruction.externes || [])
  const expertsPhase3 = normaliserExpertsExternes(p3.experts_externes)

  const existantsParId = new Map(expertsPhase3.map(e => [e.id, e]))
  const existantsParNom = new Map(expertsPhase3.map(e => [e.nom.trim().toLowerCase(), e]))
  const source = expertsInstruction.length > 0 ? expertsInstruction : expertsPhase3

  const experts = source.map(expert => {
    const existant = existantsParId.get(expert.id) || existantsParNom.get(expert.nom.trim().toLowerCase())
    const acces = expert.acces_temporaire || existant?.acces_temporaire
    const email = expert.email || existant?.email
    return {
      ...expert,
      ...(email ? { email } : {}),
      ...(acces ? { acces_temporaire: acces } : {}),
    }
  })

  const equipeInstructionDefinie = !!instruction.chef_id
    || (instruction.equipe_ids || []).length > 0
    || expertsInstruction.length > 0

  return {
    chef_id: equipeInstructionDefinie ? instruction.chef_id : p3.chef_id,
    equipe_ids: equipeInstructionDefinie ? [...(instruction.equipe_ids || [])] : [...(p3.equipe_ids || [])],
    experts,
  }
}

/** Applique l'équipe de certification à la phase 3 (si elle existe) et resynchronise les groupes. */
export function synchroniserPhase3AvecEquipe(
  phasesData: Record<string, any>,
  equipe: EquipeCertification,
): Record<string, any> {
  const p3 = phasesData?.phase3
  if (!p3) return phasesData
  const groupes = synchroniserExpertsDansGroupes(normaliserGroupes(p3.groupes), equipe.experts)
  return {
    ...phasesData,
    phase3: {
      ...p3,
      ...(equipe.chef_id ? { chef_id: equipe.chef_id } : { chef_id: undefined }),
      equipe_ids: equipe.equipe_ids,
      experts_externes: equipe.experts,
      groupes,
    },
  }
}

/** Fusionne une nouvelle liste d'experts (instruction) avec les accès déjà ouverts. */
export function fusionnerExpertsAvecAcces(
  nouveaux: readonly ExpertExterne[],
  existants: readonly ExpertExterne[],
): ExpertExterne[] {
  const parId = new Map(existants.map(e => [e.id, e]))
  const parNom = new Map(existants.map(e => [e.nom.trim().toLowerCase(), e]))
  return normaliserExpertsExternes(nouveaux).map(expert => {
    const existant = parId.get(expert.id) || parNom.get(expert.nom.trim().toLowerCase())
    const acces = expert.acces_temporaire || existant?.acces_temporaire
    const email = expert.email || existant?.email
    return {
      ...expert,
      ...(email ? { email } : {}),
      ...(acces ? { acces_temporaire: acces } : {}),
    }
  })
}

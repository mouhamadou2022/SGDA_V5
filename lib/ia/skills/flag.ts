// lib/ia/skills/flag.ts
// Configuration runtime des Skills (serveur uniquement).
// `IA_SKILLS_ENABLED` est désactivé par défaut : aucun comportement ne change
// tant que le flag n'est pas explicitement activé.

import { LIMITES_SKILLS_DEFAUT, MAX_SKILLS_ABSOLU } from './constantes'
import type { NiveauComplexite } from './types'

function envVrai(valeur: string | undefined): boolean {
  const v = (valeur ?? '').trim().toLowerCase()
  return v === 'true' || v === '1'
}

export function skillsRuntimeActives(env: Record<string, string | undefined> = process.env): boolean {
  return envVrai(env.IA_SKILLS_ENABLED)
}

export function validationDualeRequise(env: Record<string, string | undefined> = process.env): boolean {
  return envVrai(env.IA_SKILLS_VALIDATION_DUAL)
}

function borneLimite(valeur: unknown, defaut: number): number {
  const n = Number(valeur)
  if (!Number.isFinite(n)) return defaut
  return Math.max(1, Math.min(MAX_SKILLS_ABSOLU, Math.floor(n)))
}

export function limitesSkillsDepuisEnv(
  env: Record<string, string | undefined> = process.env,
): Record<NiveauComplexite, number> {
  return {
    simple: borneLimite(env.IA_SKILLS_MAX_SIMPLE, LIMITES_SKILLS_DEFAUT.simple),
    moyenne: borneLimite(env.IA_SKILLS_MAX_MOYENNE, LIMITES_SKILLS_DEFAUT.moyenne),
    complexe: borneLimite(env.IA_SKILLS_MAX_COMPLEXE, LIMITES_SKILLS_DEFAUT.complexe),
  }
}

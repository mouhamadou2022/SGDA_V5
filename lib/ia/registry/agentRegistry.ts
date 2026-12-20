// lib/ia/registry/agentRegistry.ts
// Registre central des agents IA : expose la métadonnée de chaque agent
// (identité, capacité, icône) utilisée par l'UI du module Agents
// (onglet Apprentissage) et l'exécution des tâches personnalisées.
// Les définitions pures vivent dans `agentCatalogue.ts` (partageables serveur).

'use client'

import { assistantAgent } from '@/lib/ia/agents/assistantAgent'
import { riskAgent } from '@/lib/ia/agents/riskAgent'
import { ecartAgent } from '@/lib/ia/agents/ecartAgent'
import { reportAgent } from '@/lib/ia/agents/reportAgent'
import { registreAgent } from '@/lib/ia/agents/registreAgent'
import { certificationAgent } from '@/lib/ia/agents/certificationAgent'
import { checklistAgent } from '@/lib/ia/agents/checklistAgent'
import { inspecteurVirtuel } from '@/lib/ia/agents/inspecteurVirtuelAgent'
import { suggestionMLAgent } from '@/lib/ia/agents/suggestionMLAgent'
import { AGENT_REGISTRY, findAgent } from './agentCatalogue'

export { AGENT_REGISTRY, findAgent }

// ============================================================
// DÉPENDANCES D'EXÉCUTION (singletons réutilisés)
// ============================================================

/** Point d'accès des runners vers les singletons d'agents. */
export interface AgentRunDeps {
  assistantAgent: typeof assistantAgent
  riskAgent: typeof riskAgent
  ecartAgent: typeof ecartAgent
  reportAgent: typeof reportAgent
  registreAgent: typeof registreAgent
  certificationAgent: typeof certificationAgent
  checklistAgent: typeof checklistAgent
  inspecteurVirtuel: typeof inspecteurVirtuel
  suggestionMLAgent: typeof suggestionMLAgent
}

/** Accès des runners aux singletons (utile pour l'exécution des tâches personnalisées). */
export const agentRunDeps: AgentRunDeps = {
  assistantAgent,
  riskAgent,
  ecartAgent,
  reportAgent,
  registreAgent,
  certificationAgent,
  checklistAgent,
  inspecteurVirtuel,
  suggestionMLAgent,
}

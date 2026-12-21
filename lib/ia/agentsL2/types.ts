// lib/ia/agentsL2/types.ts
// Types partagés (client + serveur) des Agents AERORISQ (L2).
// Aucun import serveur ici : ce fichier est sûr à importer côté client.
//
// Un Agent est une COMPOSITION déclarative :
//  - instructions propres + format de restitution ;
//  - liste de Skills (méthodes, couche L0/L1) ;
//  - RAG optionnel (connaissances, Knowledge Layer) ;
//  - allowlist d'outils MCP (outils en lecture seule).
// Il n'élargit jamais les permissions et ses sorties restent soumises à
// validation humaine. Exécution exclusivement via l'AI Gateway.

import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'

export const STATUTS_AGENT = ['brouillon', 'valide', 'actif', 'desactive'] as const
export type StatutAgent = (typeof STATUTS_AGENT)[number]

export const ACTIONS_AUDIT_AGENT = [
  'creation',
  'edition_identite',
  'edition_brouillon',
  'creation_version',
  'validation_technique',
  'activation',
  'desactivation',
  'restauration',
  'test_execute',
  'execution',
] as const
export type ActionAuditAgent = (typeof ACTIONS_AUDIT_AGENT)[number]

export interface IdentiteAgent {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: TacheIA
  confidentialiteMin: NiveauConfidentialite
  priorite: number
}

/** Contenu versionné d'un Agent (ce qui est figé à la validation technique). */
export interface ContenuAgent {
  instructions: string
  formatRestitution: string
  /** Identifiants de Skills (méthodes) composés par l'Agent. */
  skills: string[]
  /** Active la récupération Knowledge Layer / RAG à l'exécution. */
  ragActif: boolean
  /** Noms d'outils MCP (lecture seule) autorisés pour cet Agent. */
  outilsMcp: string[]
}

export interface AgentDefinition extends IdentiteAgent {
  statut: StatutAgent
  versionActive: number | null
  creePar: string | null
  createdAt: string
  updatedAt: string
}

export interface VersionAgent extends ContenuAgent {
  id: string
  agentId: string
  version: number
  statut: StatutAgent
  empreinte: string
  creePar: string | null
  validePar: string | null
  valideLe: string | null
  createdAt: string
}

/** Empreinte minimale journalisée dans `ia_gateway_logs.metadata.agents`. */
export interface AgentJournalise {
  id: string
  version: number
  empreinte: string
}

export interface EntreeAuditAgent {
  id: string
  agentId: string
  version: number | null
  action: ActionAuditAgent
  acteur: string | null
  role: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

export interface UtilisationAgent {
  agentId: string
  total: number
  testAdmin: number
  dernierUsage: string | null
}

/** Description d'un outil MCP effectif (ou écarté) pour la composition d'un Agent. */
export interface OutilAgentEffectif {
  nom: string
  titre: string
  actif: boolean
  roleAutorise: boolean
  utilisable: boolean
  raison?: string
}

export interface SkillAgentEffectif {
  id: string
  nom: string
  version: number
  empreinte: string
}

/** Aperçu de composition d'une version d'Agent (sans contenu de prompt). */
export interface CompositionAgent {
  skillIdsDemandes: string[]
  skillsRetenus: SkillAgentEffectif[]
  skillsIgnores: Array<{ id: string; raison: string }>
  outilsDemandes: string[]
  outils: OutilAgentEffectif[]
  ragActif: boolean
  avertissements: string[]
  documentsRetires: number
}

export const MAX_SKILLS_AGENT = 8
export const MAX_OUTILS_AGENT = 10
export const MAX_APPELS_OUTILS_TEST = 3

export const BORNES_AGENT = {
  instructionsMin: 20,
  instructionsMax: 4000,
  formatMin: 10,
  formatMax: 2000,
  descriptionMax: 1000,
  nomMax: 120,
  domaineMax: 60,
} as const

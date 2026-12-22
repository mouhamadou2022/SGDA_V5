// lib/ia/orchestrateur/typesTaches.ts
// Types du coordinateur de tâches AERORISQ AI Orchestrator (Lot 3).
// Couche de coordination : réutilise strictement les agents existants
// (`AGENT_REGISTRY`), les modèles existants (`modelOrchestrator`), l'AI Gateway
// (`TacheIA`/`CATALOGUE_TACHES_IA`) et le Knowledge Layer (RAG hybride).

import type { ProfilRisque } from '@/lib/store'
import type { AgentDefinition } from '@/lib/ia/registry/types'
import type { ModelSelection } from '@/lib/ia/engines/modelOrchestrator'
import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import type { ExtraitCite } from '@/lib/ia/rag/reglementaireRag'

export type IntentionOrchestrateur =
  | 'risque'
  | 'ecart'
  | 'surveillance'
  | 'planning'
  | 'certification'
  | 'homologation'
  | 'checklist'
  | 'registre'
  | 'evenement'
  | 'dossier'
  | 'formation'
  | 'dg'
  | 'portail'
  | 'document'
  | 'general'

export interface DemandeOrchestrateur {
  requete: string
  intention?: IntentionOrchestrateur
  aerodromeId?: string
  aerodromeNom?: string
  profil?: ProfilRisque
  domaines?: string[]
  historique?: Array<{ role: 'user' | 'assistant'; content: string }>
  contexte?: Record<string, unknown>
  utiliserRag?: boolean
  maxTokens?: number
  /** Module applicatif émetteur (mémoire des corrections ciblée). */
  module?: string
  /** Agent émetteur (mémoire des corrections ciblée). */
  agentId?: string
}

export type TypeEtapeOrchestrateur =
  | 'contexte'
  | 'outil'
  | 'rag'
  | 'modele'
  | 'gateway'
  | 'validation'

export interface EtapePlanOrchestrateur {
  id: string
  libelle: string
  type: TypeEtapeOrchestrateur
  description: string
  agentId?: string
  tacheIA?: TacheIA
  outil?: string
}

export interface OutilOrchestrateurJournalise {
  nom: string
  statut: 'succes' | 'ignore' | 'erreur'
}

export interface SkillPlanifie {
  id: string
  nom: string
  version: number
  empreinte: string
}

export interface PlanOrchestrationIA {
  intention: IntentionOrchestrateur
  /** Agent existant du registre central (aucune duplication d'agent). */
  agentPrincipal: AgentDefinition
  /** Agents existants complémentaires (conseil / seconde lecture). */
  agentsAssocies: AgentDefinition[]
  /** Tâche existante du catalogue AI Gateway (routage, confidentialité, logs). */
  tacheGateway: TacheIA
  confidentialiteTache: NiveauConfidentialite
  ragRequis: boolean
  /** Sélection issue du modelOrchestrator existant (11 modèles déjà définis). */
  modeleAnalyse?: ModelSelection
  etapes: EtapePlanOrchestrateur[]
  /**
   * Skills actifs mobilisés — clé présente UNIQUEMENT si `IA_SKILLS_ENABLED=true`
   * et au moins un Skill correspondant à la demande (métadonnées sans contenu).
   */
  skills?: SkillPlanifie[]
  /** Toujours vrai : l'orchestrateur ne décide ni ne clôture à la place de l'humain. */
  validationHumaineRequise: true
  raisons: string[]
}

export interface ResultatOrchestrationIA {
  id: string
  horodatage: string
  intention: IntentionOrchestrateur
  plan: PlanOrchestrationIA
  reponse: string
  sources: ExtraitCite[]
  outils?: OutilOrchestrateurJournalise[]
  /** Identifiants des corrections validées injectées dans le prompt. */
  correctionsUtilisees?: string[]
  fournisseur?: string
  modele?: string
  mode?: 'local' | 'cloud'
  tokens?: { prompt?: number; completion?: number; total?: number }
  validationHumaineRequise: true
  avertissements: string[]
}

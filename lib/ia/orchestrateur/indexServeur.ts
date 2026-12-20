// lib/ia/orchestrateur/indexServeur.ts
// Point d'entrée SERVEUR de l'AERORISQ AI Orchestrator (routes API).
// Ne jamais importer ce fichier depuis un composant client.

export * from './typesTaches'
export {
  INTENTIONS_ORCHESTRATEUR,
  classifierIntention,
  estIntentionOrchestrateur,
  planifierOrchestrationIA,
} from './planificateur'
export {
  executerOrchestrationIA,
  type ContexteExecutionOrchestrateur,
} from './orchestrateurTaches'

// lib/ia/orchestrateur/index.ts
// Orchestrateur multi-agents AERORISQ — point d'entrée unique.
// Lot 3 : le diagnostic existant est étendu par un coordinateur de tâches
// (planificateur + exécution via AI Gateway/Knowledge Layer), sans dupliquer
// les agents ni les modèles.

export * from './types'
export * from './typesTaches'
export {
  lancerDiagnosticOrchestrateur,
  historiqueOrchestrateur,
  lireDernierDiagnostic,
  effacerHistoriqueOrchestrateur,
} from './orchestrateur'
export {
  INTENTIONS_ORCHESTRATEUR,
  classifierIntention,
  estIntentionOrchestrateur,
  planifierOrchestrationIA,
} from './planificateur'

// L'exécution serveur (AI Gateway + Knowledge Layer) est exportée séparément
// dans `orchestrateurTaches.ts` / `indexServeur.ts` pour ne pas embarquer de
// modules serveur (crypto, Supabase service_role) dans le bundle client.

// lib/ia/orchestrateur/outilsIntention.ts
// Correspondance pure intention orchestrateur → outils MCP lecture seule.
// Aucune définition d'outil n'est dupliquée : ce module pointe uniquement vers
// les noms du catalogue `lib/ia/mcp/catalogue.ts`. L'exécuteur MCP reste seul
// juge de l'activation, de l'allowlist de rôles et de l'audit.

import type { IntentionOrchestrateur } from './typesTaches'

export const OUTILS_MCP_PAR_INTENTION: Partial<Record<IntentionOrchestrateur, string[]>> = {
  risque: ['sgda_profil_risque', 'sgda_lister_aerodromes'],
  ecart: ['sgda_lister_ecarts'],
  surveillance: ['sgda_etat_surveillances'],
  planning: ['sgda_etat_planning'],
  certification: ['sgda_certifications_homologations'],
  homologation: ['sgda_certifications_homologations'],
  evenement: ['sgda_lister_evenements'],
  dossier: ['sgda_lister_dossiers'],
  formation: ['sgda_lister_formations'],
}

export function outilsMcpPourIntention(intention: IntentionOrchestrateur): string[] {
  return OUTILS_MCP_PAR_INTENTION[intention] ?? []
}

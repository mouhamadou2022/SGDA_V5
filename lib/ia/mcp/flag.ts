// lib/ia/mcp/flag.ts
// Flag runtime de la couche MCP (serveur uniquement).
// Les outils MCP restent désactivés par défaut, même si un outil est coché
// actif dans la table d'administration.

function envVrai(valeur: string | undefined): boolean {
  const v = (valeur ?? '').trim().toLowerCase()
  return v === 'true' || v === '1'
}

export function mcpRuntimeActif(env: Record<string, string | undefined> = process.env): boolean {
  return envVrai(env.IA_MCP_ENABLED)
}

export function agentsRuntimeActives(env: Record<string, string | undefined> = process.env): boolean {
  return envVrai(env.IA_AGENTS_ENABLED)
}

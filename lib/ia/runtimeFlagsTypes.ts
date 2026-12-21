// lib/ia/runtimeFlagsTypes.ts
// Types partagés (client + serveur) des flags runtime IA (Agents & MCP).
// Aucun import serveur ici : ce fichier est sûr côté client.
//
// Les variables d'environnement `IA_AGENTS_ENABLED` et `IA_MCP_ENABLED`
// restent la valeur par défaut (fail-safe : false). L'admin peut définir une
// surcharge persistée dans `app_settings` (clé `ia_runtime_flags`), appliquée
// immédiatement à chaque requête sans redéploiement.

export type SourceFlagRuntimeIA = 'studio' | 'env'

export interface EtatFlagRuntimeIA {
  /** Valeur effective : surcharge Studio si définie, sinon variable d'environnement. */
  actif: boolean
  /** Origine de la valeur effective. */
  source: SourceFlagRuntimeIA
  /** Valeur par défaut lue dans les variables d'environnement. */
  envActif: boolean
}

export interface MetaFlagsRuntimeIA {
  /** Email (ou identifiant) du dernier administrateur ayant modifié les flags. */
  par: string | null
  role: string | null
  le: string
}

export interface EtatFlagsRuntimeIA {
  agents: EtatFlagRuntimeIA
  mcp: EtatFlagRuntimeIA
  misAJour: MetaFlagsRuntimeIA | null
}

/**
 * Patch de mise à jour : `true`/`false` définit une surcharge Studio,
 * `null` supprime la surcharge et revient à la variable d'environnement.
 */
export interface PatchFlagsRuntimeIA {
  agents?: boolean | null
  mcp?: boolean | null
}

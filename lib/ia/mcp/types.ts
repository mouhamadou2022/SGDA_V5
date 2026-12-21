// lib/ia/mcp/types.ts
// Types partagés (client + serveur) de la couche MCP AERORISQ (L2).
// MCP = outils. Aucun import serveur ici : ce fichier est sûr côté client.

/** Rôles pouvant appeler les outils MCP en lecture (jamais élargi au-delà). */
export const ROLES_MCP_AUTORISES = ['admin', 'inspector', 'dg_anacim'] as const
export type RoleMcp = (typeof ROLES_MCP_AUTORISES)[number]

export const ACTIONS_AUDIT_MCP = [
  'activation_outil',
  'desactivation_outil',
  'appel_outil',
] as const
export type ActionAuditMcp = (typeof ACTIONS_AUDIT_MCP)[number]

export interface DefinitionOutilMcp {
  nom: string
  titre: string
  description: string
  schemaEntree: Record<string, unknown>
  /** Toujours `false` en L2 : aucun outil MCP n'écrit dans SGDA. */
  ecriture: false
  /** Rôles maximalistes : un outil ne peut jamais être ouvert au-delà. */
  rolesMax: RoleMcp[]
}

export interface EtatOutilMcpAdmin extends DefinitionOutilMcp {
  actif: boolean
  rolesAutorises: RoleMcp[]
  modifiePar: string | null
  updatedAt: string | null
}

export interface EntreeAuditMcp {
  id: string
  action: ActionAuditMcp
  outil: string
  acteur: string | null
  role: string | null
  statut: 'succes' | 'echec' | 'refuse' | null
  codeErreur: string | null
  dureeMs: number | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

export interface EtatCoucheMcpAdmin {
  outils: EtatOutilMcpAdmin[]
  audit: EntreeAuditMcp[]
  flags: {
    runtimeActives: boolean
    source?: 'studio' | 'env'
    envActif?: boolean
  }
}

export interface EntreeBasculerOutilMcp {
  nom: string
  actif?: boolean
  rolesAutorises?: string[]
}

export interface RequeteJsonRpc {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: unknown
}

export interface ReponseJsonRpc {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: {
    code: number
    message: string
    data?: unknown
  }
}

export interface ResultatOutilMcp {
  outil: string
  ok: boolean
  donnees?: unknown
  code?: string
  erreur?: string
}

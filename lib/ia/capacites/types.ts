// lib/ia/capacites/types.ts
// Types partagés client/serveur des capacités AERORISQ visibles par un rôle :
// agents du registre, agents déclaratifs actifs, skills actifs et outils MCP
// en lecture seule. Aucune instruction interne ni contenu sensible ici.

export interface CapaciteAgent {
  id: string
  nom: string
  description: string
  domaine: string
  source: 'registre' | 'declaratif'
  version?: number
}

export interface CapaciteSkill {
  id: string
  nom: string
  description: string
  domaine: string
  version: number | null
}

export interface CapaciteOutil {
  nom: string
  titre: string
  description: string
  actif: boolean
  ecriture: false
}

export interface CapacitesDisponibles {
  disponible: boolean
  agents: CapaciteAgent[]
  agentsDeclaratifsDisponibles: boolean
  skills: CapaciteSkill[]
  skillsDisponibles: boolean
  skillsRuntimeActives: boolean
  outils: CapaciteOutil[]
  outilsDisponibles: boolean
  flags: {
    agents: boolean
    mcp: boolean
  }
}

/** Métadonnées réelles d'un échange, affichées sous la réponse de l'assistant. */
export interface CapacitesMessageCopilote {
  mode: 'copilote' | 'action'
  plan?: string[]
  methodes?: string[]
  sources?: string[]
  outils?: string[]
  actions?: Array<{ outil: string; statut: string }>
  alertes?: string[]
  dureeMs?: number
  /** Transparence : intention métier, moteur et mode d'exécution réels. */
  intention?: string
  modele?: string
  modeExecution?: 'local' | 'cloud'
  fournisseur?: string
}

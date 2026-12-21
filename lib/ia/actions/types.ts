// lib/ia/actions/types.ts
// Types partagés (client + serveur) de la couche « actions » AERORISQ :
// décision serveur structurée (Phase 2), exécution confirmée côté client.

export type ActionIaNom =
  | 'proposer_surveillance'
  | 'creer_ecart'
  | 'preparer_checklist'
  | 'generer_rapport_pdf'
  | 'generer_rapport_word'
  | 'generer_rapport_ia'

/** `aucune` = pas d'action outil : demande de précision ou refus argumenté. */
export type ActionIaDecisionNom = ActionIaNom | 'aucune'

export interface DecisionActionIA {
  outil: ActionIaDecisionNom
  parametres: Record<string, string>
  message?: string
  justification?: string
}

export interface MetaDecisionActionIA {
  fournisseur?: string
  modele?: string
  local?: boolean
  dureeMs?: number
}

export interface ReponseDecisionActionAPI extends MetaDecisionActionIA {
  ok: boolean
  decision?: DecisionActionIA
  error?: string
  code?: string
}

export type StatutExecutionAction = 'executee' | 'refusee' | 'erreur'

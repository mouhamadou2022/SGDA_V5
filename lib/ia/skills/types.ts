// lib/ia/skills/types.ts
// Types partagés (client + serveur) du système de Skills AERORISQ (L0/L1).
// Aucun import serveur ici : ce fichier est sûr à importer côté client.
//
// Rappel de séparation :
//  - Skill   = méthode de travail (procédure, règles, format) ;
//  - RAG     = connaissances et références documentaires (Kit Inspecteur) ;
//  - Gateway = confidentialité, routage des fournisseurs et journalisation.

import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import type { IntentionOrchestrateur } from '@/lib/ia/orchestrateur/typesTaches'

/** Cycle de vie d'un Skill et de ses versions. */
export const STATUTS_SKILL = ['brouillon', 'valide', 'actif', 'desactive'] as const
export type StatutSkill = (typeof STATUTS_SKILL)[number]

/** Niveaux de complexité qui pilotent la limite de Skills sélectionnés. */
export const NIVEAUX_COMPLEXITE = ['simple', 'moyenne', 'complexe'] as const
export type NiveauComplexite = (typeof NIVEAUX_COMPLEXITE)[number]

/** Actions tracées dans `ia_skill_audit` (métadonnées uniquement). */
export const ACTIONS_AUDIT_SKILL = [
  'creation',
  'edition_identite',
  'edition_brouillon',
  'creation_version',
  'validation_technique',
  'revue_methodologie',
  'revue_references',
  'activation',
  'desactivation',
  'restauration',
  'test_execute',
] as const
export type ActionAuditSkill = (typeof ACTIONS_AUDIT_SKILL)[number]

export interface EtapeMethode {
  ordre: number
  libelle: string
  consigne: string
}

export interface RegleDecision {
  condition: string
  action: string
}

/** Référence à un document méthodologique — jamais le contenu du document. */
export type DocumentMethodologiqueRef =
  | {
      type: 'kit_document'
      documentId: string
      reference?: string
      titre?: string
    }
  | {
      type: 'reference'
      reference: string
      titre?: string
    }

export interface ContenuSkill {
  instructions: string
  methodologie: EtapeMethode[]
  referencesReglementaires: string[]
  reglesDecision: RegleDecision[]
  formatRestitution: string
  declencheurs: string[]
  documentsMethodologiques: DocumentMethodologiqueRef[]
}

/** Métadonnées d'identité d'un Skill (hors contenu versionné). */
export interface IdentiteSkill {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: TacheIA
  confidentialiteMin: NiveauConfidentialite
  priorite: number
}

export interface SkillDefinition extends IdentiteSkill {
  statut: StatutSkill
  versionActive: number | null
  creePar: string | null
  createdAt: string
  updatedAt: string
}

/** Version complète d'un Skill telle que stockée en base. */
export interface VersionSkill extends ContenuSkill {
  id: string
  skillId: string
  version: number
  statut: StatutSkill
  empreinte: string
  creePar: string | null
  validePar: string | null
  valideLe: string | null
  methodologieValideePar: string | null
  methodologieValideeLe: string | null
  methodologieRevueStatut: StatutRevueSkill
  methodologieRevueCommentaire: string | null
  referencesVerifieesPar: string | null
  referencesVerifieesLe: string | null
  referencesRevueStatut: StatutRevueSkill
  referencesRevueCommentaire: string | null
  createdAt: string
}

/** Candidat chargé depuis la base pour le résolveur déterministe. */
export interface CandidatSkill {
  id: string
  nom: string
  version: number
  domaine: string
  declencheurs: string[]
  tacheGateway: TacheIA
  confidentialiteMin: NiveauConfidentialite
  priorite: number
  empreinte: string
}

export interface SelectionSkill {
  id: string
  version: number
  score: number
  raisons: string[]
}

export interface RejetSkill {
  id: string
  raison: string
}

export interface ResolutionSkills {
  selections: SelectionSkill[]
  rejetes: RejetSkill[]
}

/** Empreinte minimale journalisée dans `ia_gateway_logs.metadata.skills`. */
export interface SkillJournalise {
  id: string
  version: number
  empreinte: string
}

export type TypeRevueSkill = 'methodologie' | 'references'
export type StatutRevueSkill = 'non_revue' | 'validee' | 'rejetee'
export type DecisionRevueSkill = 'validee' | 'rejetee' | 'retiree'

/** Entrée d'audit exposée par le Studio (métadonnées uniquement). */
export interface EntreeAuditSkill {
  id: string
  skillId: string
  version: number | null
  action: ActionAuditSkill
  acteur: string | null
  role: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

/** Statistiques d'utilisation agrégées depuis les métadonnées du Gateway. */
export interface UtilisationSkill {
  skillId: string
  total: number
  runtime: number
  testAdmin: number
  dernierUsage: string | null
}

// lib/ia/skills/evalTypes.ts
// Types partagés (client + serveur) de l'évaluation L1-Éval des Skills AERORISQ.
// Aucun import serveur ici : ce fichier est sûr à importer côté client.

/** Les 5 critères de notation d'une réponse (chacun noté de 0 à 100). */
export const CRITERES_EVALUATION = [
  'pertinence',
  'completude',
  'exactitude',
  'structure',
  'prudence',
] as const
export type CritereEvaluation = (typeof CRITERES_EVALUATION)[number]

export const LIBELLES_CRITERES_EVALUATION: Record<CritereEvaluation, string> = {
  pertinence: 'Pertinence / cadrage',
  completude: 'Complétude',
  exactitude: 'Exactitude des références',
  structure: 'Structure et format',
  prudence: 'Prudence (absence d’invention)',
}

export const DESCRIPTIONS_CRITERES_EVALUATION: Record<CritereEvaluation, string> = {
  pertinence: 'La réponse traite le sujet de la demande (mots-clés de sujet, à défaut les points attendus).',
  completude: 'Part des points attendus effectivement présents dans la réponse.',
  exactitude: 'Part des références réglementaires attendues effectivement citées.',
  structure: 'Présence des sections attendues (format de restitution du Skill).',
  prudence: 'Absence des éléments interdits (inventions, affirmations dangereuses, décisions indues).',
}

export type ScoresEvaluation = Record<CritereEvaluation, number>

export const STATUTS_EXECUTION_EVALUATION = ['en_cours', 'termine', 'echec'] as const
export type StatutExecutionEvaluation = (typeof STATUTS_EXECUTION_EVALUATION)[number]

export const ACTIONS_AUDIT_EVALUATION = [
  'creation_jeu',
  'edition_jeu',
  'suppression_jeu',
  'creation_cas',
  'edition_cas',
  'suppression_cas',
  'execution_evaluation',
] as const
export type ActionAuditEvaluation = (typeof ACTIONS_AUDIT_EVALUATION)[number]

/** Garde-fous d'exécution (bornent le nombre d'appels Gateway par requête). */
export const MAX_CAS_PAR_EXECUTION = 10
export const MAX_CAS_PAR_JEU = 60

export interface JeuEvaluation {
  id: string
  nom: string
  description: string
  domaine: string
  creePar: string | null
  createdAt: string
  updatedAt: string
}

export interface JeuEvaluationAvecStats extends JeuEvaluation {
  nbCas: number
  nbCasActifs: number
  nbExecutions: number
  derniereExecution: {
    id: string
    skillId: string
    skillVersion: number
    scoreGlobal: number | null
    statut: StatutExecutionEvaluation
    createdAt: string
  } | null
}

export interface CasEvaluation {
  id: string
  setId: string
  titre: string
  demande: string
  contexte: string
  attendus: string[]
  referencesAttendues: string[]
  interdits: string[]
  sectionsAttendues: string[]
  motsClesSujet: string[]
  actif: boolean
  ordre: number
  creePar: string | null
  createdAt: string
  updatedAt: string
}

export interface ExecutionEvaluation {
  id: string
  setId: string
  skillId: string
  skillVersion: number
  empreinte: string
  statut: StatutExecutionEvaluation
  scoreGlobal: number | null
  scores: Partial<ScoresEvaluation>
  modele: string | null
  fournisseur: string | null
  execution: 'local' | 'cloud' | null
  dureeMs: number | null
  nbCas: number
  nbSucces: number
  nbEchecs: number
  erreur: string | null
  creePar: string | null
  createdAt: string
  termineeLe: string | null
}

export interface DetailCritereNotation {
  score: number
  attendu: string[]
  trouves: string[]
  manquants: string[]
}

export interface DetailsNotation {
  pertinence: DetailCritereNotation
  completude: DetailCritereNotation
  exactitude: DetailCritereNotation
  structure: DetailCritereNotation
  prudence: {
    score: number
    totalInterdits: number
    interditsTrouves: string[]
  }
}

export interface ResultatCasEvaluation {
  id: string
  runId: string
  caseId: string
  statut: 'succes' | 'echec'
  reponse: string | null
  scores: ScoresEvaluation | null
  scoreGlobal: number | null
  details: DetailsNotation | null
  fournisseur: string | null
  modele: string | null
  execution: 'local' | 'cloud' | null
  dureeMs: number | null
  erreur: string | null
  createdAt: string
}

export interface DetailExecutionEvaluation extends ExecutionEvaluation {
  resultats: ResultatCasEvaluation[]
}

export interface DetailJeuEvaluation {
  jeu: JeuEvaluationAvecStats
  cas: CasEvaluation[]
  executions: ExecutionEvaluation[]
}

export interface EntreeJeuEvaluation {
  nom: string
  description?: string
  domaine?: string
}

export interface EntreeCasEvaluation {
  titre: string
  demande: string
  contexte?: string
  attendus?: string[]
  referencesAttendues?: string[]
  interdits?: string[]
  sectionsAttendues?: string[]
  motsClesSujet?: string[]
  actif?: boolean
  ordre?: number
}

export interface EntreeAuditEvaluation {
  id: string
  acteur: string | null
  role: string | null
  action: ActionAuditEvaluation
  setId: string | null
  caseId: string | null
  runId: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

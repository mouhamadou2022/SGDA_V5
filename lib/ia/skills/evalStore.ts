// lib/ia/skills/evalStore.ts
// Opérations serveur d'administration L1-Éval (jeux de tests inspecteurs,
// cas, exécutions et résultats). Toujours appelé via une route admin protégée
// avec le client service_role.
//
// - Les exécutions passent exclusivement par l'AI Gateway (aucun appel LLM
//   direct) et uniquement si `IA_SKILLS_ENABLED=true`.
// - Les métadonnées Gateway restent limitées à `skills` + `skills_mode`.
// - Les journaux d'audit ne contiennent jamais la demande, la réponse ni les
//   instructions du Skill.

import type { SupabaseClient } from '@supabase/supabase-js'
import { executerTacheIA, GatewayIABloqueeError } from '@/lib/ia/gateway'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { chargerConfidentialiteDocuments } from './storeServeur'
import { filtrerDocumentsMethodologiques } from './confidentialite'
import { confidentialiteCompatible } from './constantes'
import { construireBlocSkills } from './formatage'
import { skillsRuntimeActives } from './flag'
import {
  detailSkillAdmin,
  ErreurSkillsAdmin,
  estErreurTableAbsente,
  extraireContenuVersion,
} from './adminStore'
import {
  validerCasEvaluation,
  validerJeuEvaluation,
} from './evalValidation'
import {
  agregerScoresEvaluation,
  noterReponseCas,
} from './evalScoring'
import {
  CRITERES_EVALUATION,
  MAX_CAS_PAR_EXECUTION,
  MAX_CAS_PAR_JEU,
} from './evalTypes'
import type {
  ActionAuditEvaluation,
  CasEvaluation,
  DetailExecutionEvaluation,
  DetailJeuEvaluation,
  DetailsNotation,
  EntreeCasEvaluation,
  EntreeJeuEvaluation,
  ExecutionEvaluation,
  JeuEvaluationAvecStats,
  ResultatCasEvaluation,
  ScoresEvaluation,
  StatutExecutionEvaluation,
} from './evalTypes'

function verifierErreurEvalDb(error: unknown, contexte: string): never {
  if (estErreurTableAbsente(error)) {
    throw new ErreurSkillsAdmin(
      'EVALUATION_DB_ABSENTE',
      503,
      'Tables d’évaluation absentes : appliquez supabase/sql/20_aerorisq_skills_evaluation.sql.',
    )
  }
  console.error(`[skills-eval] ${contexte}`, error)
  throw new ErreurSkillsAdmin('ERREUR_EVALUATION', 500, 'Opération d’évaluation impossible pour le moment.')
}

interface SetRow {
  id: string
  nom: string
  description: string | null
  domaine: string | null
  cree_par: string | null
  created_at: string
  updated_at: string
}

interface CaseRow {
  id: string
  set_id: string
  titre: string
  demande: string
  contexte: string | null
  attendus: unknown
  references_attendues: unknown
  interdits: unknown
  sections_attendues: unknown
  mots_cles_sujet: unknown
  actif: boolean | null
  ordre: number | null
  cree_par: string | null
  created_at: string
  updated_at: string
}

interface RunRow {
  id: string
  set_id: string
  skill_id: string
  skill_version: number
  empreinte: string | null
  statut: string
  score_global: number | null
  scores: unknown
  modele: string | null
  fournisseur: string | null
  execution: string | null
  duree_ms: number | null
  nb_cas: number | null
  nb_succes: number | null
  nb_echecs: number | null
  erreur: string | null
  cree_par: string | null
  created_at: string
  terminee_le: string | null
}

interface ResultRow {
  id: string
  run_id: string
  case_id: string
  statut: string
  reponse: string | null
  scores: unknown
  score_global: number | null
  details: unknown
  fournisseur: string | null
  modele: string | null
  execution: string | null
  duree_ms: number | null
  erreur: string | null
  created_at: string
}

function listeTextes(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.filter((v): v is string => typeof v === 'string') : []
}

function mapperCas(row: CaseRow): CasEvaluation {
  return {
    id: row.id,
    setId: row.set_id,
    titre: row.titre,
    demande: row.demande,
    contexte: row.contexte ?? '',
    attendus: listeTextes(row.attendus),
    referencesAttendues: listeTextes(row.references_attendues),
    interdits: listeTextes(row.interdits),
    sectionsAttendues: listeTextes(row.sections_attendues),
    motsClesSujet: listeTextes(row.mots_cles_sujet),
    actif: row.actif !== false,
    ordre: typeof row.ordre === 'number' ? row.ordre : 0,
    creePar: row.cree_par,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function scoresDepuisJson(valeur: unknown): Partial<ScoresEvaluation> {
  if (!valeur || typeof valeur !== 'object') return {}
  const source = valeur as Record<string, unknown>
  const scores: Partial<ScoresEvaluation> = {}
  for (const critere of CRITERES_EVALUATION) {
    const brut = source[critere]
    if (typeof brut === 'number' && Number.isFinite(brut)) {
      scores[critere] = Math.max(0, Math.min(100, Math.round(brut)))
    }
  }
  return scores
}

function mapperRun(row: RunRow): ExecutionEvaluation {
  const statut: StatutExecutionEvaluation = row.statut === 'en_cours' || row.statut === 'echec'
    ? row.statut
    : 'termine'
  return {
    id: row.id,
    setId: row.set_id,
    skillId: row.skill_id,
    skillVersion: row.skill_version,
    empreinte: row.empreinte ?? '',
    statut,
    scoreGlobal: typeof row.score_global === 'number' ? row.score_global : null,
    scores: scoresDepuisJson(row.scores),
    modele: row.modele,
    fournisseur: row.fournisseur,
    execution: row.execution === 'local' || row.execution === 'cloud' ? row.execution : null,
    dureeMs: typeof row.duree_ms === 'number' ? row.duree_ms : null,
    nbCas: typeof row.nb_cas === 'number' ? row.nb_cas : 0,
    nbSucces: typeof row.nb_succes === 'number' ? row.nb_succes : 0,
    nbEchecs: typeof row.nb_echecs === 'number' ? row.nb_echecs : 0,
    erreur: row.erreur,
    creePar: row.cree_par,
    createdAt: row.created_at,
    termineeLe: row.terminee_le,
  }
}

function mapperResultat(row: ResultRow): ResultatCasEvaluation {
  const details = row.details && typeof row.details === 'object'
    ? row.details as DetailsNotation
    : null
  const scores = row.scores && typeof row.scores === 'object'
    ? scoresDepuisJson(row.scores) as ScoresEvaluation
    : null
  return {
    id: row.id,
    runId: row.run_id,
    caseId: row.case_id,
    statut: row.statut === 'succes' ? 'succes' : 'echec',
    reponse: row.reponse,
    scores,
    scoreGlobal: typeof row.score_global === 'number' ? row.score_global : null,
    details,
    fournisseur: row.fournisseur,
    modele: row.modele,
    execution: row.execution === 'local' || row.execution === 'cloud' ? row.execution : null,
    dureeMs: typeof row.duree_ms === 'number' ? row.duree_ms : null,
    erreur: row.erreur,
    createdAt: row.created_at,
  }
}

async function journaliserAuditEval(
  admin: SupabaseClient,
  entree: {
    acteur: { userId: string | null; role: string | null }
    action: ActionAuditEvaluation
    setId?: string | null
    caseId?: string | null
    runId?: string | null
    metadata?: Record<string, unknown>
  },
): Promise<void> {
  try {
    const { error } = await admin.from('ia_eval_audit').insert({
      acteur: entree.acteur.userId,
      role: entree.acteur.role,
      action: entree.action,
      set_id: entree.setId ?? null,
      case_id: entree.caseId ?? null,
      run_id: entree.runId ?? null,
      metadata: entree.metadata ?? null,
    })
    if (error) console.error('[skills-eval] audit non enregistré:', error.message?.slice(0, 120))
  } catch (err) {
    console.error('[skills-eval] audit non enregistré:', err instanceof Error ? err.message.slice(0, 120) : 'erreur')
  }
}

async function chargerSetRow(admin: SupabaseClient, id: string): Promise<SetRow> {
  const { data, error } = await admin.from('ia_eval_sets').select('*').eq('id', id).maybeSingle()
  if (error) verifierErreurEvalDb(error, 'lecture jeu d’évaluation')
  if (!data) throw new ErreurSkillsAdmin('JEU_INCONNU', 404, 'Jeu de tests introuvable.')
  return data as unknown as SetRow
}

async function chargerCasRows(admin: SupabaseClient, setId: string): Promise<CaseRow[]> {
  const { data, error } = await admin
    .from('ia_eval_cases')
    .select('*')
    .eq('set_id', setId)
    .order('ordre', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) verifierErreurEvalDb(error, 'lecture cas d’évaluation')
  return (Array.isArray(data) ? data : []) as unknown as CaseRow[]
}

async function chargerCasRow(admin: SupabaseClient, setId: string, caseId: string): Promise<CaseRow> {
  const { data, error } = await admin
    .from('ia_eval_cases')
    .select('*')
    .eq('set_id', setId)
    .eq('id', caseId)
    .maybeSingle()
  if (error) verifierErreurEvalDb(error, 'lecture cas d’évaluation')
  if (!data) throw new ErreurSkillsAdmin('CAS_INCONNU', 404, 'Cas de test introuvable.')
  return data as unknown as CaseRow
}

async function chargerRunRows(
  admin: SupabaseClient,
  setId: string,
  limite = 30,
): Promise<RunRow[]> {
  const { data, error } = await admin
    .from('ia_eval_runs')
    .select('*')
    .eq('set_id', setId)
    .order('created_at', { ascending: false })
    .limit(limite)
  if (error) verifierErreurEvalDb(error, 'lecture exécutions d’évaluation')
  return (Array.isArray(data) ? data : []) as unknown as RunRow[]
}

function construireJeuAvecStats(
  row: SetRow,
  casRows: Pick<CaseRow, 'actif'>[],
  runsRows: RunRow[],
): JeuEvaluationAvecStats {
  const derniere = runsRows[0]
  return {
    id: row.id,
    nom: row.nom,
    description: row.description ?? '',
    domaine: row.domaine ?? '',
    creePar: row.cree_par,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    nbCas: casRows.length,
    nbCasActifs: casRows.filter(c => c.actif !== false).length,
    nbExecutions: runsRows.length,
    derniereExecution: derniere
      ? {
          id: derniere.id,
          skillId: derniere.skill_id,
          skillVersion: derniere.skill_version,
          scoreGlobal: typeof derniere.score_global === 'number' ? derniere.score_global : null,
          statut: mapperRun(derniere).statut,
          createdAt: derniere.created_at,
        }
      : null,
  }
}

/** Liste les jeux de tests avec leurs compteurs (sans le contenu des cas). */
export async function listerJeuxEvaluationAdmin(
  admin: SupabaseClient,
): Promise<JeuEvaluationAvecStats[]> {
  const { data: setsData, error: setsError } = await admin
    .from('ia_eval_sets')
    .select('*')
    .order('updated_at', { ascending: false })
  if (setsError) verifierErreurEvalDb(setsError, 'liste jeux d’évaluation')
  const sets = (Array.isArray(setsData) ? setsData : []) as unknown as SetRow[]
  if (sets.length === 0) return []

  const { data: casesData, error: casesError } = await admin
    .from('ia_eval_cases')
    .select('set_id, actif')
    .in('set_id', sets.map(s => s.id))
  if (casesError) verifierErreurEvalDb(casesError, 'comptage cas d’évaluation')
  const { data: runsData, error: runsError } = await admin
    .from('ia_eval_runs')
    .select('id, set_id, skill_id, skill_version, score_global, statut, created_at')
    .in('set_id', sets.map(s => s.id))
    .order('created_at', { ascending: false })
  if (runsError) verifierErreurEvalDb(runsError, 'comptage exécutions d’évaluation')

  const casesParSet = new Map<string, Pick<CaseRow, 'actif'>[]>()
  for (const row of (Array.isArray(casesData) ? casesData : []) as Array<{ set_id: string; actif: boolean | null }>) {
    const liste = casesParSet.get(row.set_id) ?? []
    liste.push({ actif: row.actif })
    casesParSet.set(row.set_id, liste)
  }
  const runsParSet = new Map<string, RunRow[]>()
  for (const row of (Array.isArray(runsData) ? runsData : []) as unknown as RunRow[]) {
    const liste = runsParSet.get(row.set_id) ?? []
    liste.push(row)
    runsParSet.set(row.set_id, liste)
  }

  return sets.map(set => construireJeuAvecStats(
    set,
    casesParSet.get(set.id) ?? [],
    runsParSet.get(set.id) ?? [],
  ))
}

export async function detailJeuEvaluationAdmin(
  admin: SupabaseClient,
  id: string,
): Promise<DetailJeuEvaluation> {
  const setRow = await chargerSetRow(admin, id)
  const casRows = await chargerCasRows(admin, id)
  const runRows = await chargerRunRows(admin, id, 30)
  return {
    jeu: construireJeuAvecStats(setRow, casRows, runRows),
    cas: casRows.map(mapperCas),
    executions: runRows.map(mapperRun),
  }
}

export async function creerJeuEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  input: unknown,
): Promise<DetailJeuEvaluation> {
  const valid = validerJeuEvaluation(input)
  if (!valid.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Jeu de tests invalide.', valid.erreurs)
  }
  const { data, error } = await admin
    .from('ia_eval_sets')
    .insert({
      nom: valid.data.nom,
      description: valid.data.description ?? '',
      domaine: valid.data.domaine ?? '',
      cree_par: acteur.userId,
    })
    .select('id')
    .single()
  if (error) verifierErreurEvalDb(error, 'création jeu d’évaluation')
  const id = (data as unknown as { id: string }).id
  await journaliserAuditEval(admin, {
    acteur,
    action: 'creation_jeu',
    setId: id,
    metadata: { domaine: valid.data.domaine ?? '' },
  })
  return detailJeuEvaluationAdmin(admin, id)
}

export async function modifierJeuEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  patch: unknown,
): Promise<DetailJeuEvaluation> {
  const existant = await chargerSetRow(admin, id)
  const fusion = {
    nom: existant.nom,
    description: existant.description ?? '',
    domaine: existant.domaine ?? '',
    ...(patch && typeof patch === 'object' ? patch as Record<string, unknown> : {}),
  }
  const valid = validerJeuEvaluation(fusion)
  if (!valid.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Jeu de tests invalide.', valid.erreurs)
  }
  const { error } = await admin
    .from('ia_eval_sets')
    .update({
      nom: valid.data.nom,
      description: valid.data.description ?? '',
      domaine: valid.data.domaine ?? '',
    })
    .eq('id', id)
  if (error) verifierErreurEvalDb(error, 'modification jeu d’évaluation')
  await journaliserAuditEval(admin, {
    acteur,
    action: 'edition_jeu',
    setId: id,
    metadata: { champs: Object.keys(patch && typeof patch === 'object' ? patch as object : {}) },
  })
  return detailJeuEvaluationAdmin(admin, id)
}

export async function supprimerJeuEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
): Promise<{ ok: true }> {
  await chargerSetRow(admin, id)
  const { data: runs, error: runsError } = await admin
    .from('ia_eval_runs')
    .select('id')
    .eq('set_id', id)
    .limit(1)
  if (runsError) verifierErreurEvalDb(runsError, 'vérification exécutions avant suppression')
  if (Array.isArray(runs) && runs.length > 0) {
    throw new ErreurSkillsAdmin(
      'JEU_UTILISE',
      409,
      'Ce jeu possède un historique d’exécution : il ne peut pas être supprimé.',
    )
  }
  const { error } = await admin.from('ia_eval_sets').delete().eq('id', id)
  if (error) verifierErreurEvalDb(error, 'suppression jeu d’évaluation')
  await journaliserAuditEval(admin, { acteur, action: 'suppression_jeu', setId: id, metadata: {} })
  return { ok: true }
}

export async function creerCasEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  setId: string,
  input: unknown,
): Promise<DetailJeuEvaluation> {
  await chargerSetRow(admin, setId)
  const valid = validerCasEvaluation(input)
  if (!valid.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Cas de test invalide.', valid.erreurs)
  }
  const { data: existants, error: countError } = await admin
    .from('ia_eval_cases')
    .select('id')
    .eq('set_id', setId)
  if (countError) verifierErreurEvalDb(countError, 'comptage cas avant création')
  if (Array.isArray(existants) && existants.length >= MAX_CAS_PAR_JEU) {
    throw new ErreurSkillsAdmin('LIMITE_CAS', 409, `Un jeu est limité à ${MAX_CAS_PAR_JEU} cas.`)
  }
  const cas = valid.data
  const { data, error } = await admin
    .from('ia_eval_cases')
    .insert({
      set_id: setId,
      titre: cas.titre,
      demande: cas.demande,
      contexte: cas.contexte ?? '',
      attendus: cas.attendus ?? [],
      references_attendues: cas.referencesAttendues ?? [],
      interdits: cas.interdits ?? [],
      sections_attendues: cas.sectionsAttendues ?? [],
      mots_cles_sujet: cas.motsClesSujet ?? [],
      actif: cas.actif !== false,
      ordre: cas.ordre ?? 0,
      cree_par: acteur.userId,
    })
    .select('id')
    .single()
  if (error) verifierErreurEvalDb(error, 'création cas d’évaluation')
  const caseId = (data as unknown as { id: string }).id
  await journaliserAuditEval(admin, {
    acteur,
    action: 'creation_cas',
    setId,
    caseId,
    metadata: { ordre: cas.ordre ?? 0 },
  })
  return detailJeuEvaluationAdmin(admin, setId)
}

export async function modifierCasEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  setId: string,
  caseId: string,
  patch: unknown,
): Promise<DetailJeuEvaluation> {
  await chargerSetRow(admin, setId)
  const existant = mapperCas(await chargerCasRow(admin, setId, caseId))
  const fusion: EntreeCasEvaluation = {
    titre: existant.titre,
    demande: existant.demande,
    contexte: existant.contexte,
    attendus: existant.attendus,
    referencesAttendues: existant.referencesAttendues,
    interdits: existant.interdits,
    sectionsAttendues: existant.sectionsAttendues,
    motsClesSujet: existant.motsClesSujet,
    actif: existant.actif,
    ordre: existant.ordre,
    ...(patch && typeof patch === 'object' ? patch as Partial<EntreeCasEvaluation> : {}),
  }
  const valid = validerCasEvaluation(fusion)
  if (!valid.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Cas de test invalide.', valid.erreurs)
  }
  const cas = valid.data
  const { error } = await admin
    .from('ia_eval_cases')
    .update({
      titre: cas.titre,
      demande: cas.demande,
      contexte: cas.contexte ?? '',
      attendus: cas.attendus ?? [],
      references_attendues: cas.referencesAttendues ?? [],
      interdits: cas.interdits ?? [],
      sections_attendues: cas.sectionsAttendues ?? [],
      mots_cles_sujet: cas.motsClesSujet ?? [],
      actif: cas.actif !== false,
      ordre: cas.ordre ?? 0,
    })
    .eq('set_id', setId)
    .eq('id', caseId)
  if (error) verifierErreurEvalDb(error, 'modification cas d’évaluation')
  await journaliserAuditEval(admin, {
    acteur,
    action: 'edition_cas',
    setId,
    caseId,
    metadata: { champs: Object.keys(patch && typeof patch === 'object' ? patch as object : {}) },
  })
  return detailJeuEvaluationAdmin(admin, setId)
}

export async function supprimerCasEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  setId: string,
  caseId: string,
): Promise<DetailJeuEvaluation> {
  await chargerSetRow(admin, setId)
  await chargerCasRow(admin, setId, caseId)
  const { data: resultats, error: resultatsError } = await admin
    .from('ia_eval_results')
    .select('id')
    .eq('case_id', caseId)
    .limit(1)
  if (resultatsError) verifierErreurEvalDb(resultatsError, 'vérification résultats avant suppression cas')
  if (Array.isArray(resultats) && resultats.length > 0) {
    throw new ErreurSkillsAdmin(
      'CAS_UTILISE',
      409,
      'Ce cas a déjà été évalué : il ne peut pas être supprimé (intégrité de l’historique).',
    )
  }
  const { error } = await admin
    .from('ia_eval_cases')
    .delete()
    .eq('set_id', setId)
    .eq('id', caseId)
  if (error) verifierErreurEvalDb(error, 'suppression cas d’évaluation')
  await journaliserAuditEval(admin, {
    acteur,
    action: 'suppression_cas',
    setId,
    caseId,
    metadata: {},
  })
  return detailJeuEvaluationAdmin(admin, setId)
}

export interface EntreeExecutionEvaluationAdmin {
  setId: string
  skillId: string
  version?: number
}

export async function detailExecutionEvaluationAdmin(
  admin: SupabaseClient,
  runId: string,
): Promise<DetailExecutionEvaluation> {
  const { data, error } = await admin
    .from('ia_eval_runs')
    .select('*')
    .eq('id', runId)
    .maybeSingle()
  if (error) verifierErreurEvalDb(error, 'lecture exécution d’évaluation')
  if (!data) throw new ErreurSkillsAdmin('EXECUTION_INCONNUE', 404, 'Exécution d’évaluation introuvable.')
  const runRow = data as unknown as RunRow
  const { data: resultatsData, error: resultatsError } = await admin
    .from('ia_eval_results')
    .select('*')
    .eq('run_id', runId)
    .order('created_at', { ascending: true })
  if (resultatsError) verifierErreurEvalDb(resultatsError, 'lecture résultats d’évaluation')
  return {
    ...mapperRun(runRow),
    resultats: ((Array.isArray(resultatsData) ? resultatsData : []) as unknown as ResultRow[]).map(mapperResultat),
  }
}

/**
 * Exécute une évaluation d'une version de Skill sur les cas actifs d'un jeu.
 * Chaque appel LLM passe par l'AI Gateway ; seuls les métadonnées Skills sont
 * journalisées côté Gateway. Les réponses sont stockées dans `ia_eval_results`
 * (accès admin uniquement), jamais dans les journaux techniques.
 */
export async function executerEvaluationAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  entree: EntreeExecutionEvaluationAdmin,
): Promise<DetailExecutionEvaluation> {
  const debut = Date.now()
  const setId = typeof entree.setId === 'string' ? entree.setId.trim() : ''
  const skillId = typeof entree.skillId === 'string' ? entree.skillId.trim() : ''
  if (!setId || !skillId) {
    throw new ErreurSkillsAdmin('PARAMETRES_INVALIDS', 400, 'Jeu de tests et Skill requis.')
  }
  if (!skillsRuntimeActives()) {
    throw new ErreurSkillsAdmin(
      'SKILLS_FLAG_OFF',
      409,
      'Exécution d’évaluation désactivée (IA_SKILLS_ENABLED=false).',
    )
  }

  await chargerSetRow(admin, setId)
  const tousCas = await chargerCasRows(admin, setId)
  const casActifs = tousCas.filter(c => c.actif !== false)
  if (casActifs.length === 0) {
    throw new ErreurSkillsAdmin(
      'AUCUN_CAS_ACTIF',
      422,
      'Aucun cas actif dans ce jeu : ajoutez au moins un cas avant d’exécuter l’évaluation.',
    )
  }
  if (casActifs.length > MAX_CAS_PAR_EXECUTION) {
    throw new ErreurSkillsAdmin(
      'TROP_DE_CAS',
      422,
      `Une exécution est limitée à ${MAX_CAS_PAR_EXECUTION} cas actifs. Désactivez ou répartissez les cas.`,
    )
  }

  const detailSkill = await detailSkillAdmin(admin, skillId)
  const identite = detailSkill.skill
  const versionDemandee = typeof entree.version === 'number' && Number.isFinite(entree.version)
    ? Math.floor(entree.version)
    : null
  const versionSkill = versionDemandee !== null
    ? detailSkill.versions.find(v => v.version === versionDemandee)
    : (detailSkill.versions.find(v => v.version === identite.versionActive) ?? detailSkill.versions[0])
  if (!versionSkill) {
    throw new ErreurSkillsAdmin('VERSION_INCONNUE', 404, 'Version du Skill introuvable.')
  }

  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    throw new ErreurSkillsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue pour ce Skill.')
  }
  const confidentialiteTache = tache.confidentialite
  if (!confidentialiteCompatible(confidentialiteTache, identite.confidentialiteMin)) {
    throw new ErreurSkillsAdmin(
      'CONFIDENTIALITE_INCOMPATIBLE',
      422,
      'Plancher de confidentialité du Skill incompatible avec sa tâche AI Gateway.',
    )
  }

  const contenu = extraireContenuVersion(versionSkill)
  const idsDocuments = contenu.documentsMethodologiques
    .filter((d): d is Extract<typeof d, { type: 'kit_document' }> => d.type === 'kit_document')
    .map(d => d.documentId)
  const niveaux = await chargerConfidentialiteDocuments(admin, idsDocuments)
  const filtre = filtrerDocumentsMethodologiques(
    contenu.documentsMethodologiques,
    confidentialiteTache,
    niveaux,
  )
  const blocSkill = construireBlocSkills([{
    id: identite.id,
    nom: identite.nom,
    version: versionSkill.version,
    contenu: { ...contenu, documentsMethodologiques: filtre.documents },
  }])
  if (!blocSkill) {
    throw new ErreurSkillsAdmin('CONTENU_VIDE', 422, 'Aucun contenu de méthode exploitable pour l’évaluation.')
  }

  const resultats: Omit<ResultatCasEvaluation, 'id' | 'runId' | 'createdAt'>[] = []
  for (const casBrut of casActifs) {
    const cas = mapperCas(casBrut)
    const contenuUtilisateur = cas.contexte
      ? `Contexte du cas de test :\n${cas.contexte}\n\nDemande :\n${cas.demande}`
      : cas.demande
    const promptSysteme = [
      `Évaluation L1-Éval du Skill « ${identite.nom} » (${identite.id}, version ${versionSkill.version}).`,
      `Cas de test inspecteur : « ${cas.titre} ».`,
      'Applique strictement la méthode fournie ci-dessous. Ce test produit une évaluation interne non certifiante ; il ne remplace pas une décision réglementaire ni la validation humaine.',
      blocSkill,
    ].join('\n\n')

    const debutCas = Date.now()
    try {
      const reponse = await executerTacheIA(
        identite.tacheGateway,
        {
          messages: [
            { role: 'system', content: promptSysteme },
            { role: 'user', content: contenuUtilisateur },
          ],
          temperature: 0.2,
          max_tokens: 1200,
        },
        {
          userId: acteur.userId,
          userRole: acteur.role,
          agentId: 'studio_skills_eval',
          metadata: {
            skills: [{
              id: identite.id,
              version: versionSkill.version,
              empreinte: versionSkill.empreinte,
            }],
            skills_mode: 'test_admin' as const,
          },
        },
      )
      const texte = reponse.content ?? ''
      const notation = noterReponseCas(cas, texte)
      resultats.push({
        caseId: cas.id,
        statut: 'succes',
        reponse: texte,
        scores: notation.scores,
        scoreGlobal: notation.global,
        details: notation.details,
        fournisseur: reponse.provider,
        modele: reponse.model,
        execution: reponse.local ? 'local' : 'cloud',
        dureeMs: Date.now() - debutCas,
        erreur: null,
      })
    } catch (err) {
      const code = err instanceof GatewayIABloqueeError ? err.code : 'ERREUR_GATEWAY'
      await journaliserAuditEval(admin, {
        acteur,
        action: 'execution_evaluation',
        setId,
        runId: null,
        metadata: {
          skillId: identite.id,
          version: versionSkill.version,
          statut: 'echec',
          code,
        },
      })
      if (err instanceof GatewayIABloqueeError) {
        throw new ErreurSkillsAdmin(err.code, 503, err.message)
      }
      console.error('[skills-eval] exécution en échec:', err instanceof Error ? err.message.slice(0, 160) : 'erreur')
      throw new ErreurSkillsAdmin('EXECUTION_ECHOUEE', 502, 'Exécution de l’évaluation impossible via l’AI Gateway.')
    }
  }

  const agregat = agregerScoresEvaluation(resultats.map(r => ({ statut: r.statut, scores: r.scores })))
  const executions = new Set(resultats.map(r => r.execution))
  const executionGlobale = executions.size === 1 ? [...executions][0] : null
  const maintenant = new Date().toISOString()
  const dureeTotale = Date.now() - debut

  const { data: runData, error: runError } = await admin
    .from('ia_eval_runs')
    .insert({
      set_id: setId,
      skill_id: identite.id,
      skill_version: versionSkill.version,
      empreinte: versionSkill.empreinte,
      statut: 'termine',
      score_global: agregat.global,
      scores: agregat.scores,
      modele: resultats[0]?.modele ?? null,
      fournisseur: resultats[0]?.fournisseur ?? null,
      execution: executionGlobale,
      duree_ms: dureeTotale,
      nb_cas: casActifs.length,
      nb_succes: resultats.filter(r => r.statut === 'succes').length,
      nb_echecs: resultats.filter(r => r.statut === 'echec').length,
      erreur: null,
      cree_par: acteur.userId,
      terminee_le: maintenant,
    })
    .select('id')
    .single()
  if (runError) verifierErreurEvalDb(runError, 'enregistrement exécution d’évaluation')
  const runId = (runData as unknown as { id: string }).id

  const lignesResultats = resultats.map(r => ({
    run_id: runId,
    case_id: r.caseId,
    statut: r.statut,
    reponse: r.reponse,
    scores: r.scores,
    score_global: r.scoreGlobal,
    details: r.details,
    fournisseur: r.fournisseur,
    modele: r.modele,
    execution: r.execution,
    duree_ms: r.dureeMs,
    erreur: r.erreur,
  }))
  const { error: resultatsError } = await admin.from('ia_eval_results').insert(lignesResultats)
  if (resultatsError) {
    await admin.from('ia_eval_runs').delete().eq('id', runId)
    verifierErreurEvalDb(resultatsError, 'enregistrement résultats d’évaluation')
  }

  await journaliserAuditEval(admin, {
    acteur,
    action: 'execution_evaluation',
    setId,
    runId,
    metadata: {
      skillId: identite.id,
      version: versionSkill.version,
      nbCas: casActifs.length,
      scoreGlobal: agregat.global,
      dureeMs: dureeTotale,
    },
  })
  return detailExecutionEvaluationAdmin(admin, runId)
}

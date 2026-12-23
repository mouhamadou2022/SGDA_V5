// lib/ia/skills/adminStore.ts
// Opérations serveur d'administration des Skills AERORISQ (Studio).
// - Toujours appelé avec le client service_role d'une route admin protégée.
// - Aucune suppression physique : cycle de vie par statuts uniquement.
// - Les journaux d'audit ne contiennent jamais le contenu des instructions.
// - Toute mutation acte immédiatement le cache runtime (invaliderCacheSkills).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { confidentialiteCompatible } from './constantes'
import { validationDualeRequise } from './flag'
import { calculerEmpreinteSkill } from './empreinte'
import {
  controlerActivation,
  controlerDesactivation,
  controlerRevueMetier,
  controlerValidationTechnique,
  controlerValidationTechniqueTransition,
  type VersionPourCycle,
} from './cycleVie'
import { invaliderCacheSkills } from './storeServeur'
import {
  normaliserContenuSkill,
  validerContenuSkill,
  validerIdentiteSkill,
} from './validation'
import type {
  ActionAuditSkill,
  ContenuSkill,
  DecisionRevueSkill,
  DocumentMethodologiqueRef,
  EntreeAuditSkill,
  IdentiteSkill,
  StatutRevueSkill,
  StatutSkill,
  TypeRevueSkill,
  UtilisationSkill,
  VersionSkill,
} from './types'

export class ErreurSkillsAdmin extends Error {
  readonly code: string
  readonly status: number
  readonly details?: unknown

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message)
    this.name = 'ErreurSkillsAdmin'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function estErreurTableAbsente(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string }
  return e.code === '42P01'
    || /(ia_skills|ia_skill_versions|ia_skill_audit|relation .* does not exist)/i.test(e.message || '')
}

function verifierErreurDb(error: unknown, contexte: string): never {
  if (estErreurTableAbsente(error)) {
    throw new ErreurSkillsAdmin(
      'SKILLS_DB_ABSENTE',
      503,
      'Tables Skills absentes : appliquez supabase/sql/06_aerorisq_exploitant.sql.',
    )
  }
  console.error(`[skills-admin] ${contexte}`, error)
  throw new ErreurSkillsAdmin('ERREUR_SKILLS', 500, 'Opération Skills impossible pour le moment.')
}

interface SkillRow {
  id: string
  nom: string
  description: string | null
  domaine: string
  tache_gateway: string
  confidentialite_min: string
  statut: string
  version_active: number | null
  priorite: number | null
  cree_par: string | null
  created_at: string
  updated_at: string
}

interface VersionRow {
  id: string
  skill_id: string
  version: number
  instructions: string | null
  methodologie: unknown
  references_reglementaires: unknown
  regles_decision: unknown
  format_restitution: string | null
  declencheurs: unknown
  documents_methodologiques: unknown
  statut: string
  empreinte: string | null
  cree_par: string | null
  valide_par: string | null
  valide_le: string | null
  methodologie_validee_par: string | null
  methodologie_validee_le: string | null
  methodologie_revue_statut: string | null
  methodologie_revue_commentaire: string | null
  references_verifiees_par: string | null
  references_verifiees_le: string | null
  references_revue_statut: string | null
  references_revue_commentaire: string | null
  created_at: string
}

interface AuditRow {
  id: string
  skill_id: string
  version: number | null
  action: string
  acteur: string | null
  role: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

const COLONNES_VERSION = [
  'id', 'skill_id', 'version', 'instructions', 'methodologie',
  'references_reglementaires', 'regles_decision', 'format_restitution',
  'declencheurs', 'documents_methodologiques', 'statut', 'empreinte',
  'cree_par', 'valide_par', 'valide_le',
  'methodologie_validee_par', 'methodologie_validee_le',
  'methodologie_revue_statut', 'methodologie_revue_commentaire',
  'references_verifiees_par', 'references_verifiees_le',
  'references_revue_statut', 'references_revue_commentaire', 'created_at',
].join(', ')

function estStatutRevue(valeur: unknown): valeur is StatutRevueSkill {
  return valeur === 'non_revue' || valeur === 'validee' || valeur === 'rejetee'
}

function estStatutSkill(valeur: unknown): valeur is StatutSkill {
  return valeur === 'brouillon' || valeur === 'valide' || valeur === 'actif' || valeur === 'desactive'
}

function estNiveau(valeur: unknown): valeur is NiveauConfidentialite {
  return valeur === 'public' || valeur === 'interne' || valeur === 'confidentiel'
}

function tableau<T>(valeur: unknown): T[] {
  return Array.isArray(valeur) ? (valeur as T[]) : []
}

export function mapperIdentite(row: SkillRow): IdentiteSkill & { statut: StatutSkill; versionActive: number | null; creePar: string | null; createdAt: string; updatedAt: string } {
  return {
    id: row.id,
    nom: row.nom,
    description: row.description ?? '',
    domaine: row.domaine,
    tacheGateway: row.tache_gateway as TacheIA,
    confidentialiteMin: estNiveau(row.confidentialite_min) ? row.confidentialite_min : 'interne',
    priorite: typeof row.priorite === 'number' ? row.priorite : 0,
    statut: estStatutSkill(row.statut) ? row.statut : 'brouillon',
    versionActive: typeof row.version_active === 'number' ? row.version_active : null,
    creePar: row.cree_par,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function contenuDepuisRow(row: VersionRow): ContenuSkill {
  return normaliserContenuSkill({
    instructions: row.instructions ?? '',
    methodologie: tableau(row.methodologie),
    referencesReglementaires: tableau(row.references_reglementaires),
    reglesDecision: tableau(row.regles_decision),
    formatRestitution: row.format_restitution ?? '',
    declencheurs: tableau(row.declencheurs),
    documentsMethodologiques: tableau(row.documents_methodologiques),
  })
}

export function mapperVersion(row: VersionRow): VersionSkill {
  return {
    id: row.id,
    skillId: row.skill_id,
    version: row.version,
    statut: estStatutSkill(row.statut) ? row.statut : 'brouillon',
    empreinte: row.empreinte ?? '',
    creePar: row.cree_par,
    validePar: row.valide_par,
    valideLe: row.valide_le,
    methodologieValideePar: row.methodologie_validee_par,
    methodologieValideeLe: row.methodologie_validee_le,
    methodologieRevueStatut: estStatutRevue(row.methodologie_revue_statut) ? row.methodologie_revue_statut : 'non_revue',
    methodologieRevueCommentaire: row.methodologie_revue_commentaire,
    referencesVerifieesPar: row.references_verifiees_par,
    referencesVerifieesLe: row.references_verifiees_le,
    referencesRevueStatut: estStatutRevue(row.references_revue_statut) ? row.references_revue_statut : 'non_revue',
    referencesRevueCommentaire: row.references_revue_commentaire,
    createdAt: row.created_at,
    ...contenuDepuisRow(row),
  }
}

function mapperAudit(row: AuditRow): EntreeAuditSkill {
  return {
    id: row.id,
    skillId: row.skill_id,
    version: typeof row.version === 'number' ? row.version : null,
    action: row.action as ActionAuditSkill,
    acteur: row.acteur,
    role: row.role,
    metadata: row.metadata ?? null,
    createdAt: row.created_at,
  }
}

function versionPourCycle(v: VersionSkill): VersionPourCycle {
  return {
    statut: v.statut,
    validePar: v.validePar,
    valideLe: v.valideLe,
    methodologieRevueStatut: v.methodologieRevueStatut,
    referencesRevueStatut: v.referencesRevueStatut,
  }
}

async function journaliserAudit(
  admin: SupabaseClient,
  entree: {
    skillId: string
    version?: number | null
    action: ActionAuditSkill
    acteur: string | null
    role: string | null
    metadata?: Record<string, unknown>
  },
): Promise<void> {
  try {
    const { error } = await admin.from('ia_skill_audit').insert({
      skill_id: entree.skillId,
      version: entree.version ?? null,
      action: entree.action,
      acteur: entree.acteur,
      role: entree.role,
      metadata: entree.metadata ?? null,
    })
    if (error) console.error('[skills-admin] audit non enregistré:', error.message?.slice(0, 120))
  } catch (err) {
    console.error('[skills-admin] audit non enregistré:', err instanceof Error ? err.message.slice(0, 120) : 'erreur')
  }
}

async function chargerSkillRow(admin: SupabaseClient, id: string): Promise<SkillRow> {
  const { data, error } = await admin.from('ia_skills').select('*').eq('id', id).maybeSingle()
  if (error) verifierErreurDb(error, 'lecture Skill')
  if (!data) throw new ErreurSkillsAdmin('SKILL_INCONNU', 404, `Skill « ${id} » introuvable.`)
  return data as SkillRow
}

async function chargerVersionRows(admin: SupabaseClient, id: string): Promise<VersionRow[]> {
  const { data, error } = await admin
    .from('ia_skill_versions')
    .select(COLONNES_VERSION)
    .eq('skill_id', id)
    .order('version', { ascending: true })
  if (error) verifierErreurDb(error, 'lecture versions Skill')
  return (Array.isArray(data) ? data : []) as unknown as VersionRow[]
}

async function chargerVersionRow(admin: SupabaseClient, id: string, version: number): Promise<VersionRow> {
  const { data, error } = await admin
    .from('ia_skill_versions')
    .select(COLONNES_VERSION)
    .eq('skill_id', id)
    .eq('version', version)
    .maybeSingle()
  if (error) verifierErreurDb(error, 'lecture version Skill')
  if (!data) throw new ErreurSkillsAdmin('VERSION_INCONNUE', 404, `Version ${version} du Skill « ${id} » introuvable.`)
  return data as unknown as VersionRow
}

/** Recale `ia_skills.statut` et `version_active` sur l'état réel des versions. */
async function recalculerStatutSkill(admin: SupabaseClient, id: string): Promise<void> {
  const rows = await chargerVersionRows(admin, id)
  const active = rows.find(r => r.statut === 'actif')
  let statut: StatutSkill = 'brouillon'
  if (active) statut = 'actif'
  else if (rows.some(r => r.statut === 'valide')) statut = 'valide'
  else if (rows.some(r => r.statut === 'desactive')) statut = 'desactive'
  const { error } = await admin
    .from('ia_skills')
    .update({ statut, version_active: active ? active.version : null })
    .eq('id', id)
  if (error) verifierErreurDb(error, 'mise à jour statut Skill')
}

async function verifierCompatibiliteIdentite(
  identite: Pick<IdentiteSkill, 'tacheGateway' | 'confidentialiteMin'>,
): Promise<void> {
  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    throw new ErreurSkillsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue.')
  }
  if (!confidentialiteCompatible(tache.confidentialite, identite.confidentialiteMin)) {
    throw new ErreurSkillsAdmin(
      'CONFIDENTIALITE_INCOMPATIBLE',
      422,
      `Plancher de confidentialité « ${identite.confidentialiteMin} » incompatible avec la tâche « ${identite.tacheGateway} » (${tache.confidentialite}).`,
    )
  }
}

export interface VersionResume {
  version: number
  statut: StatutSkill
  empreinte: string
  createdAt: string
  valideLe: string | null
  methodologieRevueStatut: StatutRevueSkill
  referencesRevueStatut: StatutRevueSkill
}

export interface SkillAvecVersions {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: TacheIA
  confidentialiteMin: NiveauConfidentialite
  priorite: number
  statut: StatutSkill
  versionActive: number | null
  creePar: string | null
  createdAt: string
  updatedAt: string
  versions: VersionResume[]
}

/** Liste les Skills avec un résumé de leurs versions (sans le contenu des instructions). */
export async function listerSkillsAdmin(admin: SupabaseClient): Promise<SkillAvecVersions[]> {
  const { data: skillsData, error: skillsError } = await admin
    .from('ia_skills')
    .select('*')
    .order('updated_at', { ascending: false })
  if (skillsError) verifierErreurDb(skillsError, 'liste Skills')
  const skills = (Array.isArray(skillsData) ? skillsData : []) as SkillRow[]
  if (skills.length === 0) return []

  const { data: versionsData, error: versionsError } = await admin
    .from('ia_skill_versions')
    .select('skill_id, version, statut, empreinte, created_at, valide_le, methodologie_revue_statut, references_revue_statut')
    .in('skill_id', skills.map(s => s.id))
  if (versionsError) verifierErreurDb(versionsError, 'liste versions Skills')

  const parSkill = new Map<string, VersionResume[]>()
  for (const row of (Array.isArray(versionsData) ? versionsData : []) as Array<Record<string, unknown>>) {
    const skillId = typeof row.skill_id === 'string' ? row.skill_id : ''
    if (!skillId) continue
    const liste = parSkill.get(skillId) ?? []
    liste.push({
      version: Number(row.version),
      statut: estStatutSkill(row.statut) ? row.statut : 'brouillon',
      empreinte: typeof row.empreinte === 'string' ? row.empreinte : '',
      createdAt: String(row.created_at ?? ''),
      valideLe: typeof row.valide_le === 'string' ? row.valide_le : null,
      methodologieRevueStatut: estStatutRevue(row.methodologie_revue_statut) ? row.methodologie_revue_statut : 'non_revue',
      referencesRevueStatut: estStatutRevue(row.references_revue_statut) ? row.references_revue_statut : 'non_revue',
    })
    parSkill.set(skillId, liste)
  }

  return skills.map(row => {
    const identite = mapperIdentite(row)
    const versions = (parSkill.get(row.id) ?? []).sort((a, b) => b.version - a.version)
    return { ...identite, versions }
  })
}

export interface DetailSkillAdmin {
  skill: ReturnType<typeof mapperIdentite>
  versions: VersionSkill[]
  audit: EntreeAuditSkill[]
  utilisation: UtilisationSkill | null
}

export async function detailSkillAdmin(admin: SupabaseClient, id: string): Promise<DetailSkillAdmin> {
  const skillRow = await chargerSkillRow(admin, id)
  const versionsRows = await chargerVersionRows(admin, id)
  const { data: auditData, error: auditError } = await admin
    .from('ia_skill_audit')
    .select('*')
    .eq('skill_id', id)
    .order('created_at', { ascending: false })
    .limit(100)
  if (auditError && estErreurTableAbsente(auditError)) {
    verifierErreurDb(auditError, 'lecture audit Skill')
  }
  const audit = (Array.isArray(auditData) ? auditData : []) as AuditRow[]
  const utilisations = await chargerUtilisationSkills(admin)
  return {
    skill: mapperIdentite(skillRow),
    versions: versionsRows.map(mapperVersion).sort((a, b) => b.version - a.version),
    audit: audit.map(mapperAudit),
    utilisation: utilisations[id] ?? null,
  }
}

/**
 * Agrège l'utilisation des Skills depuis les métadonnées du journal Gateway.
 * Seules les métadonnées `skills` / `skills_mode` sont lues (jamais les prompts).
 * Fail-safe : toute erreur renvoie une carte vide.
 */
export async function chargerUtilisationSkills(
  admin: SupabaseClient,
  limite = 500,
): Promise<Record<string, UtilisationSkill>> {
  const stats: Record<string, UtilisationSkill> = {}
  try {
    const { data, error } = await admin
      .from('ia_gateway_logs')
      .select('metadata, created_at')
      .not('metadata->skills', 'is', null)
      .order('created_at', { ascending: false })
      .limit(limite)
    if (error || !Array.isArray(data)) return stats
    for (const ligne of data as Array<{ metadata?: Record<string, unknown>; created_at?: string }>) {
      const metadata = ligne.metadata
      if (!metadata || !Array.isArray(metadata.skills)) continue
      const mode = metadata.skills_mode === 'test_admin' ? 'testAdmin' : 'runtime'
      for (const entree of metadata.skills as Array<{ id?: unknown }>) {
        if (!entree || typeof entree.id !== 'string') continue
        const courant = stats[entree.id] ?? {
          skillId: entree.id,
          total: 0,
          runtime: 0,
          testAdmin: 0,
          dernierUsage: null,
        }
        courant.total += 1
        courant[mode] += 1
        if (!courant.dernierUsage && typeof ligne.created_at === 'string') {
          courant.dernierUsage = ligne.created_at
        }
        stats[entree.id] = courant
      }
    }
    return stats
  } catch {
    return stats
  }
}

export interface EntreeCreationSkill {
  identite: unknown
  contenu: unknown
}

export async function creerSkillAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  entree: EntreeCreationSkill,
): Promise<DetailSkillAdmin> {
  const identiteRes = validerIdentiteSkill(entree.identite)
  if (!identiteRes.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Identité du Skill invalide.', identiteRes.erreurs)
  }
  const contenuRes = validerContenuSkill(entree.contenu ?? {})
  if (!contenuRes.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Contenu du Skill invalide.', contenuRes.erreurs)
  }
  const identite = identiteRes.data
  const contenu = contenuRes.data
  await verifierCompatibiliteIdentite(identite)

  const { error: errSkill } = await admin.from('ia_skills').insert({
    id: identite.id,
    nom: identite.nom,
    description: identite.description,
    domaine: identite.domaine,
    tache_gateway: identite.tacheGateway,
    confidentialite_min: identite.confidentialiteMin,
    statut: 'brouillon',
    version_active: null,
    priorite: identite.priorite,
    cree_par: acteur.userId,
  })
  if (errSkill) {
    if ((errSkill as { code?: string }).code === '23505') {
      throw new ErreurSkillsAdmin('SKILL_EXISTANT', 409, `Le Skill « ${identite.id} » existe déjà.`)
    }
    verifierErreurDb(errSkill, 'création Skill')
  }

  const { error: errVersion } = await admin.from('ia_skill_versions').insert({
    skill_id: identite.id,
    version: 1,
    instructions: contenu.instructions,
    methodologie: contenu.methodologie,
    references_reglementaires: contenu.referencesReglementaires,
    regles_decision: contenu.reglesDecision,
    format_restitution: contenu.formatRestitution,
    declencheurs: contenu.declencheurs,
    documents_methodologiques: contenu.documentsMethodologiques,
    statut: 'brouillon',
    empreinte: calculerEmpreinteSkill(contenu),
    cree_par: acteur.userId,
  })
  if (errVersion) {
    // Nettoyage d'une création incomplète (aucune version validée n'existe).
    await admin.from('ia_skills').delete().eq('id', identite.id)
    verifierErreurDb(errVersion, 'création version 1')
  }

  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: identite.id,
    version: 1,
    action: 'creation',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version: 1 },
  })
  return detailSkillAdmin(admin, identite.id)
}

export async function modifierIdentiteSkillAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  patch: unknown,
): Promise<DetailSkillAdmin> {
  const existant = mapperIdentite(await chargerSkillRow(admin, id))
  const fusion = {
    nom: existant.nom,
    description: existant.description,
    domaine: existant.domaine,
    tacheGateway: existant.tacheGateway,
    confidentialiteMin: existant.confidentialiteMin,
    priorite: existant.priorite,
    ...(patch && typeof patch === 'object' ? patch as Record<string, unknown> : {}),
    id: existant.id,
  }
  const res = validerIdentiteSkill(fusion)
  if (!res.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Identité du Skill invalide.', res.erreurs)
  }
  const identite = res.data
  await verifierCompatibiliteIdentite(identite)

  const { error } = await admin
    .from('ia_skills')
    .update({
      nom: identite.nom,
      description: identite.description,
      domaine: identite.domaine,
      tache_gateway: identite.tacheGateway,
      confidentialite_min: identite.confidentialiteMin,
      priorite: identite.priorite,
    })
    .eq('id', id)
  if (error) verifierErreurDb(error, 'modification identité Skill')

  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version: null,
    action: 'edition_identite',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { champs: Object.keys(patch && typeof patch === 'object' ? patch as object : {}) },
  })
  return detailSkillAdmin(admin, id)
}

export async function modifierBrouillonAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
  contenuInput: unknown,
): Promise<DetailSkillAdmin> {
  await chargerSkillRow(admin, id)
  const row = await chargerVersionRow(admin, id, version)
  if (row.statut !== 'brouillon') {
    throw new ErreurSkillsAdmin(
      'VERSION_IMMUABLE',
      409,
      'Version validée : contenu immuable. Créez une nouvelle version brouillon.',
    )
  }
  const res = validerContenuSkill(contenuInput)
  if (!res.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Contenu du Skill invalide.', res.erreurs)
  }
  const contenu = res.data
  const { error } = await admin
    .from('ia_skill_versions')
    .update({
      instructions: contenu.instructions,
      methodologie: contenu.methodologie,
      references_reglementaires: contenu.referencesReglementaires,
      regles_decision: contenu.reglesDecision,
      format_restitution: contenu.formatRestitution,
      declencheurs: contenu.declencheurs,
      documents_methodologiques: contenu.documentsMethodologiques,
      empreinte: calculerEmpreinteSkill(contenu),
    })
    .eq('skill_id', id)
    .eq('version', version)
    .eq('statut', 'brouillon')
  if (error) verifierErreurDb(error, 'édition brouillon Skill')

  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version,
    action: 'edition_brouillon',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version },
  })
  return detailSkillAdmin(admin, id)
}

export async function creerVersionBrouillonAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  sourceVersion?: number,
): Promise<DetailSkillAdmin> {
  await chargerSkillRow(admin, id)
  const rows = await chargerVersionRows(admin, id)
  if (rows.length === 0) {
    throw new ErreurSkillsAdmin('VERSION_INCONNUE', 404, 'Aucune version existante pour ce Skill.')
  }
  const derniere = rows.reduce((max, r) => Math.max(max, r.version), 0)
  const source = typeof sourceVersion === 'number'
    ? rows.find(r => r.version === sourceVersion)
    : rows.find(r => r.version === derniere)
  if (!source) {
    throw new ErreurSkillsAdmin('VERSION_INCONNUE', 404, `Version source ${sourceVersion} introuvable.`)
  }
  const contenu = contenuDepuisRow(source)
  const nouvelleVersion = derniere + 1
  const { error } = await admin.from('ia_skill_versions').insert({
    skill_id: id,
    version: nouvelleVersion,
    instructions: contenu.instructions,
    methodologie: contenu.methodologie,
    references_reglementaires: contenu.referencesReglementaires,
    regles_decision: contenu.reglesDecision,
    format_restitution: contenu.formatRestitution,
    declencheurs: contenu.declencheurs,
    documents_methodologiques: contenu.documentsMethodologiques,
    statut: 'brouillon',
    empreinte: calculerEmpreinteSkill(contenu),
    cree_par: acteur.userId,
  })
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ErreurSkillsAdmin('VERSION_CONFLIT', 409, 'Une version de ce numéro existe déjà. Rechargez puis réessayez.')
    }
    verifierErreurDb(error, 'création nouvelle version Skill')
  }

  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version: nouvelleVersion,
    action: 'creation_version',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version: nouvelleVersion, sourceVersion: source.version },
  })
  return detailSkillAdmin(admin, id)
}

export async function validerTechniquementVersionAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
): Promise<DetailSkillAdmin> {
  const skillRow = await chargerSkillRow(admin, id)
  const identite = mapperIdentite(skillRow)
  const versionRow = await chargerVersionRow(admin, id, version)
  const versionMappee = mapperVersion(versionRow)

  const transition = controlerValidationTechniqueTransition(versionPourCycle(versionMappee))
  if (!transition.ok) {
    throw new ErreurSkillsAdmin('TRANSITION_INVALIDE', 409, transition.erreurs[0], transition.erreurs)
  }
  const contenuValid = validerContenuSkill({
    instructions: versionMappee.instructions,
    methodologie: versionMappee.methodologie,
    referencesReglementaires: versionMappee.referencesReglementaires,
    reglesDecision: versionMappee.reglesDecision,
    formatRestitution: versionMappee.formatRestitution,
    declencheurs: versionMappee.declencheurs,
    documentsMethodologiques: versionMappee.documentsMethodologiques,
  })
  if (!contenuValid.ok) {
    throw new ErreurSkillsAdmin('VALIDATION_ECHOUEE', 422, 'Contenu stocké invalide.', contenuValid.erreurs)
  }
  const controle = controlerValidationTechnique(identite, contenuValid.data)
  if (!controle.ok) {
    throw new ErreurSkillsAdmin(
      'VALIDATION_ECHOUEE',
      422,
      'Complétude technique insuffisante pour valider cette version.',
      controle.erreurs,
    )
  }

  const { error } = await admin
    .from('ia_skill_versions')
    .update({
      statut: 'valide',
      valide_par: acteur.userId,
      valide_le: new Date().toISOString(),
    })
    .eq('skill_id', id)
    .eq('version', version)
    .eq('statut', 'brouillon')
  if (error) verifierErreurDb(error, 'validation technique version Skill')

  await recalculerStatutSkill(admin, id)
  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version,
    action: 'validation_technique',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version, portee: 'technique_non_certifiante' },
  })
  return detailSkillAdmin(admin, id)
}

export interface EntreeRevueMetier {
  type: TypeRevueSkill
  decision: DecisionRevueSkill
  commentaire?: string | null
}

export async function enregistrerRevueMetierAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
  revue: EntreeRevueMetier,
): Promise<DetailSkillAdmin> {
  await chargerSkillRow(admin, id)
  const versionRow = await chargerVersionRow(admin, id, version)
  const versionMappee = mapperVersion(versionRow)
  const controle = controlerRevueMetier(
    versionPourCycle(versionMappee),
    { type: revue.type, decision: revue.decision },
    { validationDuale: validationDualeRequise() },
  )
  if (!controle.ok) {
    throw new ErreurSkillsAdmin('TRANSITION_INVALIDE', 409, controle.erreurs[0], controle.erreurs)
  }
  const commentaire = (revue.commentaire ?? '').trim().slice(0, 1000) || null
  const maintenant = new Date().toISOString()
  const colonnes = revue.type === 'methodologie'
    ? {
        methodologie_revue_statut: revue.decision === 'validee' ? 'validee' : revue.decision === 'rejetee' ? 'rejetee' : 'non_revue',
        methodologie_validee_par: revue.decision === 'validee' ? acteur.userId : null,
        methodologie_validee_le: revue.decision === 'validee' ? maintenant : null,
        methodologie_revue_commentaire: commentaire,
      }
    : {
        references_revue_statut: revue.decision === 'validee' ? 'validee' : revue.decision === 'rejetee' ? 'rejetee' : 'non_revue',
        references_verifiees_par: revue.decision === 'validee' ? acteur.userId : null,
        references_verifiees_le: revue.decision === 'validee' ? maintenant : null,
        references_revue_commentaire: commentaire,
      }

  const { error } = await admin
    .from('ia_skill_versions')
    .update(colonnes)
    .eq('skill_id', id)
    .eq('version', version)
  if (error) verifierErreurDb(error, 'enregistrement revue métier')

  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version,
    action: revue.type === 'methodologie' ? 'revue_methodologie' : 'revue_references',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version, decision: revue.decision },
  })
  return detailSkillAdmin(admin, id)
}

export async function activerOuRestaurerVersionAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
): Promise<DetailSkillAdmin> {
  const skillRow = await chargerSkillRow(admin, id)
  const identite = mapperIdentite(skillRow)
  const versionRow = await chargerVersionRow(admin, id, version)
  const versionMappee = mapperVersion(versionRow)
  const controle = controlerActivation(versionPourCycle(versionMappee), {
    validationDuale: validationDualeRequise(),
  })
  if (!controle.ok) {
    throw new ErreurSkillsAdmin('TRANSITION_INVALIDE', 409, controle.erreurs[0], controle.erreurs)
  }
  await verifierCompatibiliteIdentite(identite)

  const estRestauration = versionRow.statut === 'desactive'
  const versions = await chargerVersionRows(admin, id)
  const precedente = versions.find(r => r.statut === 'actif' && r.version !== version)
  if (precedente) {
    const { error } = await admin
      .from('ia_skill_versions')
      .update({ statut: 'desactive' })
      .eq('skill_id', id)
      .eq('version', precedente.version)
      .eq('statut', 'actif')
    if (error) verifierErreurDb(error, 'désactivation version précédente')
  }

  const { error: errTarget } = await admin
    .from('ia_skill_versions')
    .update({ statut: 'actif' })
    .eq('skill_id', id)
    .eq('version', version)
  if (errTarget) {
    verifierErreurDb(errTarget, 'activation version Skill')
  }

  await recalculerStatutSkill(admin, id)
  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version,
    action: estRestauration ? 'restauration' : 'activation',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version, versionPrecedente: precedente?.version ?? null },
  })
  return detailSkillAdmin(admin, id)
}

export async function desactiverSkillAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version?: number,
): Promise<DetailSkillAdmin> {
  await chargerSkillRow(admin, id)
  const versions = await chargerVersionRows(admin, id)
  const cible = typeof version === 'number'
    ? versions.find(r => r.version === version)
    : versions.find(r => r.statut === 'actif')
  if (!cible) {
    throw new ErreurSkillsAdmin('VERSION_INCONNUE', 404, 'Aucune version active à désactiver.')
  }
  const controle = controlerDesactivation({ statut: estStatutSkill(cible.statut) ? cible.statut : 'brouillon' })
  if (!controle.ok) {
    throw new ErreurSkillsAdmin('TRANSITION_INVALIDE', 409, controle.erreurs[0], controle.erreurs)
  }
  const { error } = await admin
    .from('ia_skill_versions')
    .update({ statut: 'desactive' })
    .eq('skill_id', id)
    .eq('version', cible.version)
    .eq('statut', 'actif')
  if (error) verifierErreurDb(error, 'désactivation version Skill')

  await recalculerStatutSkill(admin, id)
  invaliderCacheSkills()
  await journaliserAudit(admin, {
    skillId: id,
    version: cible.version,
    action: 'desactivation',
    acteur: acteur.userId,
    role: acteur.role,
    metadata: { version: cible.version },
  })
  return detailSkillAdmin(admin, id)
}

/** Trace un test mono-cas exécuté (métadonnées techniques uniquement). */
export async function tracerTestSkillAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
  metadata: Record<string, unknown>,
): Promise<void> {
  await journaliserAudit(admin, {
    skillId: id,
    version,
    action: 'test_execute',
    acteur: acteur.userId,
    role: acteur.role,
    metadata,
  })
}

/** Accès au contenu normalisé d'une version (utilisé par le test mono-cas). */
export function extraireContenuVersion(version: VersionSkill): ContenuSkill {
  return normaliserContenuSkill({
    instructions: version.instructions,
    methodologie: version.methodologie,
    referencesReglementaires: version.referencesReglementaires,
    reglesDecision: version.reglesDecision,
    formatRestitution: version.formatRestitution,
    declencheurs: version.declencheurs,
    documentsMethodologiques: version.documentsMethodologiques as DocumentMethodologiqueRef[],
  })
}

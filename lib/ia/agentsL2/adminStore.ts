// lib/ia/agentsL2/adminStore.ts
// Opérations serveur d'administration des Agents AERORISQ (Studio L2).
// - Toujours appelé avec le client service_role d'une route admin protégée.
// - Aucune suppression physique : cycle de vie par statuts uniquement.
// - Les journaux d'audit ne contiennent jamais les instructions ni les réponses.
// - Toute mutation acte immédiatement le cache runtime (invaliderCacheAgents).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { confidentialiteCompatible } from '@/lib/ia/skills/constantes'
import { calculerEmpreinteAgent } from './empreinte'
import { invaliderCacheAgents } from './storeServeur'
import {
  normaliserContenuAgent,
  validerContenuAgent,
  validerIdentiteAgent,
  verifierCompletudeTechniqueAgent,
} from './validation'
import type {
  ActionAuditAgent,
  ContenuAgent,
  EntreeAuditAgent,
  IdentiteAgent,
  StatutAgent,
  UtilisationAgent,
  VersionAgent,
} from './types'

export class ErreurAgentsAdmin extends Error {
  readonly code: string
  readonly status: number
  readonly details?: unknown

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message)
    this.name = 'ErreurAgentsAdmin'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function estErreurTableAgentsAbsente(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string }
  return e.code === '42P01'
    || /(ia_agents|ia_agent_versions|ia_agent_audit|relation .* does not exist)/i.test(e.message || '')
}

function verifierErreurDb(error: unknown, contexte: string): never {
  if (estErreurTableAgentsAbsente(error)) {
    throw new ErreurAgentsAdmin(
      'AGENTS_DB_ABSENTE',
      503,
      'Tables Agents absentes : appliquez supabase/sql/06_aerorisq_exploitant.sql.',
    )
  }
  console.error(`[agents-admin] ${contexte}`, error)
  throw new ErreurAgentsAdmin('ERREUR_AGENTS', 500, 'Opération Agents impossible pour le moment.')
}

interface AgentRow {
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
  agent_id: string
  version: number
  instructions: string | null
  format_restitution: string | null
  skills: unknown
  rag_actif: boolean | null
  outils_mcp: unknown
  statut: string
  empreinte: string | null
  cree_par: string | null
  valide_par: string | null
  valide_le: string | null
  created_at: string
}

interface AuditRow {
  id: string
  agent_id: string
  version: number | null
  action: string
  acteur: string | null
  role: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

const COLONNES_VERSION = [
  'id', 'agent_id', 'version', 'instructions', 'format_restitution',
  'skills', 'rag_actif', 'outils_mcp', 'statut', 'empreinte',
  'cree_par', 'valide_par', 'valide_le', 'created_at',
].join(', ')

function estStatutAgent(valeur: unknown): valeur is StatutAgent {
  return valeur === 'brouillon' || valeur === 'valide' || valeur === 'actif' || valeur === 'desactive'
}

function estNiveau(valeur: unknown): valeur is NiveauConfidentialite {
  return valeur === 'public' || valeur === 'interne' || valeur === 'confidentiel'
}

function tableauTexte(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.filter((v): v is string => typeof v === 'string') : []
}

export function mapperIdentiteAgent(row: AgentRow): IdentiteAgent & {
  statut: StatutAgent
  versionActive: number | null
  creePar: string | null
  createdAt: string
  updatedAt: string
} {
  return {
    id: row.id,
    nom: row.nom,
    description: row.description ?? '',
    domaine: row.domaine,
    tacheGateway: row.tache_gateway as TacheIA,
    confidentialiteMin: estNiveau(row.confidentialite_min) ? row.confidentialite_min : 'interne',
    priorite: typeof row.priorite === 'number' ? row.priorite : 0,
    statut: estStatutAgent(row.statut) ? row.statut : 'brouillon',
    versionActive: typeof row.version_active === 'number' ? row.version_active : null,
    creePar: row.cree_par,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function contenuDepuisRow(row: VersionRow): ContenuAgent {
  return normaliserContenuAgent({
    instructions: row.instructions ?? '',
    formatRestitution: row.format_restitution ?? '',
    skills: tableauTexte(row.skills),
    ragActif: row.rag_actif === true,
    outilsMcp: tableauTexte(row.outils_mcp),
  })
}

export function mapperVersionAgent(row: VersionRow): VersionAgent {
  return {
    id: row.id,
    agentId: row.agent_id,
    version: row.version,
    statut: estStatutAgent(row.statut) ? row.statut : 'brouillon',
    empreinte: row.empreinte ?? '',
    creePar: row.cree_par,
    validePar: row.valide_par,
    valideLe: row.valide_le,
    createdAt: row.created_at,
    ...contenuDepuisRow(row),
  }
}

function mapperAudit(row: AuditRow): EntreeAuditAgent {
  return {
    id: row.id,
    agentId: row.agent_id,
    version: typeof row.version === 'number' ? row.version : null,
    action: row.action as ActionAuditAgent,
    acteur: row.acteur,
    role: row.role,
    metadata: row.metadata ?? null,
    createdAt: row.created_at,
  }
}

async function journaliserAuditAgent(
  admin: SupabaseClient,
  entree: {
    agentId: string
    version?: number | null
    action: ActionAuditAgent
    acteur: { userId: string | null; role: string | null }
    metadata?: Record<string, unknown>
  },
): Promise<void> {
  try {
    const { error } = await admin.from('ia_agent_audit').insert({
      agent_id: entree.agentId,
      version: entree.version ?? null,
      action: entree.action,
      acteur: entree.acteur.userId,
      role: entree.acteur.role,
      metadata: entree.metadata ?? null,
    })
    if (error) console.error('[agents-admin] audit non enregistré:', error.message?.slice(0, 120))
  } catch (err) {
    console.error('[agents-admin] audit non enregistré:', err instanceof Error ? err.message.slice(0, 120) : 'erreur')
  }
}

async function chargerAgentRow(admin: SupabaseClient, id: string): Promise<AgentRow> {
  const { data, error } = await admin.from('ia_agents').select('*').eq('id', id).maybeSingle()
  if (error) verifierErreurDb(error, 'lecture Agent')
  if (!data) throw new ErreurAgentsAdmin('AGENT_INCONNU', 404, `Agent « ${id} » introuvable.`)
  return data as AgentRow
}

async function chargerVersionRows(admin: SupabaseClient, id: string): Promise<VersionRow[]> {
  const { data, error } = await admin
    .from('ia_agent_versions')
    .select(COLONNES_VERSION)
    .eq('agent_id', id)
    .order('version', { ascending: true })
  if (error) verifierErreurDb(error, 'lecture versions Agent')
  return (Array.isArray(data) ? data : []) as unknown as VersionRow[]
}

async function chargerVersionRow(admin: SupabaseClient, id: string, version: number): Promise<VersionRow> {
  const { data, error } = await admin
    .from('ia_agent_versions')
    .select(COLONNES_VERSION)
    .eq('agent_id', id)
    .eq('version', version)
    .maybeSingle()
  if (error) verifierErreurDb(error, 'lecture version Agent')
  if (!data) throw new ErreurAgentsAdmin('VERSION_INCONNUE', 404, `Version ${version} de l’Agent « ${id} » introuvable.`)
  return data as unknown as VersionRow
}

async function recalculerStatutAgent(admin: SupabaseClient, id: string): Promise<void> {
  const rows = await chargerVersionRows(admin, id)
  const active = rows.find(r => r.statut === 'actif')
  let statut: StatutAgent = 'brouillon'
  if (active) statut = 'actif'
  else if (rows.some(r => r.statut === 'valide')) statut = 'valide'
  else if (rows.some(r => r.statut === 'desactive')) statut = 'desactive'
  const { error } = await admin
    .from('ia_agents')
    .update({ statut, version_active: active ? active.version : null })
    .eq('id', id)
  if (error) verifierErreurDb(error, 'mise à jour statut Agent')
}

async function verifierCompatibiliteIdentite(
  identite: Pick<IdentiteAgent, 'tacheGateway' | 'confidentialiteMin'>,
): Promise<void> {
  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    throw new ErreurAgentsAdmin('TACHE_INCONNUE', 422, 'Tâche AI Gateway inconnue.')
  }
  if (!confidentialiteCompatible(tache.confidentialite, identite.confidentialiteMin)) {
    throw new ErreurAgentsAdmin(
      'CONFIDENTIALITE_INCOMPATIBLE',
      422,
      `Plancher de confidentialité « ${identite.confidentialiteMin} » incompatible avec la tâche « ${identite.tacheGateway} » (${tache.confidentialite}).`,
    )
  }
}

export interface VersionResumeAgent {
  version: number
  statut: StatutAgent
  empreinte: string
  createdAt: string
  valideLe: string | null
}

export interface AgentAvecVersions {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: TacheIA
  confidentialiteMin: NiveauConfidentialite
  priorite: number
  statut: StatutAgent
  versionActive: number | null
  creePar: string | null
  createdAt: string
  updatedAt: string
  versions: VersionResumeAgent[]
}

/** Liste les Agents avec un résumé de leurs versions (sans le contenu). */
export async function listerAgentsAdmin(admin: SupabaseClient): Promise<AgentAvecVersions[]> {
  const { data: agentsData, error: agentsError } = await admin
    .from('ia_agents')
    .select('*')
    .order('updated_at', { ascending: false })
  if (agentsError) verifierErreurDb(agentsError, 'liste Agents')
  const agents = (Array.isArray(agentsData) ? agentsData : []) as AgentRow[]
  if (agents.length === 0) return []

  const { data: versionsData, error: versionsError } = await admin
    .from('ia_agent_versions')
    .select('agent_id, version, statut, empreinte, created_at, valide_le')
    .in('agent_id', agents.map(a => a.id))
  if (versionsError) verifierErreurDb(versionsError, 'liste versions Agents')

  const parAgent = new Map<string, VersionResumeAgent[]>()
  for (const row of (Array.isArray(versionsData) ? versionsData : []) as Array<Record<string, unknown>>) {
    const agentId = typeof row.agent_id === 'string' ? row.agent_id : ''
    if (!agentId) continue
    const liste = parAgent.get(agentId) ?? []
    liste.push({
      version: Number(row.version),
      statut: estStatutAgent(row.statut) ? row.statut : 'brouillon',
      empreinte: typeof row.empreinte === 'string' ? row.empreinte : '',
      createdAt: String(row.created_at ?? ''),
      valideLe: typeof row.valide_le === 'string' ? row.valide_le : null,
    })
    parAgent.set(agentId, liste)
  }

  return agents.map(row => {
    const identite = mapperIdentiteAgent(row)
    const versions = (parAgent.get(row.id) ?? []).sort((a, b) => b.version - a.version)
    return { ...identite, versions }
  })
}

export interface DetailAgentAdmin {
  agent: ReturnType<typeof mapperIdentiteAgent>
  versions: VersionAgent[]
  audit: EntreeAuditAgent[]
  utilisation: UtilisationAgent | null
}

export async function detailAgentAdmin(admin: SupabaseClient, id: string): Promise<DetailAgentAdmin> {
  const agentRow = await chargerAgentRow(admin, id)
  const versionsRows = await chargerVersionRows(admin, id)
  const { data: auditData, error: auditError } = await admin
    .from('ia_agent_audit')
    .select('*')
    .eq('agent_id', id)
    .order('created_at', { ascending: false })
    .limit(100)
  if (auditError && estErreurTableAgentsAbsente(auditError)) {
    verifierErreurDb(auditError, 'lecture audit Agent')
  }
  const audit = (Array.isArray(auditData) ? auditData : []) as AuditRow[]
  const utilisations = await chargerUtilisationAgents(admin)
  return {
    agent: mapperIdentiteAgent(agentRow),
    versions: versionsRows.map(mapperVersionAgent).sort((a, b) => b.version - a.version),
    audit: audit.map(mapperAudit),
    utilisation: utilisations[id] ?? null,
  }
}

/**
 * Agrège l'utilisation des Agents depuis les métadonnées du journal Gateway.
 * Seules les métadonnées `agents` / `agents_mode` sont lues (jamais les prompts).
 */
export async function chargerUtilisationAgents(
  admin: SupabaseClient,
  limite = 500,
): Promise<Record<string, UtilisationAgent>> {
  const stats: Record<string, UtilisationAgent> = {}
  try {
    const { data, error } = await admin
      .from('ia_gateway_logs')
      .select('metadata, created_at')
      .not('metadata->agents', 'is', null)
      .order('created_at', { ascending: false })
      .limit(limite)
    if (error || !Array.isArray(data)) return stats
    for (const ligne of data as Array<{ metadata?: Record<string, unknown>; created_at?: string }>) {
      const metadata = ligne.metadata
      if (!metadata || !Array.isArray(metadata.agents)) continue
      const mode = metadata.agents_mode === 'test_admin' ? 'testAdmin' : 'runtime'
      for (const entree of metadata.agents as Array<{ id?: unknown }>) {
        if (!entree || typeof entree.id !== 'string') continue
        const courant = stats[entree.id] ?? {
          agentId: entree.id,
          total: 0,
          testAdmin: 0,
          dernierUsage: null,
        }
        courant.total += 1
        if (mode === 'testAdmin') courant.testAdmin += 1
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

export interface EntreeCreationAgent {
  identite: unknown
  contenu: unknown
}

export async function creerAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  entree: EntreeCreationAgent,
): Promise<DetailAgentAdmin> {
  const identiteRes = validerIdentiteAgent(entree.identite)
  if (!identiteRes.ok) {
    throw new ErreurAgentsAdmin('VALIDATION_ECHOUEE', 422, 'Identité de l’Agent invalide.', identiteRes.erreurs)
  }
  const contenuRes = validerContenuAgent(entree.contenu ?? {})
  if (!contenuRes.ok) {
    throw new ErreurAgentsAdmin('VALIDATION_ECHOUEE', 422, 'Contenu de l’Agent invalide.', contenuRes.erreurs)
  }
  const identite = identiteRes.data
  const contenu = contenuRes.data
  await verifierCompatibiliteIdentite(identite)

  const { error: errAgent } = await admin.from('ia_agents').insert({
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
  if (errAgent) {
    if ((errAgent as { code?: string }).code === '23505') {
      throw new ErreurAgentsAdmin('AGENT_EXISTANT', 409, `L’Agent « ${identite.id} » existe déjà.`)
    }
    verifierErreurDb(errAgent, 'création Agent')
  }

  const { error: errVersion } = await admin.from('ia_agent_versions').insert({
    agent_id: identite.id,
    version: 1,
    instructions: contenu.instructions,
    format_restitution: contenu.formatRestitution,
    skills: contenu.skills,
    rag_actif: contenu.ragActif,
    outils_mcp: contenu.outilsMcp,
    statut: 'brouillon',
    empreinte: calculerEmpreinteAgent(contenu),
    cree_par: acteur.userId,
  })
  if (errVersion) {
    await admin.from('ia_agents').delete().eq('id', identite.id)
    verifierErreurDb(errVersion, 'création version 1 Agent')
  }

  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: identite.id,
    version: 1,
    action: 'creation',
    acteur,
    metadata: { version: 1 },
  })
  return detailAgentAdmin(admin, identite.id)
}

export async function modifierIdentiteAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  patch: unknown,
): Promise<DetailAgentAdmin> {
  const existant = mapperIdentiteAgent(await chargerAgentRow(admin, id))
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
  const res = validerIdentiteAgent(fusion)
  if (!res.ok) {
    throw new ErreurAgentsAdmin('VALIDATION_ECHOUEE', 422, 'Identité de l’Agent invalide.', res.erreurs)
  }
  const identite = res.data
  await verifierCompatibiliteIdentite(identite)

  const { error } = await admin
    .from('ia_agents')
    .update({
      nom: identite.nom,
      description: identite.description,
      domaine: identite.domaine,
      tache_gateway: identite.tacheGateway,
      confidentialite_min: identite.confidentialiteMin,
      priorite: identite.priorite,
    })
    .eq('id', id)
  if (error) verifierErreurDb(error, 'modification identité Agent')

  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: id,
    version: null,
    action: 'edition_identite',
    acteur,
    metadata: { champs: Object.keys(patch && typeof patch === 'object' ? patch as object : {}) },
  })
  return detailAgentAdmin(admin, id)
}

export async function modifierBrouillonAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
  contenuInput: unknown,
): Promise<DetailAgentAdmin> {
  await chargerAgentRow(admin, id)
  const row = await chargerVersionRow(admin, id, version)
  if (row.statut !== 'brouillon') {
    throw new ErreurAgentsAdmin(
      'VERSION_IMMUABLE',
      409,
      'Version validée : contenu immuable. Créez une nouvelle version brouillon.',
    )
  }
  const res = validerContenuAgent(contenuInput)
  if (!res.ok) {
    throw new ErreurAgentsAdmin('VALIDATION_ECHOUEE', 422, 'Contenu de l’Agent invalide.', res.erreurs)
  }
  const contenu = res.data
  const { error } = await admin
    .from('ia_agent_versions')
    .update({
      instructions: contenu.instructions,
      format_restitution: contenu.formatRestitution,
      skills: contenu.skills,
      rag_actif: contenu.ragActif,
      outils_mcp: contenu.outilsMcp,
      empreinte: calculerEmpreinteAgent(contenu),
    })
    .eq('agent_id', id)
    .eq('version', version)
    .eq('statut', 'brouillon')
  if (error) verifierErreurDb(error, 'édition brouillon Agent')

  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: id,
    version,
    action: 'edition_brouillon',
    acteur,
    metadata: { version },
  })
  return detailAgentAdmin(admin, id)
}

export async function creerVersionBrouillonAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  sourceVersion?: number,
): Promise<DetailAgentAdmin> {
  await chargerAgentRow(admin, id)
  const rows = await chargerVersionRows(admin, id)
  if (rows.length === 0) {
    throw new ErreurAgentsAdmin('VERSION_INCONNUE', 404, 'Aucune version existante pour cet Agent.')
  }
  const derniere = rows.reduce((max, r) => Math.max(max, r.version), 0)
  const source = typeof sourceVersion === 'number'
    ? rows.find(r => r.version === sourceVersion)
    : rows.find(r => r.version === derniere)
  if (!source) {
    throw new ErreurAgentsAdmin('VERSION_INCONNUE', 404, `Version source ${sourceVersion} introuvable.`)
  }
  const contenu = contenuDepuisRow(source)
  const nouvelleVersion = derniere + 1
  const { error } = await admin.from('ia_agent_versions').insert({
    agent_id: id,
    version: nouvelleVersion,
    instructions: contenu.instructions,
    format_restitution: contenu.formatRestitution,
    skills: contenu.skills,
    rag_actif: contenu.ragActif,
    outils_mcp: contenu.outilsMcp,
    statut: 'brouillon',
    empreinte: calculerEmpreinteAgent(contenu),
    cree_par: acteur.userId,
  })
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new ErreurAgentsAdmin('VERSION_CONFLIT', 409, 'Une version de ce numéro existe déjà. Rechargez puis réessayez.')
    }
    verifierErreurDb(error, 'création nouvelle version Agent')
  }

  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: id,
    version: nouvelleVersion,
    action: 'creation_version',
    acteur,
    metadata: { version: nouvelleVersion, sourceVersion: source.version },
  })
  return detailAgentAdmin(admin, id)
}

export async function validerTechniquementVersionAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
): Promise<DetailAgentAdmin> {
  const agentRow = await chargerAgentRow(admin, id)
  const identite = mapperIdentiteAgent(agentRow)
  const versionRow = await chargerVersionRow(admin, id, version)
  const versionMappee = mapperVersionAgent(versionRow)
  if (versionMappee.statut !== 'brouillon') {
    throw new ErreurAgentsAdmin('TRANSITION_INVALIDE', 409, 'Seule une version brouillon peut être validée techniquement.')
  }
  const contenuValid = validerContenuAgent({
    instructions: versionMappee.instructions,
    formatRestitution: versionMappee.formatRestitution,
    skills: versionMappee.skills,
    ragActif: versionMappee.ragActif,
    outilsMcp: versionMappee.outilsMcp,
  })
  if (!contenuValid.ok) {
    throw new ErreurAgentsAdmin('VALIDATION_ECHOUEE', 422, 'Contenu stocké invalide.', contenuValid.erreurs)
  }
  const erreurs = verifierCompletudeTechniqueAgent(identite, contenuValid.data)
  if (erreurs.length > 0) {
    throw new ErreurAgentsAdmin(
      'VALIDATION_ECHOUEE',
      422,
      'Complétude technique insuffisante pour valider cette version.',
      erreurs,
    )
  }

  const { error } = await admin
    .from('ia_agent_versions')
    .update({
      statut: 'valide',
      valide_par: acteur.userId,
      valide_le: new Date().toISOString(),
    })
    .eq('agent_id', id)
    .eq('version', version)
    .eq('statut', 'brouillon')
  if (error) verifierErreurDb(error, 'validation technique version Agent')

  await recalculerStatutAgent(admin, id)
  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: id,
    version,
    action: 'validation_technique',
    acteur,
    metadata: { version, portee: 'technique_non_certifiante' },
  })
  return detailAgentAdmin(admin, id)
}

export async function activerOuRestaurerVersionAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
): Promise<DetailAgentAdmin> {
  const agentRow = await chargerAgentRow(admin, id)
  const identite = mapperIdentiteAgent(agentRow)
  const versionRow = await chargerVersionRow(admin, id, version)
  const versionMappee = mapperVersionAgent(versionRow)
  const erreurs: string[] = []
  if (versionMappee.statut === 'actif') erreurs.push('version déjà active')
  if (!versionMappee.validePar || !versionMappee.valideLe) {
    erreurs.push('validation technique requise avant activation')
  }
  if (versionMappee.statut !== 'valide' && versionMappee.statut !== 'desactive') {
    erreurs.push(`activation impossible depuis le statut « ${versionMappee.statut} »`)
  }
  if (erreurs.length > 0) {
    throw new ErreurAgentsAdmin('TRANSITION_INVALIDE', 409, erreurs[0], erreurs)
  }
  await verifierCompatibiliteIdentite(identite)

  const estRestauration = versionRow.statut === 'desactive'
  const versions = await chargerVersionRows(admin, id)
  const precedente = versions.find(r => r.statut === 'actif' && r.version !== version)
  if (precedente) {
    const { error } = await admin
      .from('ia_agent_versions')
      .update({ statut: 'desactive' })
      .eq('agent_id', id)
      .eq('version', precedente.version)
      .eq('statut', 'actif')
    if (error) verifierErreurDb(error, 'désactivation version précédente Agent')
  }

  const { error: errTarget } = await admin
    .from('ia_agent_versions')
    .update({ statut: 'actif' })
    .eq('agent_id', id)
    .eq('version', version)
  if (errTarget) verifierErreurDb(errTarget, 'activation version Agent')

  await recalculerStatutAgent(admin, id)
  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: id,
    version,
    action: estRestauration ? 'restauration' : 'activation',
    acteur,
    metadata: { version, versionPrecedente: precedente?.version ?? null },
  })
  return detailAgentAdmin(admin, id)
}

export async function desactiverAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version?: number,
): Promise<DetailAgentAdmin> {
  await chargerAgentRow(admin, id)
  const versions = await chargerVersionRows(admin, id)
  const cible = typeof version === 'number'
    ? versions.find(r => r.version === version)
    : versions.find(r => r.statut === 'actif')
  if (!cible) {
    throw new ErreurAgentsAdmin('VERSION_INCONNUE', 404, 'Aucune version active à désactiver.')
  }
  if (cible.statut !== 'actif') {
    throw new ErreurAgentsAdmin('TRANSITION_INVALIDE', 409, 'Seule une version active peut être désactivée.')
  }
  const { error } = await admin
    .from('ia_agent_versions')
    .update({ statut: 'desactive' })
    .eq('agent_id', id)
    .eq('version', cible.version)
    .eq('statut', 'actif')
  if (error) verifierErreurDb(error, 'désactivation version Agent')

  await recalculerStatutAgent(admin, id)
  invaliderCacheAgents()
  await journaliserAuditAgent(admin, {
    agentId: id,
    version: cible.version,
    action: 'desactivation',
    acteur,
    metadata: { version: cible.version },
  })
  return detailAgentAdmin(admin, id)
}

/** Trace un test d'Agent exécuté (métadonnées techniques uniquement). */
export async function tracerTestAgentAdmin(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
  metadata: Record<string, unknown>,
): Promise<void> {
  await journaliserAuditAgent(admin, {
    agentId: id,
    version,
    action: 'test_execute',
    acteur,
    metadata,
  })
}

/** Trace une exécution runtime d'Agent actif (sans contenu). */
export async function tracerExecutionAgentRuntime(
  admin: SupabaseClient,
  acteur: { userId: string | null; role: string | null },
  id: string,
  version: number,
  metadata: Record<string, unknown>,
): Promise<void> {
  await journaliserAuditAgent(admin, {
    agentId: id,
    version,
    action: 'execution',
    acteur,
    metadata,
  })
}

/** Accès au contenu normalisé d'une version (utilisé par l'aperçu/test). */
export function extraireContenuVersionAgent(version: VersionAgent): ContenuAgent {
  return normaliserContenuAgent({
    instructions: version.instructions,
    formatRestitution: version.formatRestitution,
    skills: version.skills,
    ragActif: version.ragActif,
    outilsMcp: version.outilsMcp,
  })
}

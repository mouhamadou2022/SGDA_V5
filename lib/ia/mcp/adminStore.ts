// lib/ia/mcp/adminStore.ts
// Administration serveur du catalogue MCP AERORISQ (Studio admin).
// - Toujours appelé via une route admin protégée avec le client service_role.
// - Fail-safe : un outil inconnu ou non seedé reste inactif ; aucun outil ne
//   peut être ouvert au-delà de `rolesMax` défini dans le catalogue.
// - Audit `ia_mcp_audit` en métadonnées uniquement.

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  OUTILS_MCP,
  definitionOutilMcp,
  estOutilMcpConnu,
  estRoleMcp,
  rolesMcpAutorisesMax,
} from './catalogue'
import { lireFlagsRuntimeIa } from '@/lib/ia/runtimeFlags'
import {
  ErreurMcp,
  chargerEtatsOutilsMcp,
  estErreurTableMcpAbsente,
  journaliserAuditMcp,
} from './executeur'
import type { ActeurMcp } from './executeur'
import type {
  EntreeAuditMcp,
  EntreeBasculerOutilMcp,
  EtatCoucheMcpAdmin,
  EtatOutilMcpAdmin,
  RoleMcp,
} from './types'

interface AuditRow {
  id: string
  action: string
  outil: string
  acteur: string | null
  role: string | null
  statut: string | null
  code_erreur: string | null
  duree_ms: number | null
  metadata: Record<string, unknown> | null
  created_at: string
}

interface OutilCompletRow {
  nom: string
  actif: boolean | null
  roles_autorises: unknown
  modifie_par: string | null
  updated_at: string | null
}

function verifierErreurDbMcpAdmin(error: unknown, contexte: string): never {
  if (estErreurTableMcpAbsente(error)) {
    throw new ErreurMcp(
      'MCP_DB_ABSENTE',
      503,
      'Tables MCP absentes : appliquez supabase/sql/21_aerorisq_agents_mcp.sql.',
    )
  }
  console.error(`[mcp-admin] ${contexte}`, error instanceof Error ? error.message.slice(0, 160) : 'erreur')
  throw new ErreurMcp('ERREUR_MCP', 500, 'Opération MCP impossible pour le moment.')
}

function mapperAudit(row: AuditRow): EntreeAuditMcp {
  return {
    id: row.id,
    action: row.action as EntreeAuditMcp['action'],
    outil: row.outil,
    acteur: row.acteur,
    role: row.role,
    statut: row.statut === 'succes' || row.statut === 'echec' || row.statut === 'refuse'
      ? row.statut
      : null,
    codeErreur: row.code_erreur,
    dureeMs: typeof row.duree_ms === 'number' ? row.duree_ms : null,
    metadata: row.metadata ?? null,
    createdAt: row.created_at,
  }
}

/** Liste les outils du catalogue fusionnés avec leur état en base + audit récent. */
export async function listerCoucheMcpAdmin(admin: SupabaseClient): Promise<EtatCoucheMcpAdmin> {
  const { data, error } = await admin
    .from('ia_mcp_tools')
    .select('nom, actif, roles_autorises, modifie_par, updated_at')
  if (error) verifierErreurDbMcpAdmin(error, 'lecture outils MCP')

  const lignes = new Map<string, OutilCompletRow>()
  for (const row of (Array.isArray(data) ? data : []) as OutilCompletRow[]) {
    if (row && typeof row.nom === 'string') lignes.set(row.nom, row)
  }

  const outils: EtatOutilMcpAdmin[] = OUTILS_MCP.map(definition => {
    const row = lignes.get(definition.nom)
    const roles = row
      ? rolesMcpAutorisesMax(definition.nom, row.roles_autorises)
      : (['admin'] as RoleMcp[]).filter(r => definition.rolesMax.includes(r))
    return {
      ...definition,
      actif: row?.actif === true,
      rolesAutorises: roles,
      modifiePar: row?.modifie_par ?? null,
      updatedAt: row?.updated_at ?? null,
    }
  })

  let audit: EntreeAuditMcp[] = []
  const { data: auditData, error: auditError } = await admin
    .from('ia_mcp_audit')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100)
  if (auditError) {
    if (!estErreurTableMcpAbsente(auditError)) {
      verifierErreurDbMcpAdmin(auditError, 'lecture audit MCP')
    }
  } else {
    audit = (Array.isArray(auditData) ? auditData : []).map(r => mapperAudit(r as AuditRow))
  }

  const flagsRuntime = await lireFlagsRuntimeIa(admin)
  return {
    outils,
    audit,
    flags: {
      runtimeActives: flagsRuntime.mcp.actif,
      source: flagsRuntime.mcp.source,
      envActif: flagsRuntime.mcp.envActif,
    },
  }
}

/** Active/désactive un outil et/ou met à jour son allowlist de rôles (bornée). */
export async function basculerOutilMcpAdmin(
  admin: SupabaseClient,
  acteur: ActeurMcp,
  entree: EntreeBasculerOutilMcp,
): Promise<EtatCoucheMcpAdmin> {
  if (!estOutilMcpConnu(entree.nom)) {
    throw new ErreurMcp('OUTIL_INCONNU', 404, `Outil MCP « ${String(entree.nom)} » inconnu.`)
  }
  const definition = definitionOutilMcp(entree.nom)
  if (!definition) throw new ErreurMcp('OUTIL_INCONNU', 404, 'Outil MCP inconnu.')

  const etats = await chargerEtatsOutilsMcp(admin)
  const etatCourant = etats.get(entree.nom)

  if (entree.actif !== undefined && typeof entree.actif !== 'boolean') {
    throw new ErreurMcp('VALIDATION_ECHOUEE', 422, 'actif doit être un booléen.')
  }
  let actif = entree.actif ?? etatCourant?.actif ?? false

  let roles: RoleMcp[]
  if (entree.rolesAutorises !== undefined) {
    if (!Array.isArray(entree.rolesAutorises)) {
      throw new ErreurMcp('VALIDATION_ECHOUEE', 422, 'rolesAutorises doit être un tableau.')
    }
    for (const valeur of entree.rolesAutorises) {
      if (!estRoleMcp(valeur)) {
        throw new ErreurMcp('VALIDATION_ECHOUEE', 422, `Rôle MCP inconnu : ${String(valeur)}.`)
      }
      if (!definition.rolesMax.includes(valeur)) {
        throw new ErreurMcp(
          'ROLE_NON_AUTORISE',
          422,
          `L’outil « ${entree.nom} » ne peut pas être ouvert au rôle « ${valeur} ».`,
        )
      }
    }
    roles = rolesMcpAutorisesMax(entree.nom, entree.rolesAutorises)
    if (roles.length === 0) {
      throw new ErreurMcp('VALIDATION_ECHOUEE', 422, 'Au moins un rôle autorisé est requis.')
    }
  } else if (etatCourant) {
    roles = etatCourant.rolesAutorises
  } else {
    roles = (['admin'] as RoleMcp[]).filter(r => definition.rolesMax.includes(r))
  }

  // Fail-safe : jamais activer un outil sans rôle autorisé.
  if (roles.length === 0) actif = false

  const { error } = await admin
    .from('ia_mcp_tools')
    .upsert({
      nom: entree.nom,
      actif,
      roles_autorises: roles,
      modifie_par: acteur.userId,
    }, { onConflict: 'nom' })
  if (error) verifierErreurDbMcpAdmin(error, 'mise à jour outil MCP')

  await journaliserAuditMcp(admin, {
    action: actif ? 'activation_outil' : 'desactivation_outil',
    outil: entree.nom,
    acteur,
    metadata: { actif, roles },
  })

  return listerCoucheMcpAdmin(admin)
}

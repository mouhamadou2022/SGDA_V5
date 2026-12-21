// lib/ia/runtimeFlags.ts
// Résolution et mise à jour des flags runtime IA (Agents & MCP), côté serveur.
//
// - Source de vérité : `app_settings` (clé `ia_runtime_flags`), lue à CHAQUE
//   appel (aucun cache persistant cross-request) pour une prise en compte
//   immédiate sur toutes les instances serverless.
// - Repli fail-safe : sans surcharge Studio (ou si la lecture échoue), la
//   variable d'environnement s'applique ; par défaut elle est à false.
// - Toute écriture est réservée aux routes admin (service_role) et laisse une
//   trace dans `audit_logs` (best-effort, métadonnées uniquement).

import type { SupabaseClient } from '@supabase/supabase-js'
import { agentsRuntimeActives, mcpRuntimeActif } from '@/lib/ia/mcp/flag'
import type {
  EtatFlagRuntimeIA,
  EtatFlagsRuntimeIA,
  MetaFlagsRuntimeIA,
} from './runtimeFlagsTypes'

export const CLE_FLAGS_RUNTIME_IA = 'ia_runtime_flags'

export class ErreurFlagsRuntime extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number, message: string) {
    super(message)
    this.name = 'ErreurFlagsRuntime'
    this.code = code
    this.status = status
  }
}

export interface ActeurFlagsRuntimeIA {
  userId: string | null
  role: string | null
  email?: string | null
}

interface ContenuStocke {
  agents?: unknown
  mcp?: unknown
  modifiePar?: { par?: unknown; role?: unknown } | null
  modifieLe?: unknown
}

interface ContenuLu {
  agents: boolean | null
  mcp: boolean | null
  meta: MetaFlagsRuntimeIA | null
}

function lireContenu(valeur: unknown): ContenuLu {
  if (!valeur || typeof valeur !== 'object' || Array.isArray(valeur)) {
    return { agents: null, mcp: null, meta: null }
  }
  const v = valeur as ContenuStocke
  const agents = typeof v.agents === 'boolean' ? v.agents : null
  const mcp = typeof v.mcp === 'boolean' ? v.mcp : null
  let meta: MetaFlagsRuntimeIA | null = null
  if (typeof v.modifieLe === 'string' && v.modifieLe) {
    const mp = v.modifiePar && typeof v.modifiePar === 'object' ? v.modifiePar : null
    meta = {
      par: typeof mp?.par === 'string' && mp.par ? mp.par : null,
      role: typeof mp?.role === 'string' && mp.role ? mp.role : null,
      le: v.modifieLe,
    }
  }
  return { agents, mcp, meta }
}

async function lireLigneFlags(
  admin: SupabaseClient | null | undefined,
): Promise<{ valeur: unknown; updatedAt: string | null } | null> {
  if (!admin || typeof admin.from !== 'function') return null
  try {
    const { data, error } = await admin
      .from('app_settings')
      .select('value, updated_at')
      .eq('key', CLE_FLAGS_RUNTIME_IA)
      .maybeSingle()
    if (error || !data) return null
    const ligne = data as { value?: unknown; updated_at?: string | null }
    return { valeur: ligne.value, updatedAt: ligne.updated_at ?? null }
  } catch {
    return null
  }
}

/** Lit les flags runtime effectifs (surcharge Studio sinon variable d'environnement). */
export async function lireFlagsRuntimeIa(
  admin?: SupabaseClient | null,
  env: Record<string, string | undefined> = process.env,
): Promise<EtatFlagsRuntimeIA> {
  const envAgents = agentsRuntimeActives(env)
  const envMcp = mcpRuntimeActif(env)
  const ligne = await lireLigneFlags(admin)
  const stocke = lireContenu(ligne?.valeur)

  const construire = (surcharge: boolean | null, envActif: boolean): EtatFlagRuntimeIA => {
    if (surcharge !== null) return { actif: surcharge, source: 'studio', envActif }
    return { actif: envActif, source: 'env', envActif }
  }

  return {
    agents: construire(stocke.agents, envAgents),
    mcp: construire(stocke.mcp, envMcp),
    misAJour: stocke.meta,
  }
}

/**
 * Met à jour un ou plusieurs flags runtime (surcharge Studio).
 * `null` retire la surcharge et restaure la valeur d'environnement.
 */
export async function majFlagsRuntimeIa(
  admin: SupabaseClient,
  acteur: ActeurFlagsRuntimeIA,
  patch: unknown,
): Promise<EtatFlagsRuntimeIA> {
  if (!admin || typeof admin.from !== 'function') {
    throw new ErreurFlagsRuntime(
      'FLAGS_DB_INDISPONIBLE',
      503,
      'Base indisponible pour les flags runtime IA.',
    )
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new ErreurFlagsRuntime('VALIDATION_ECHOUEE', 422, 'Corps de requête invalide.')
  }
  const brut = patch as Record<string, unknown>
  const cles = Object.keys(brut)
  if (cles.length === 0) {
    throw new ErreurFlagsRuntime('VALIDATION_ECHOUEE', 422, 'Aucun flag à modifier.')
  }
  for (const cle of cles) {
    if (cle !== 'agents' && cle !== 'mcp') {
      throw new ErreurFlagsRuntime('VALIDATION_ECHOUEE', 422, `Flag inconnu : ${cle}.`)
    }
    const valeur = brut[cle]
    if (valeur !== null && typeof valeur !== 'boolean') {
      throw new ErreurFlagsRuntime(
        'VALIDATION_ECHOUEE',
        422,
        `La valeur de ${cle} doit être un booléen ou null.`,
      )
    }
  }

  let ligneActuelle: { value?: unknown } | null = null
  try {
    const { data, error } = await admin
      .from('app_settings')
      .select('value')
      .eq('key', CLE_FLAGS_RUNTIME_IA)
      .maybeSingle()
    if (error) {
      console.error('[runtime-flags] lecture app_settings:', String(error.message ?? 'erreur').slice(0, 120))
      throw new ErreurFlagsRuntime(
        'FLAGS_DB_INDISPONIBLE',
        503,
        'Impossible de lire les flags runtime IA.',
      )
    }
    ligneActuelle = (data as { value?: unknown } | null) ?? null
  } catch (err) {
    if (err instanceof ErreurFlagsRuntime) throw err
    throw new ErreurFlagsRuntime(
      'FLAGS_DB_INDISPONIBLE',
      503,
      'Impossible de lire les flags runtime IA.',
    )
  }

  const actuel = lireContenu(ligneActuelle?.value)
  const prochainAgents = 'agents' in brut
    ? (brut.agents === null ? null : (brut.agents as boolean))
    : actuel.agents
  const prochainMcp = 'mcp' in brut
    ? (brut.mcp === null ? null : (brut.mcp as boolean))
    : actuel.mcp
  const maintenant = new Date().toISOString()
  const par = (acteur.email || acteur.userId || '').trim() || null
  const valeurStockee: Record<string, unknown> = {
    modifiePar: { par, role: acteur.role },
    modifieLe: maintenant,
    ...(prochainAgents !== null ? { agents: prochainAgents } : {}),
    ...(prochainMcp !== null ? { mcp: prochainMcp } : {}),
  }

  const { error: upsertError } = await admin
    .from('app_settings')
    .upsert({
      key: CLE_FLAGS_RUNTIME_IA,
      value: valeurStockee,
      updated_at: maintenant,
      updated_by: acteur.userId,
    }, { onConflict: 'key' })
  if (upsertError) {
    console.error('[runtime-flags] écriture app_settings:', String(upsertError.message ?? 'erreur').slice(0, 120))
    throw new ErreurFlagsRuntime(
      'FLAGS_DB_INDISPONIBLE',
      503,
      'Impossible d’enregistrer les flags runtime IA.',
    )
  }

  // Journal applicatif best-effort (métadonnées uniquement, aucun contenu IA).
  try {
    await admin.from('audit_logs').insert({
      date: maintenant,
      utilisateur_id: acteur.userId,
      utilisateur_nom: par || 'Administrateur',
      utilisateur_role: acteur.role || 'admin',
      action: 'modification',
      module: 'parametres',
      entite_type: 'ia_runtime_flags',
      entite_id: CLE_FLAGS_RUNTIME_IA,
      entite_nom: 'Flags runtime AERORISQ (Agents & MCP)',
      details: {
        ...('agents' in brut ? { agents: prochainAgents } : {}),
        ...('mcp' in brut ? { mcp: prochainMcp } : {}),
      },
    })
  } catch {
    // Le journal applicatif est best-effort ; app_settings reste la source.
  }

  return lireFlagsRuntimeIa(admin)
}

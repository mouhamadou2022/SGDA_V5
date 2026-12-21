// lib/ia/agentsL2/storeServeur.ts
// Chargement serveur des Agents actifs pour le runtime (AERORISQ L2).
// - Accès Supabase via service_role.
// - AUCUN cache persistant entre requêtes : un Agent désactivé ne peut jamais
//   continuer à être exécuté à cause d'un cache non actualisé.
// - Les échecs sont non bloquants (liste vide), jamais de contenu journalisé.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import { normaliserContenuAgent } from './validation'
import type { ContenuAgent } from './types'

export interface AgentCharge {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: TacheIA
  confidentialiteMin: NiveauConfidentialite
  priorite: number
  version: number
  empreinte: string
  contenu: ContenuAgent
}

export interface ResultatChargementAgents {
  agents: AgentCharge[]
  erreur?: 'indisponible'
}

interface LigneAgentRow {
  id: string
  nom: string
  description: string | null
  domaine: string
  tache_gateway: string
  confidentialite_min: string
  priorite: number | null
  version_active: number | null
}

interface LigneVersionRow {
  agent_id: string
  version: number
  instructions: string | null
  format_restitution: string | null
  skills: unknown
  rag_actif: boolean | null
  outils_mcp: unknown
  empreinte: string | null
}

let generationCache = 0

/** Incrémente la génération locale (purge toute mémoïsation côté process). */
export function invaliderCacheAgents(): void {
  generationCache += 1
}

export function generationCacheAgents(): number {
  return generationCache
}

function tableauTexte(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.filter((v): v is string => typeof v === 'string') : []
}

function estNiveauConfidentialite(valeur: unknown): valeur is NiveauConfidentialite {
  return valeur === 'public' || valeur === 'interne' || valeur === 'confidentiel'
}

/** Charge les Agents `actif` et leur version `actif` depuis Supabase (fraîcheur garantie). */
export async function chargerAgentsActifs(
  admin: SupabaseClient | null | undefined,
): Promise<ResultatChargementAgents> {
  if (!admin) return { agents: [] }
  try {
    const { data: agentsData, error: agentsError } = await admin
      .from('ia_agents')
      .select('id, nom, description, domaine, tache_gateway, confidentialite_min, priorite, version_active')
      .eq('statut', 'actif')
    if (agentsError) return { agents: [], erreur: 'indisponible' }
    const lignes = (Array.isArray(agentsData) ? agentsData : []) as LigneAgentRow[]
    if (lignes.length === 0) return { agents: [] }

    const ids = lignes.map(a => a.id)
    const { data: versionsData, error: versionsError } = await admin
      .from('ia_agent_versions')
      .select('agent_id, version, instructions, format_restitution, skills, rag_actif, outils_mcp, empreinte')
      .in('agent_id', ids)
      .eq('statut', 'actif')
    if (versionsError) return { agents: [], erreur: 'indisponible' }

    const versionsParAgent = new Map<string, LigneVersionRow>()
    for (const row of (Array.isArray(versionsData) ? versionsData : []) as LigneVersionRow[]) {
      versionsParAgent.set(row.agent_id, row)
    }

    const agents: AgentCharge[] = []
    for (const agent of lignes) {
      const version = versionsParAgent.get(agent.id)
      if (!version) continue
      if (agent.version_active !== null && agent.version_active !== version.version) continue
      const contenu = normaliserContenuAgent({
        instructions: version.instructions ?? '',
        formatRestitution: version.format_restitution ?? '',
        skills: tableauTexte(version.skills),
        ragActif: version.rag_actif === true,
        outilsMcp: tableauTexte(version.outils_mcp),
      })
      agents.push({
        id: agent.id,
        nom: agent.nom,
        description: agent.description ?? '',
        domaine: agent.domaine,
        tacheGateway: agent.tache_gateway as TacheIA,
        confidentialiteMin: estNiveauConfidentialite(agent.confidentialite_min)
          ? agent.confidentialite_min
          : 'interne',
        priorite: typeof agent.priorite === 'number' ? agent.priorite : 0,
        version: version.version,
        empreinte: version.empreinte ?? '',
        contenu,
      })
    }
    return { agents }
  } catch {
    return { agents: [], erreur: 'indisponible' }
  }
}

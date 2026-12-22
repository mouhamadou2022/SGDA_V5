// app/api/ia/capacites/route.ts
// Lecture seule des capacités AERORISQ disponibles pour le rôle connecté :
// - agents existants du registre central et agents déclaratifs actifs ;
// - skills actifs configurés par l'administrateur ;
// - outils MCP en lecture seule autorisés pour ce rôle.
// Aucun secret, prompt ou contenu documentaire n'est exposé.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'
import { AGENT_REGISTRY } from '@/lib/ia/registry/agentCatalogue'
import { chargerAgentsActifs } from '@/lib/ia/agentsL2/storeServeur'
import { OUTILS_MCP } from '@/lib/ia/mcp/catalogue'
import { chargerEtatsOutilsMcp, type EtatOutilMcp } from '@/lib/ia/mcp/executeur'
import type { RoleMcp } from '@/lib/ia/mcp/types'
import { skillsRuntimeActives } from '@/lib/ia/skills/flag'
import { lireFlagsRuntimeIa } from '@/lib/ia/runtimeFlags'
import type { CapacitesDisponibles, CapaciteSkill } from '@/lib/ia/capacites/types'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ROLES_IA_ANACIM)
    if (!auth.ok) return auth.response

    const role = auth.ctx.role || ''
    const flags = await lireFlagsRuntimeIa(auth.admin)

    const agents = AGENT_REGISTRY.map(a => ({
      id: a.id,
      nom: a.nom,
      description: a.description,
      domaine: a.capacite,
      source: 'registre' as const,
    }))

    let agentsDeclaratifs: CapacitesDisponibles['agents'] = []
    let agentsDeclaratifsDisponibles = true
    try {
      const chargement = await chargerAgentsActifs(auth.admin)
      if (chargement.erreur) {
        agentsDeclaratifsDisponibles = false
      } else {
        agentsDeclaratifs = chargement.agents.map(a => ({
          id: a.id,
          nom: a.nom,
          description: a.description,
          domaine: a.domaine,
          source: 'declaratif' as const,
          version: a.version,
        }))
      }
    } catch {
      agentsDeclaratifsDisponibles = false
    }

    let skills: CapaciteSkill[] = []
    let skillsDisponibles = true
    try {
      const { data, error } = await auth.admin
        .from('ia_skills')
        .select('id, nom, description, domaine, version_active')
        .eq('statut', 'actif')
        .order('nom', { ascending: true })
      if (error) {
        skillsDisponibles = false
      } else {
        skills = (Array.isArray(data) ? data : []).map((row: any) => ({
          id: String(row.id),
          nom: String(row.nom ?? ''),
          description: String(row.description ?? ''),
          domaine: String(row.domaine ?? ''),
          version: row.version_active !== null && row.version_active !== undefined
            ? Number(row.version_active)
            : null,
        })).filter((s: CapaciteSkill) => s.id && s.nom)
      }
    } catch {
      skillsDisponibles = false
    }

    let etatsOutils = new Map<string, EtatOutilMcp>()
    let outilsDisponibles = true
    try {
      etatsOutils = await chargerEtatsOutilsMcp(auth.admin)
    } catch {
      outilsDisponibles = false
    }
    const outils = OUTILS_MCP
      .filter(def => (def.rolesMax as readonly string[]).includes(role))
      .map(def => {
        const etat = etatsOutils.get(def.nom)
        const autorise = !!etat
          && etat.actif
          && etat.rolesAutorises.includes(role as RoleMcp)
          && flags.mcp.actif
        return {
          nom: def.nom,
          titre: def.titre,
          description: def.description,
          actif: autorise,
          ecriture: false as const,
        }
      })

    const reponse: CapacitesDisponibles = {
      disponible: true,
      agents: [...agents, ...agentsDeclaratifs],
      agentsDeclaratifsDisponibles,
      skills,
      skillsDisponibles,
      skillsRuntimeActives: skillsRuntimeActives(),
      outils,
      outilsDisponibles,
      flags: {
        agents: flags.agents.actif,
        mcp: flags.mcp.actif,
      },
    }
    return NextResponse.json(reponse)
  } catch (error) {
    console.error('[ia/capacites] Erreur:', error instanceof Error ? error.message.slice(0, 160) : 'erreur')
    return NextResponse.json(
      { error: 'Impossible de chargement des capacités AERORISQ.' },
      { status: 500 },
    )
  }
}

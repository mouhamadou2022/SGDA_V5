// lib/ia/agentsL2/adminHttp.ts
// Réponses d'erreur uniformes pour les routes admin Agents (L2).
// 503 `AGENTS_DB_ABSENTE` si la migration 21 n'a pas été appliquée.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ErreurAgentsAdmin, estErreurTableAgentsAbsente } from './adminStore'
import { lireFlagsRuntimeIa } from '@/lib/ia/runtimeFlags'
import { skillsRuntimeActives } from '@/lib/ia/skills/flag'

export function repondreErreurAgents(error: unknown): NextResponse {
  if (error instanceof ErreurAgentsAdmin) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
      { status: error.status },
    )
  }
  if (estErreurTableAgentsAbsente(error)) {
    return NextResponse.json(
      {
        error: 'Tables Agents absentes : appliquez supabase/sql/21_aerorisq_agents_mcp.sql.',
        code: 'AGENTS_DB_ABSENTE',
      },
      { status: 503 },
    )
  }
  console.error('[agents-admin]', error instanceof Error ? error.message.slice(0, 200) : 'erreur')
  return NextResponse.json(
    { error: 'Opération Agents impossible pour le moment.', code: 'ERREUR_AGENTS' },
    { status: 500 },
  )
}

/**
 * État effectif des flags runtime pour les routes admin Agents :
 * surcharge Studio (app_settings) sinon variable d'environnement.
 */
export async function etatFlagsAgents(admin?: SupabaseClient | null): Promise<{
  agentsRuntimeActives: boolean
  mcpRuntimeActif: boolean
  skillsRuntimeActives: boolean
}> {
  const flags = await lireFlagsRuntimeIa(admin)
  return {
    agentsRuntimeActives: flags.agents.actif,
    mcpRuntimeActif: flags.mcp.actif,
    skillsRuntimeActives: skillsRuntimeActives(),
  }
}

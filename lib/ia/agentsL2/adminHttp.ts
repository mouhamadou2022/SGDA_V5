// lib/ia/agentsL2/adminHttp.ts
// Réponses d'erreur uniformes pour les routes admin Agents (L2).
// 503 `AGENTS_DB_ABSENTE` si la migration 21 n'a pas été appliquée.

import { NextResponse } from 'next/server'
import { ErreurAgentsAdmin, estErreurTableAgentsAbsente } from './adminStore'
import { agentsRuntimeActives, mcpRuntimeActif } from '@/lib/ia/mcp/flag'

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

export function etatFlagsAgents(): {
  agentsRuntimeActives: boolean
  mcpRuntimeActif: boolean
} {
  return {
    agentsRuntimeActives: agentsRuntimeActives(),
    mcpRuntimeActif: mcpRuntimeActif(),
  }
}

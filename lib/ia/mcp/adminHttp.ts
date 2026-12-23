// lib/ia/mcp/adminHttp.ts
// Réponses d'erreur uniformes pour les routes MCP (admin et serveur MCP).
// 503 `MCP_DB_ABSENTE` si la migration 21 n'a pas été appliquée.

import { NextResponse } from 'next/server'
import { ErreurMcp, estErreurTableMcpAbsente } from './executeur'

export function repondreErreurMcp(error: unknown): NextResponse {
  if (error instanceof ErreurMcp) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
      { status: error.status },
    )
  }
  if (estErreurTableMcpAbsente(error)) {
    return NextResponse.json(
      {
        error: 'Tables MCP absentes : appliquez supabase/sql/06_aerorisq_exploitant.sql.',
        code: 'MCP_DB_ABSENTE',
      },
      { status: 503 },
    )
  }
  console.error('[mcp]', error instanceof Error ? error.message.slice(0, 200) : 'erreur')
  return NextResponse.json(
    { error: 'Opération MCP impossible pour le moment.', code: 'ERREUR_MCP' },
    { status: 500 },
  )
}

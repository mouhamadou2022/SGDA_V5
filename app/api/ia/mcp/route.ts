// app/api/ia/mcp/route.ts
// Passerelle MCP JSON-RPC (L2) — LECTURE SEULE.
// Méthodes supportées : initialize, tools/list, tools/call.
//
// Sécurité : JWT Supabase obligatoire (requireAuth), contrôle de rôle et
// d'allowlist dans l'exécuteur MCP, flag IA_MCP_ENABLED exigé, audit
// `ia_mcp_audit` sans arguments ni résultat. Aucun outil n'écrit dans SGDA.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { ROLES_IA_ANACIM } from '@/lib/ia/roles'
import { definitionOutilMcp, estRoleMcp } from '@/lib/ia/mcp/catalogue'
import { chargerEtatsOutilsMcp, ErreurMcp, executerOutilMcp } from '@/lib/ia/mcp/executeur'
import { lireFlagsRuntimeIa } from '@/lib/ia/runtimeFlags'
import type { ReponseJsonRpc } from '@/lib/ia/mcp/types'

function repondre(r: ReponseJsonRpc, status = 200) {
  return NextResponse.json(r, { status })
}

function erreurJsonRpc(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): ReponseJsonRpc {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  }
}

function codeRpcDepuisMcp(erreur: ErreurMcp): number {
  if (erreur.code === 'OUTIL_INCONNU') return -32601
  if (erreur.code === 'ARGUMENTS_INVALIDES') return -32602
  if (erreur.code === 'MCP_FLAG_OFF' || erreur.code === 'OUTIL_INACTIF' || erreur.code === 'ROLE_NON_AUTORISE') {
    return -32001
  }
  return -32000
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, ROLES_IA_ANACIM)
  if (!auth.ok) return auth.response

  let corps: Record<string, unknown>
  try {
    corps = await request.json() as Record<string, unknown>
  } catch {
    return repondre(erreurJsonRpc(null, -32700, 'JSON invalide.'), 400)
  }
  if (!corps || typeof corps !== 'object' || Array.isArray(corps)) {
    return repondre(erreurJsonRpc(null, -32600, 'Requête JSON-RPC invalide.'), 400)
  }

  const idBrut = corps.id
  const id: string | number | null = typeof idBrut === 'string' || typeof idBrut === 'number'
    ? idBrut
    : null
  if (corps.jsonrpc !== '2.0' || typeof corps.method !== 'string') {
    return repondre(erreurJsonRpc(id, -32600, 'Requête JSON-RPC invalide.'), 400)
  }
  const methode = corps.method
  const params = (corps.params && typeof corps.params === 'object' && !Array.isArray(corps.params))
    ? corps.params as Record<string, unknown>
    : {}
  const acteur = { userId: auth.ctx.userId, role: auth.ctx.role }

  if (methode === 'initialize') {
    return repondre({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'aerorisq-sgda', version: 'L2' },
        capabilities: { tools: {} },
      },
    })
  }

  if (methode === 'tools/list') {
    const flagsRuntime = await lireFlagsRuntimeIa(auth.admin)
    if (!flagsRuntime.mcp.actif) {
      return repondre({ jsonrpc: '2.0', id, result: { tools: [] } })
    }
    try {
      const etats = await chargerEtatsOutilsMcp(auth.admin)
      const role = auth.ctx.role
      const tools = []
      if (estRoleMcp(role)) {
        for (const [nom, etat] of etats) {
          const definition = definitionOutilMcp(nom)
          if (!definition || !etat.actif) continue
          if (!definition.rolesMax.includes(role)) continue
          if (!etat.rolesAutorises.includes(role)) continue
          tools.push({
            name: definition.nom,
            title: definition.titre,
            description: definition.description,
            inputSchema: definition.schemaEntree,
          })
        }
      }
      return repondre({ jsonrpc: '2.0', id, result: { tools } })
    } catch (err) {
      if (err instanceof ErreurMcp) {
        return repondre(erreurJsonRpc(id, codeRpcDepuisMcp(err), err.message, { code: err.code }))
      }
      return repondre(erreurJsonRpc(id, -32000, 'Opération MCP impossible pour le moment.'))
    }
  }

  if (methode === 'tools/call') {
    const nom = typeof params.name === 'string' ? params.name.trim() : ''
    if (!nom) {
      return repondre(erreurJsonRpc(id, -32602, 'Paramètre name requis.'))
    }
    try {
      const resultat = await executerOutilMcp(
        { admin: auth.admin, acteur },
        nom,
        params.arguments ?? {},
      )
      return repondre({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(resultat ?? null) }],
          isError: false,
        },
      })
    } catch (err) {
      if (err instanceof ErreurMcp) {
        return repondre(erreurJsonRpc(id, codeRpcDepuisMcp(err), err.message, { code: err.code }))
      }
      console.error('[mcp] appel JSON-RPC en échec:', err instanceof Error ? err.message.slice(0, 160) : 'erreur')
      return repondre(erreurJsonRpc(id, -32000, 'Erreur d’exécution de l’outil MCP.'))
    }
  }

  return repondre(erreurJsonRpc(id, -32601, `Méthode inconnue : ${methode}.`))
}

export async function GET() {
  return NextResponse.json(
    { error: 'Utilisez POST pour le protocole MCP JSON-RPC.', code: 'METHODE_NON_SUPPORTEE' },
    { status: 405 },
  )
}

// lib/__tests__/aerorisqRuntimeFlags.test.ts
// Flags runtime IA (Agents & MCP) : résolution surcharge Studio / env,
// validation des patchs, écriture app_settings + audit, route admin GET/PATCH.

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    }),
  },
}))

jest.mock('../api/serverAuth', () => ({
  requireAuth: jest.fn(),
}))

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  CLE_FLAGS_RUNTIME_IA,
  ErreurFlagsRuntime,
  lireFlagsRuntimeIa,
  majFlagsRuntimeIa,
} from '../ia/runtimeFlags'
import { GET as getFlags, PATCH as patchFlags } from '../../app/api/ia/admin/runtime-flags/route'
import { requireAuth } from '../api/serverAuth'

const authMock = requireAuth as unknown as jest.Mock

interface AppSettingsRow {
  key: string
  value: unknown
  updated_at?: string | null
  updated_by?: string | null
}

function creerAdminFlags(options: {
  lectureErreur?: unknown
  ecritureErreur?: unknown
} = {}) {
  const settings = new Map<string, AppSettingsRow>()
  const audits: Array<Record<string, unknown>> = []

  function construireSelect(table: string) {
    if (table === 'app_settings') {
      let cle: string | null = null
      return {
        eq: (_colonne: string, valeur: string) => {
          cle = valeur
          return {
            maybeSingle: async () => {
              if (options.lectureErreur) return { data: null, error: options.lectureErreur }
              const ligne = cle ? settings.get(cle) ?? null : null
              return { data: ligne ? { ...ligne } : null, error: null }
            },
          }
        },
      }
    }
    throw new Error(`table inattendue: ${table}`)
  }

  const admin = {
    from(table: string) {
      return {
        select: (_colonnes?: string) => construireSelect(table),
        upsert: async (ligne: AppSettingsRow) => {
          if (options.ecritureErreur) return { error: options.ecritureErreur }
          settings.set(ligne.key, { ...ligne })
          return { error: null }
        },
        insert: async (ligne: Record<string, unknown>) => {
          if (table === 'audit_logs') audits.push(ligne)
          return { error: null }
        },
      }
    },
  }

  return { admin: admin as unknown as SupabaseClient, settings, audits }
}

const acteur = { userId: 'user-admin', role: 'admin', email: 'admin@anacim.sn' }

function requete(corps: Record<string, unknown> = {}) {
  return {
    json: async () => corps,
    headers: new Headers(),
  } as unknown as Request
}

beforeEach(() => {
  delete process.env.IA_AGENTS_ENABLED
  delete process.env.IA_MCP_ENABLED
  jest.clearAllMocks()
  authMock.mockResolvedValue({
    ok: true,
    admin: creerAdminFlags().admin,
    ctx: { userId: 'user-admin', role: 'admin', email: 'admin@anacim.sn' },
  })
})

afterEach(() => {
  delete process.env.IA_AGENTS_ENABLED
  delete process.env.IA_MCP_ENABLED
})

describe('runtimeFlags — résolution et persistance', () => {
  test('par défaut : flags désactivés depuis l’environnement, sans surcharge', async () => {
    const { admin } = creerAdminFlags()
    const flags = await lireFlagsRuntimeIa(admin, {})
    expect(flags).toEqual({
      agents: { actif: false, source: 'env', envActif: false },
      mcp: { actif: false, source: 'env', envActif: false },
      misAJour: null,
    })
  })

  test('la surcharge Studio prime sur la variable d’environnement', async () => {
    const { admin, settings } = creerAdminFlags()
    settings.set(CLE_FLAGS_RUNTIME_IA, {
      key: CLE_FLAGS_RUNTIME_IA,
      value: {
        agents: false,
        mcp: true,
        modifiePar: { par: 'admin@anacim.sn', role: 'admin' },
        modifieLe: '2026-12-21T08:00:00.000Z',
      },
    })
    const flags = await lireFlagsRuntimeIa(admin, {
      IA_AGENTS_ENABLED: 'true',
      IA_MCP_ENABLED: 'false',
    })
    expect(flags.agents).toEqual({ actif: false, source: 'studio', envActif: true })
    expect(flags.mcp).toEqual({ actif: true, source: 'studio', envActif: false })
    expect(flags.misAJour).toEqual({
      par: 'admin@anacim.sn',
      role: 'admin',
      le: '2026-12-21T08:00:00.000Z',
    })
  })

  test('valeur stockée invalide ou lecture impossible : repli fail-safe sur l’env', async () => {
    const { admin, settings } = creerAdminFlags()
    settings.set(CLE_FLAGS_RUNTIME_IA, {
      key: CLE_FLAGS_RUNTIME_IA,
      value: { agents: 'oui', mcp: 1 },
    })
    const invalide = await lireFlagsRuntimeIa(admin, { IA_MCP_ENABLED: 'true' })
    expect(invalide.agents).toEqual({ actif: false, source: 'env', envActif: false })
    expect(invalide.mcp).toEqual({ actif: true, source: 'env', envActif: true })

    const enErreur = creerAdminFlags({ lectureErreur: { message: 'boom' } })
    const repli = await lireFlagsRuntimeIa(enErreur.admin, { IA_AGENTS_ENABLED: '1' })
    expect(repli.agents).toEqual({ actif: true, source: 'env', envActif: true })
  })

  test('majFlagsRuntimeIa persiste la surcharge, fusionne les patchs partiels et audite sans contenu sensible', async () => {
    const { admin, settings, audits } = creerAdminFlags()
    const apresAgents = await majFlagsRuntimeIa(admin, acteur, { agents: true })
    expect(apresAgents.agents).toMatchObject({ actif: true, source: 'studio', envActif: false })
    expect(apresAgents.mcp).toMatchObject({ actif: false, source: 'env', envActif: false })
    expect(settings.get(CLE_FLAGS_RUNTIME_IA)?.value).toMatchObject({
      agents: true,
      modifiePar: { par: 'admin@anacim.sn', role: 'admin' },
    })

    const apresMcp = await majFlagsRuntimeIa(admin, acteur, { mcp: true })
    expect(apresMcp.agents).toMatchObject({ actif: true, source: 'studio' })
    expect(apresMcp.mcp).toMatchObject({ actif: true, source: 'studio' })

    expect(audits).toHaveLength(2)
    expect(audits[0]).toMatchObject({
      module: 'parametres',
      entite_type: 'ia_runtime_flags',
      entite_id: CLE_FLAGS_RUNTIME_IA,
      details: { agents: true },
    })
    expect(JSON.stringify(audits)).not.toMatch(/prompt|réponse|instructions/i)
  })

  test('null retire la surcharge et restaure la variable d’environnement', async () => {
    const { admin, settings } = creerAdminFlags()
    await majFlagsRuntimeIa(admin, acteur, { agents: false, mcp: false })
    expect(settings.get(CLE_FLAGS_RUNTIME_IA)?.value).toMatchObject({ agents: false, mcp: false })

    const flags = await majFlagsRuntimeIa(admin, acteur, { agents: null })
    expect(flags.agents).toMatchObject({ actif: false, source: 'env', envActif: false })
    expect(admin).toBeTruthy()
  })

  test('validation : corps invalide, clé inconnue, type erroné et base absente', async () => {
    const { admin } = creerAdminFlags()
    const cas: Array<[unknown, string]> = [
      [null, 'VALIDATION_ECHOUEE'],
      [[], 'VALIDATION_ECHOUEE'],
      [{}, 'VALIDATION_ECHOUEE'],
      [{ autre: true }, 'VALIDATION_ECHOUEE'],
      [{ agents: 'true' }, 'VALIDATION_ECHOUEE'],
      [{ mcp: 1 }, 'VALIDATION_ECHOUEE'],
    ]
    for (const [patch, code] of cas) {
      await expect(majFlagsRuntimeIa(admin, acteur, patch)).rejects.toMatchObject({
        name: 'ErreurFlagsRuntime',
        code,
        status: 422,
      })
    }
    await expect(majFlagsRuntimeIa(null as never, acteur, { agents: true })).rejects.toMatchObject({
      code: 'FLAGS_DB_INDISPONIBLE',
      status: 503,
    })

    const ecritureKo = creerAdminFlags({ ecritureErreur: { message: 'permission denied' } })
    await expect(majFlagsRuntimeIa(ecritureKo.admin, acteur, { agents: true })).rejects.toMatchObject({
      code: 'FLAGS_DB_INDISPONIBLE',
      status: 503,
    })
  })
})

describe('route /api/ia/admin/runtime-flags', () => {
  test('GET et PATCH exigent le rôle admin', async () => {
    const refus = { status: 403, body: { error: 'Rôle non autorisé' } }
    authMock.mockResolvedValueOnce({ ok: false, response: refus })
    expect(await getFlags(requete())).toBe(refus)
    expect(requireAuth).toHaveBeenLastCalledWith(expect.anything(), ['admin'])

    authMock.mockResolvedValueOnce({ ok: false, response: refus })
    expect(await patchFlags(requete({ agents: true }))).toBe(refus)
    expect(requireAuth).toHaveBeenLastCalledWith(expect.anything(), ['admin'])
  })

  test('GET expose les flags effectifs ; PATCH relaie et renvoie le nouvel état', async () => {
    const { admin } = creerAdminFlags()
    authMock.mockResolvedValue({ ok: true, admin, ctx: { userId: 'user-admin', role: 'admin', email: 'admin@anacim.sn' } })
    process.env.IA_MCP_ENABLED = 'true'

    const resGet = await getFlags(requete()) as any
    expect(resGet.status).toBe(200)
    expect(resGet.body.flags).toEqual({
      agents: { actif: false, source: 'env', envActif: false },
      mcp: { actif: true, source: 'env', envActif: true },
      misAJour: null,
    })

    const resPatch = await patchFlags(requete({ agents: true })) as any
    expect(resPatch.status).toBe(200)
    expect(resPatch.body.flags.agents).toMatchObject({ actif: true, source: 'studio', envActif: false })
    expect(resPatch.body.flags.mcp).toMatchObject({ actif: true, source: 'env', envActif: true })
  })

  test('mappe 422 (validation) et 503 (base indisponible) sans fuite', async () => {
    const res422 = await patchFlags(requete({ inconnu: true })) as any
    expect(res422.status).toBe(422)
    expect(res422.body.code).toBe('VALIDATION_ECHOUEE')

    const { admin } = creerAdminFlags({ ecritureErreur: { message: 'db down' } })
    authMock.mockResolvedValueOnce({ ok: true, admin, ctx: { userId: 'user-admin', role: 'admin', email: 'admin@anacim.sn' } })
    const res503 = await patchFlags(requete({ agents: true })) as any
    expect(res503.status).toBe(503)
    expect(res503.body.code).toBe('FLAGS_DB_INDISPONIBLE')
    expect(new ErreurFlagsRuntime('X', 500, 'x')).toBeInstanceOf(Error)
  })
})

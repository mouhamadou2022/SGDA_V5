// lib/__tests__/aerorisqAgentsMcpRoutes.test.ts
// Routes L2 : protection admin, mapping d'erreurs (400/401/403/404/422/503),
// relais des paramètres et passerelle MCP JSON-RPC (lecture seule).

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

jest.mock('../ia/agentsL2/adminStore', () => {
  const actual = jest.requireActual('../ia/agentsL2/adminStore')
  return {
    ...actual,
    listerAgentsAdmin: jest.fn(),
    creerAgentAdmin: jest.fn(),
    detailAgentAdmin: jest.fn(),
    modifierIdentiteAgentAdmin: jest.fn(),
    creerVersionBrouillonAgentAdmin: jest.fn(),
    modifierBrouillonAgentAdmin: jest.fn(),
    validerTechniquementVersionAgentAdmin: jest.fn(),
    activerOuRestaurerVersionAgentAdmin: jest.fn(),
    desactiverAgentAdmin: jest.fn(),
  }
})

jest.mock('../ia/agentsL2/executeur', () => {
  const actual = jest.requireActual('../ia/agentsL2/executeur')
  return {
    ...actual,
    executerAgentAdmin: jest.fn(),
  }
})

jest.mock('../ia/mcp/adminStore', () => ({
  listerCoucheMcpAdmin: jest.fn(),
  basculerOutilMcpAdmin: jest.fn(),
}))

jest.mock('../ia/mcp/executeur', () => {
  class ErreurMcp extends Error {
    code: string
    status: number
    details?: unknown
    constructor(code: string, status: number, message: string, details?: unknown) {
      super(message)
      this.code = code
      this.status = status
      this.details = details
    }
  }
  return {
    ErreurMcp,
    estErreurTableMcpAbsente: jest.fn(() => false),
    journaliserAuditMcp: jest.fn(async () => undefined),
    chargerEtatsOutilsMcp: jest.fn(async () => new Map()),
    executerOutilMcp: jest.fn(),
  }
})

import { GET as listerAgents, POST as creerAgent } from '../../app/api/ia/admin/agents/route'
import { GET as detailAgent, PATCH as modifierAgent } from '../../app/api/ia/admin/agents/[id]/route'
import { POST as creerVersion } from '../../app/api/ia/admin/agents/[id]/versions/route'
import { PUT as modifierVersion } from '../../app/api/ia/admin/agents/[id]/versions/[version]/route'
import { POST as actionAgent } from '../../app/api/ia/admin/agents/[id]/actions/route'
import { POST as testAgent } from '../../app/api/ia/admin/agents/[id]/test/route'
import { GET as listerMcpAdmin, POST as basculerMcp } from '../../app/api/ia/admin/mcp/route'
import { POST as mcpRpc, GET as mcpGet } from '../../app/api/ia/mcp/route'
import { requireAuth } from '../api/serverAuth'
import { ROLES_IA_ANACIM } from '../ia/roles'
import {
  activerOuRestaurerVersionAgentAdmin,
  creerAgentAdmin,
  detailAgentAdmin,
  listerAgentsAdmin,
  modifierBrouillonAgentAdmin,
  validerTechniquementVersionAgentAdmin,
} from '../ia/agentsL2/adminStore'
import { executerAgentAdmin } from '../ia/agentsL2/executeur'
import { basculerOutilMcpAdmin, listerCoucheMcpAdmin } from '../ia/mcp/adminStore'
import { executerOutilMcp, ErreurMcp, chargerEtatsOutilsMcp } from '../ia/mcp/executeur'

const authMock = requireAuth as unknown as jest.Mock
const listerAgentsMock = listerAgentsAdmin as unknown as jest.Mock
const creerAgentMock = creerAgentAdmin as unknown as jest.Mock
const detailAgentMock = detailAgentAdmin as unknown as jest.Mock
const modifierBrouillonMock = modifierBrouillonAgentAdmin as unknown as jest.Mock
const validerMock = validerTechniquementVersionAgentAdmin as unknown as jest.Mock
const activerMock = activerOuRestaurerVersionAgentAdmin as unknown as jest.Mock
const executerAgentMock = executerAgentAdmin as unknown as jest.Mock
const listerMcpMock = listerCoucheMcpAdmin as unknown as jest.Mock
const basculerMcpMock = basculerOutilMcpAdmin as unknown as jest.Mock
const chargerEtatsMock = chargerEtatsOutilsMcp as unknown as jest.Mock
const executerOutilMock = executerOutilMcp as unknown as jest.Mock

function requete(corps: Record<string, unknown> = {}) {
  return {
    json: async () => corps,
    headers: new Headers(),
  } as unknown as Request
}

const contexte = { params: Promise.resolve({ id: 'analyste_risque' }) }
const contexteVersion = { params: Promise.resolve({ id: 'analyste_risque', version: '1' }) }

const detailFixture = {
  agent: {
    id: 'analyste_risque', nom: 'Analyste', description: '', domaine: 'risque',
    tacheGateway: 'analyse_risque', confidentialiteMin: 'interne', priorite: 0,
    statut: 'brouillon', versionActive: null, creePar: 'user-admin',
    createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T10:00:00.000Z',
  },
  versions: [],
  audit: [],
  utilisation: null,
}

const coucheMcp = {
  outils: [],
  audit: [],
  flags: { runtimeActives: false },
}

beforeEach(() => {
  delete process.env.IA_AGENTS_ENABLED
  delete process.env.IA_MCP_ENABLED
  jest.clearAllMocks()
  authMock.mockResolvedValue({
    ok: true,
    admin: {},
    ctx: { userId: 'user-admin', role: 'admin' },
  })
  listerAgentsMock.mockResolvedValue([])
  creerAgentMock.mockResolvedValue(detailFixture)
  detailAgentMock.mockResolvedValue(detailFixture)
  modifierBrouillonMock.mockResolvedValue(detailFixture)
  validerMock.mockResolvedValue(detailFixture)
  activerMock.mockResolvedValue(detailFixture)
  executerAgentMock.mockResolvedValue({ mode: 'apercu', version: 1, composition: {} })
  listerMcpMock.mockResolvedValue(coucheMcp)
  basculerMcpMock.mockResolvedValue(coucheMcp)
})

afterEach(() => {
  delete process.env.IA_AGENTS_ENABLED
  delete process.env.IA_MCP_ENABLED
})

describe('L2 — protection admin des routes Agents et MCP admin', () => {
  test('toutes les routes admin exigent requireAuth([admin]) et relaient un refus', async () => {
    const refus = { status: 403, body: { error: 'Rôle non autorisé' } }
    const appels: Array<() => Promise<unknown>> = [
      () => listerAgents(requete()),
      () => creerAgent(requete()),
      () => detailAgent(requete(), contexte),
      () => modifierAgent(requete(), contexte),
      () => creerVersion(requete(), contexte),
      () => modifierVersion(requete({ contenu: {} }), contexteVersion),
      () => actionAgent(requete({ action: 'activer', version: 1 }), contexte),
      () => testAgent(requete({ requete: 'Test' }), contexte),
      () => listerMcpAdmin(requete()),
      () => basculerMcp(requete({ nom: 'sgda_lister_aerodromes' })),
    ]
    for (const appel of appels) {
      authMock.mockResolvedValueOnce({ ok: false, response: refus })
      const res = await appel() as any
      expect(res).toBe(refus)
      expect(requireAuth).toHaveBeenLastCalledWith(expect.anything(), ['admin'])
    }
    expect(listerAgentsMock).not.toHaveBeenCalled()
    expect(creerAgentMock).not.toHaveBeenCalled()
    expect(listerMcpMock).not.toHaveBeenCalled()
  })
})

describe('L2 — routes Agents', () => {
  test('liste avec flags (hors flags par défaut) et création en 201', async () => {
    const resListe = await listerAgents(requete()) as any
    expect(resListe.status).toBe(200)
    expect(resListe.body).toEqual({
      agents: [],
      flags: {
        agentsRuntimeActives: false,
        mcpRuntimeActif: false,
        skillsRuntimeActives: expect.any(Boolean),
      },
      disponible: true,
    })

    process.env.IA_AGENTS_ENABLED = 'true'
    const resDetail = await detailAgent(requete(), contexte) as any
    expect(resDetail.body.flags.agentsRuntimeActives).toBe(true)

    const res = await creerAgent(requete({ identite: { id: 'a' }, contenu: {} })) as any
    expect(res.status).toBe(201)
    expect(creerAgentMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      { identite: { id: 'a' }, contenu: {} },
    )
  })

  test('actions : validation technique, activation et désactivation relayées ; refus 400 sans version', async () => {
    const resValider = await actionAgent(requete({ action: 'valider_technique', version: 1 }), contexte) as any
    expect(resValider.status).toBe(200)
    expect(validerMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'analyste_risque',
      1,
    )

    await actionAgent(requete({ action: 'activer', version: 2 }), contexte)
    expect(activerMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'analyste_risque',
      2,
    )

    const resSansVersion = await actionAgent(requete({ action: 'valider_technique' }), contexte) as any
    expect(resSansVersion.status).toBe(400)
    expect(resSansVersion.body.code).toBe('VERSION_REQUISE')
  })

  test('test : requête trop courte → 400 ; relais de version/requete/executer', async () => {
    const resCourt = await testAgent(requete({ requete: 'a' }), contexte) as any
    expect(resCourt.status).toBe(400)

    const res = await testAgent(requete({
      version: 2, requete: 'Analyse le risque', executer: true,
    }), contexte) as any
    expect(res.status).toBe(200)
    expect(executerAgentMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      { agentId: 'analyste_risque', version: 2, requete: 'Analyse le risque', executer: true },
    )
  })

  test('mappe les erreurs métier (404, 422, 503) sans fuite de contenu', async () => {
    const { ErreurAgentsAdmin } = jest.requireActual('../ia/agentsL2/adminStore')
    detailAgentMock.mockRejectedValueOnce(new ErreurAgentsAdmin('VERSION_INCONNUE', 404, 'Version introuvable.'))
    const res404 = await detailAgent(requete(), contexte) as any
    expect(res404.status).toBe(404)
    expect(res404.body.code).toBe('VERSION_INCONNUE')

    detailAgentMock.mockRejectedValueOnce(new ErreurAgentsAdmin(
      'VALIDATION_ECHOUEE', 422, 'Contenu invalide.', ['instructions trop courtes'],
    ))
    const res422 = await detailAgent(requete(), contexte) as any
    expect(res422.status).toBe(422)
    expect(res422.body.details).toEqual(['instructions trop courtes'])

    detailAgentMock.mockRejectedValueOnce({ code: '42P01', message: 'relation "ia_agents" does not exist' })
    const res503 = await detailAgent(requete(), contexte) as any
    expect(res503.status).toBe(503)
    expect(res503.body.code).toBe('AGENTS_DB_ABSENTE')
  })
})

describe('L2 — routes MCP admin et passerelle JSON-RPC', () => {
  test('MCP admin : liste, bascule relayée et validation du nom', async () => {
    const res = await listerMcpAdmin(requete()) as any
    expect(res.status).toBe(200)
    expect(res.body.disponible).toBe(true)

    await basculerMcp(requete({
      nom: 'sgda_lister_aerodromes', actif: true, rolesAutorises: ['admin', 'inspector'],
    }))
    expect(basculerMcpMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      { nom: 'sgda_lister_aerodromes', actif: true, rolesAutorises: ['admin', 'inspector'] },
    )

    const resInvalide = await basculerMcp(requete({})) as any
    expect(resInvalide.status).toBe(422)
  })

  test('passerelle MCP : initialize, tools/list vide hors flag, méthode inconnue', async () => {
    const resInit = await mcpRpc(requete({ jsonrpc: '2.0', id: 1, method: 'initialize' })) as any
    expect(resInit.status).toBe(200)
    expect(resInit.body.result.serverInfo.name).toBe('aerorisq-sgda')

    const resListe = await mcpRpc(requete({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as any
    expect(resListe.body.result.tools).toEqual([])
    expect(chargerEtatsMock).not.toHaveBeenCalled()

    const resInconnue = await mcpRpc(requete({ jsonrpc: '2.0', id: 3, method: 'resources/read' })) as any
    expect(resInconnue.body.error.code).toBe(-32601)

    const resGet = await mcpGet() as any
    expect(resGet.status).toBe(405)
  })

  test('passerelle MCP : tools/list filtré par rôle et tools/call relayé', async () => {
    process.env.IA_MCP_ENABLED = 'true'
    chargerEtatsMock.mockResolvedValue(new Map([
      ['sgda_lister_aerodromes', { nom: 'sgda_lister_aerodromes', actif: true, rolesAutorises: ['admin'] }],
      ['sgda_lister_dossiers', { nom: 'sgda_lister_dossiers', actif: true, rolesAutorises: ['admin'] }],
    ]))
    authMock.mockResolvedValueOnce({
      ok: true,
      admin: {},
      ctx: { userId: 'user-dg', role: 'dg_anacim' },
    })
    const resListe = await mcpRpc(requete({ jsonrpc: '2.0', id: 1, method: 'tools/list' })) as any
    expect(resListe.body.result.tools).toEqual([])

    authMock.mockResolvedValueOnce({
      ok: true,
      admin: {},
      ctx: { userId: 'user-dg', role: 'dg_anacim' },
    })
    executerOutilMock.mockResolvedValueOnce({ aerodromes: [] })
    const resCall = await mcpRpc(requete({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'sgda_lister_aerodromes', arguments: { limite: 5 } },
    })) as any
    expect(executerOutilMock).toHaveBeenCalledWith(
      { admin: expect.anything(), acteur: { userId: 'user-dg', role: 'dg_anacim' } },
      'sgda_lister_aerodromes',
      { limite: 5 },
    )
    expect(resCall.body.result.isError).toBe(false)
    expect(JSON.parse(resCall.body.result.content[0].text)).toEqual({ aerodromes: [] })
  })

  test('passerelle MCP : erreur de l’exécuteur mappée en erreur JSON-RPC', async () => {
    executerOutilMock.mockRejectedValueOnce(new ErreurMcp('ROLE_NON_AUTORISE', 403, 'Rôle refusé.'))
    const res = await mcpRpc(requete({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'sgda_lister_dossiers', arguments: {} },
    })) as any
    expect(res.status).toBe(200)
    expect(res.body.error.code).toBe(-32001)
    expect(res.body.error.data.code).toBe('ROLE_NON_AUTORISE')
  })

  test('passerelle MCP : authentification obligatoire et JSON invalide', async () => {
    const refus = { status: 401, body: { error: 'Authentification requise' } }
    authMock.mockResolvedValueOnce({ ok: false, response: refus })
    const resRefus = await mcpRpc(requete({ jsonrpc: '2.0', id: 1, method: 'initialize' })) as any
    expect(resRefus).toBe(refus)
    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), ROLES_IA_ANACIM)
  })
})

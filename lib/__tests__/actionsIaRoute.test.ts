// lib/__tests__/actionsIaRoute.test.ts
// Route /api/ia/actions (Phase 2) : auth, garde d'action, décision JSON
// validée par le Gateway, normalisation du site, gestion d'erreurs.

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

jest.mock('../ia/gateway', () => {
  const actual = jest.requireActual('../ia/gateway')
  return {
    ...actual,
    executerTacheIA: jest.fn(),
  }
})

import { POST } from '../../app/api/ia/actions/route'
import { requireAuth } from '../api/serverAuth'
import { executerTacheIA } from '../ia/gateway'

const authMock = requireAuth as unknown as jest.Mock
const gatewayMock = executerTacheIA as unknown as jest.Mock

const SITES = [
  { code_oaci: 'GOTT', nom: 'Aéroport de Tambacounda', region: 'Tambacounda' },
  { code_oaci: 'GOBD', nom: 'Aérodrome International Blaise DIAGNE (AIBD)', region: 'Dakar' },
]

function adminFake() {
  const limit = jest.fn(async () => ({ data: SITES, error: null }))
  const is = jest.fn(() => ({ limit }))
  const select = jest.fn(() => ({ is }))
  const from = jest.fn(() => ({ select }))
  return { from }
}

function authOk(role = 'inspector') {
  return {
    ok: true,
    ctx: { authId: 'auth-1', userId: 'user-1', email: 'inspecteur@anacim.sn', role, aerodromeId: null },
    admin: adminFake(),
  }
}

function requete(body: unknown) {
  return {
    json: async () => body,
    signal: new AbortController().signal,
  } as unknown as Request
}

describe('POST /api/ia/actions', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('refuse un rôle non autorisé (dg_anacim) et exige admin/inspector', async () => {
    authMock.mockResolvedValue({
      ok: false,
      response: { body: { error: 'Rôle non autorisé' }, status: 403 },
    })
    const res: any = await POST(requete({ question: 'Crée un écart critique à GOTT' }))
    expect(res.status).toBe(403)
    expect(authMock).toHaveBeenCalledWith(expect.anything(), ['admin', 'inspector'])
    expect(gatewayMock).not.toHaveBeenCalled()
  })

  test('400 si la question manque ; 422 si ce n’est pas une action outil', async () => {
    authMock.mockResolvedValue(authOk())
    const resVide: any = await POST(requete({ question: '   ' }))
    expect(resVide.status).toBe(400)
    expect(resVide.body.code).toBe('QUESTION_MANQUANTE')

    const resLecture: any = await POST(requete({ question: 'Quels sont les aérodromes à risque élevé ?' }))
    expect(resLecture.status).toBe(422)
    expect(resLecture.body.code).toBe('PAS_UNE_ACTION')
    expect(gatewayMock).not.toHaveBeenCalled()
  })

  test('200 : décision JSON du modèle validée, site résolu en code OACI, rôle/user transmis au Gateway', async () => {
    authMock.mockResolvedValue(authOk('inspector'))
    gatewayMock.mockResolvedValue({
      content: JSON.stringify({
        outil: 'proposer_surveillance',
        parametres: { site: 'Tambacounda', type: 'periodique', date_debut: '2026-12-30', motif: 'Surveillance annuelle' },
        message: 'Je propose une surveillance périodique à GOTT le 30 décembre 2026.',
        justification: 'Surveillance annuelle du site',
      }),
      provider: 'groq_0',
      model: 'qwen/qwen3.8-27b',
      local: false,
      dureeMs: 512,
    })

    const res: any = await POST(requete({
      question: 'Planifie une surveillance périodique à Tambacounda le 30 décembre 2026',
      historique: [
        { role: 'user', content: 'Bonjour' },
        { role: 'assistant', content: 'Bonjour, comment puis-je vous aider ?' },
      ],
      contexte: 'Préparation du programme annuel',
    }))

    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    expect(res.body.decision).toMatchObject({
      outil: 'proposer_surveillance',
      parametres: { site: 'GOTT', type: 'periodique', date_debut: '2026-12-30' },
    })
    expect(res.body.fournisseur).toBe('groq_0')
    expect(gatewayMock).toHaveBeenCalledTimes(1)
    const [tache, requeteGateway, contexteGateway] = gatewayMock.mock.calls[0]
    expect(tache).toBe('chat_interne')
    expect(requeteGateway.response_format).toEqual({ type: 'json_object' })
    const system = requeteGateway.messages[0].content
    expect(system).toContain('proposer_surveillance')
    expect(system).toContain('GOTT — Aéroport de Tambacounda')
    const dernier = requeteGateway.messages[requeteGateway.messages.length - 1].content
    expect(dernier).toContain('DEMANDE DE L')
    expect(dernier).toContain('Préparation du programme annuel')
    expect(contexteGateway.userId).toBe('user-1')
    expect(contexteGateway.userRole).toBe('inspector')
    expect(contexteGateway.metadata).toMatchObject({ processus: 'decision_action' })
  })

  test('200 : « aucune » avec demande de précision (aucun outil choisi)', async () => {
    authMock.mockResolvedValue(authOk())
    gatewayMock.mockResolvedValue({
      content: JSON.stringify({
        outil: 'aucune',
        parametres: {},
        message: 'Précisez le site concerné et la date souhaitée.',
      }),
      provider: 'groq_0',
      model: 'qwen/qwen3.8-27b',
      local: false,
      dureeMs: 400,
    })
    const res: any = await POST(requete({ question: 'Planifie une surveillance' }))
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    expect(res.body.decision.outil).toBe('aucune')
    expect(res.body.decision.message).toContain('Précisez')
  })

  test('502 : réponse modèle non JSON exploitable ou décision invalide', async () => {
    authMock.mockResolvedValue(authOk())
    gatewayMock.mockResolvedValue({
      content: 'Je ne peux pas produire de JSON',
      provider: 'groq_0',
      model: 'm',
      local: false,
      dureeMs: 100,
    })
    const res: any = await POST(requete({ question: 'Crée un écart critique à GOTT' }))
    expect(res.status).toBe(502)
    expect(res.body.code).toBe('DECISION_ILLISIBLE')

    gatewayMock.mockResolvedValue({
      content: JSON.stringify({ outil: 'creer_ecart', parametres: { site: 'GOTT' } }),
      provider: 'groq_0',
      model: 'm',
      local: false,
      dureeMs: 100,
    })
    const res2: any = await POST(requete({ question: 'Crée un écart critique à GOTT' }))
    expect(res2.status).toBe(502)
    expect(res2.body.code).toBe('PARAMETRES_MANQUANTS')
  })

  test('502 : Gateway indisponible', async () => {
    authMock.mockResolvedValue(authOk())
    gatewayMock.mockRejectedValue(new Error('ALL_PROVIDERS_FAILED'))
    const res: any = await POST(requete({ question: 'Génère le rapport PDF de GOTT' }))
    expect(res.status).toBe(502)
    expect(res.body.ok).toBe(false)
  })

  test('état invalide : 400', async () => {
    authMock.mockResolvedValue(authOk())
    const req = { json: async () => { throw new Error('bad json') }, signal: new AbortController().signal } as unknown as Request
    const res: any = await POST(req)
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('JSON_INVALIDE')
  })
})

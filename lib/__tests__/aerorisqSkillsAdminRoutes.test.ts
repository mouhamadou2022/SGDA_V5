// lib/__tests__/aerorisqSkillsAdminRoutes.test.ts
// Route de test mono-cas du Studio Skills : aperçu hors flag, exécution LLM
// sous flag via l'AI Gateway, métadonnées minimales et filtrage des documents.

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

jest.mock('../ia/gateway', () => ({
  executerTacheIA: jest.fn(),
  GatewayIABloqueeError: class GatewayIABloqueeError extends Error {
    code: string
    constructor(code: string, message: string) {
      super(message)
      this.code = code
    }
  },
}))

jest.mock('../ia/skills/storeServeur', () => ({
  chargerConfidentialiteDocuments: jest.fn(async () => new Map()),
  chargerSkillsActifs: jest.fn(async () => ({ skills: [] })),
  invaliderCacheSkills: jest.fn(),
  generationCacheSkills: jest.fn(() => 0),
}))

jest.mock('../ia/skills/adminStore', () => {
  const actual = jest.requireActual('../ia/skills/adminStore')
  return {
    ...actual,
    detailSkillAdmin: jest.fn(),
    listerSkillsAdmin: jest.fn(),
    tracerTestSkillAdmin: jest.fn(async () => undefined),
  }
})

import { GET as listerSkillsRoute } from '../../app/api/ia/admin/skills/route'
import { POST } from '../../app/api/ia/admin/skills/[id]/test/route'
import { requireAuth } from '../api/serverAuth'
import { executerTacheIA } from '../ia/gateway'
import { chargerConfidentialiteDocuments } from '../ia/skills/storeServeur'
import { detailSkillAdmin, listerSkillsAdmin, tracerTestSkillAdmin } from '../ia/skills/adminStore'
import type { ContenuSkill, VersionSkill } from '../ia/skills/types'

const authMock = requireAuth as unknown as jest.Mock
const gatewayMock = executerTacheIA as unknown as jest.Mock
const detailMock = detailSkillAdmin as unknown as jest.Mock
const listeMock = listerSkillsAdmin as unknown as jest.Mock
const docsMock = chargerConfidentialiteDocuments as unknown as jest.Mock
const tracerMock = tracerTestSkillAdmin as unknown as jest.Mock

const contenu: ContenuSkill = {
  instructions: 'Analyse la conformité à partir des sources fournies sans inventer de référence.',
  methodologie: [
    { ordre: 1, libelle: 'Cadrer', consigne: 'Identifier le périmètre exact et les exigences.' },
    { ordre: 2, libelle: 'Analyser', consigne: 'Comparer les preuves aux exigences applicables.' },
  ],
  referencesReglementaires: ['RAS 14'],
  reglesDecision: [{ condition: 'preuve absente', action: 'classer non évaluable' }],
  formatRestitution: '## Synthèse\n- Constats\n## Réserves\n- ...',
  declencheurs: ['analyse de conformité', 'annexe 14'],
  documentsMethodologiques: [
    { type: 'kit_document', documentId: 'doc-public', titre: 'Guide public' },
    { type: 'kit_document', documentId: 'doc-confidentiel', titre: 'Doc sensible' },
  ],
}

function versionFixture(overrides: Partial<VersionSkill> = {}): VersionSkill {
  return {
    id: 'version-1',
    skillId: 'skill_a',
    version: 1,
    statut: 'brouillon',
    empreinte: 'empreinte-v1',
    creePar: 'user-admin',
    validePar: null,
    valideLe: null,
    methodologieValideePar: null,
    methodologieValideeLe: null,
    methodologieRevueStatut: 'non_revue',
    methodologieRevueCommentaire: null,
    referencesVerifieesPar: null,
    referencesVerifieesLe: null,
    referencesRevueStatut: 'non_revue',
    referencesRevueCommentaire: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...contenu,
    ...overrides,
  }
}

function detailFixture(overrides: { confidentialiteMin?: 'public' | 'interne' | 'confidentiel' } = {}) {
  return {
    skill: {
      id: 'skill_a',
      nom: 'Analyse de conformité',
      description: '',
      domaine: 'aga',
      tacheGateway: 'analyse_risque',
      confidentialiteMin: overrides.confidentialiteMin ?? 'interne',
      priorite: 10,
      statut: 'brouillon' as const,
      versionActive: null,
      creePar: 'user-admin',
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    },
    versions: [versionFixture()],
    audit: [],
    utilisation: null,
  }
}

function requete(corps: Record<string, unknown>) {
  return {
    json: async () => corps,
    headers: new Headers(),
  } as unknown as Request
}

const contexte = { params: Promise.resolve({ id: 'skill_a' }) }

beforeEach(() => {
  delete process.env.IA_SKILLS_ENABLED
  jest.clearAllMocks()
  authMock.mockResolvedValue({
    ok: true,
    admin: {},
    ctx: { userId: 'user-admin', role: 'admin' },
  })
  detailMock.mockResolvedValue(detailFixture())
  docsMock.mockResolvedValue(new Map([
    ['doc-public', 'public'],
    ['doc-confidentiel', 'confidentiel'],
  ]))
})

afterEach(() => {
  delete process.env.IA_SKILLS_ENABLED
})

describe('Studio Skills — test mono-cas', () => {
  test('aperçu disponible hors flag, avec filtrage des documents confidentiels', async () => {
    const res = await POST(requete({
      version: 1,
      requete: 'Analyse la conformité sur le balisage',
      executer: false,
    }), contexte) as any
    expect(res.status).toBe(200)
    expect(res.body.mode).toBe('apercu')
    expect(res.body.prompt).toContain('COMPÉTENCES AERORISQ MOBILISÉES')
    expect(res.body.prompt).toContain('Guide public')
    expect(res.body.prompt).not.toContain('Doc sensible')
    expect(res.body.avertissements.join(' ')).toContain('retirée')
    expect(res.body.flags.runtimeActives).toBe(false)
    expect(gatewayMock).not.toHaveBeenCalled()
  })

  test('exécution LLM refusée hors flag (aperçu seul)', async () => {
    const res = await POST(requete({
      version: 1,
      requete: 'Analyse la conformité sur le balisage',
      executer: true,
    }), contexte) as any
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('SKILLS_FLAG_OFF')
    expect(gatewayMock).not.toHaveBeenCalled()
  })

  test('exécution sous flag : AI Gateway + métadonnées minimales test_admin', async () => {
    process.env.IA_SKILLS_ENABLED = 'true'
    gatewayMock.mockResolvedValue({
      content: 'Réponse de test.',
      provider: 'ollama',
      model: 'mistral',
      local: true,
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    })
    const res = await POST(requete({
      version: 1,
      requete: 'Analyse la conformité sur le balisage',
      executer: true,
    }), contexte) as any
    expect(res.status).toBe(200)
    expect(res.body.mode).toBe('execution')
    expect(res.body.reponse).toBe('Réponse de test.')
    expect(gatewayMock).toHaveBeenCalledTimes(1)
    const [tache, appel, options] = gatewayMock.mock.calls[0]
    expect(tache).toBe('analyse_risque')
    expect(appel.messages[0].role).toBe('system')
    expect(appel.messages[0].content).toContain('COMPÉTENCES AERORISQ MOBILISÉES')
    expect(options.metadata).toEqual({
      skills: [{ id: 'skill_a', version: 1, empreinte: 'empreinte-v1' }],
      skills_mode: 'test_admin',
    })
    expect(JSON.stringify(options.metadata)).not.toContain('Cadrer')
    expect(JSON.stringify(options.metadata)).not.toContain('Réponse de test')
    expect(tracerMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'user-admin', role: 'admin' }),
      'skill_a',
      1,
      expect.objectContaining({ statut: 'succes', version: 1 }),
    )
    expect(JSON.stringify(tracerMock.mock.calls[0][4])).not.toContain('Cadrer')
  })

  test('refuse un plancher de confidentialité incompatible avec la tâche', async () => {
    detailMock.mockResolvedValue(detailFixture({ confidentialiteMin: 'confidentiel' }))
    const res = await POST(requete({
      version: 1,
      requete: 'Analyse la conformité',
      executer: false,
    }), contexte) as any
    expect(res.status).toBe(422)
    expect(res.body.code).toBe('CONFIDENTIALITE_INCOMPATIBLE')
  })

  test('propage SKILLS_DB_ABSENTE en 503', async () => {
    const { ErreurSkillsAdmin } = jest.requireActual('../ia/skills/adminStore')
    detailMock.mockRejectedValue(new ErreurSkillsAdmin('SKILLS_DB_ABSENTE', 503, 'Tables absentes'))
    const res = await POST(requete({
      version: 1,
      requete: 'Analyse la conformité',
      executer: false,
    }), contexte) as any
    expect(res.status).toBe(503)
    expect(res.body.code).toBe('SKILLS_DB_ABSENTE')
  })

  test('refuse une demande trop courte', async () => {
    const res = await POST(requete({ requete: 'a', executer: false }), contexte) as any
    expect(res.status).toBe(400)
    expect(gatewayMock).not.toHaveBeenCalled()
  })
})

describe('Studio Skills — protection admin des routes', () => {
  test('la liste exige requireAuth([admin]) et relaie un refus 401/403', async () => {
    const refus = { status: 403, body: { error: 'Réservé aux administrateurs' } }
    authMock.mockResolvedValueOnce({ ok: false, response: refus })
    const res = await listerSkillsRoute(requete({})) as any
    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), ['admin'])
    expect(res).toBe(refus)
    expect(listeMock).not.toHaveBeenCalled()
  })

  test('le test mono-cas exige requireAuth([admin]) avant toute lecture', async () => {
    const refus = { status: 401, body: { error: 'Non authentifié' } }
    authMock.mockResolvedValueOnce({ ok: false, response: refus })
    const res = await POST(requete({ requete: 'Analyse', executer: false }), contexte) as any
    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), ['admin'])
    expect(res).toBe(refus)
    expect(detailMock).not.toHaveBeenCalled()
  })

  test('un admin authentifié obtient la liste et l’état des flags', async () => {
    listeMock.mockResolvedValueOnce([])
    const res = await listerSkillsRoute(requete({})) as any
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      skills: [],
      disponible: true,
      flags: { runtimeActives: false, validationDuale: false },
    })
  })
})

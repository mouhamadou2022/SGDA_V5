// lib/__tests__/aerorisqSkillsEvalRoutes.test.ts
// Routes admin L1-Éval : protection admin, mapping 401/403/503, relais des
// paramètres (version bornée, champs texte) et état des flags.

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

jest.mock('../ia/skills/evalStore', () => ({
  listerJeuxEvaluationAdmin: jest.fn(),
  creerJeuEvaluationAdmin: jest.fn(),
  detailJeuEvaluationAdmin: jest.fn(),
  modifierJeuEvaluationAdmin: jest.fn(),
  supprimerJeuEvaluationAdmin: jest.fn(),
  creerCasEvaluationAdmin: jest.fn(),
  modifierCasEvaluationAdmin: jest.fn(),
  supprimerCasEvaluationAdmin: jest.fn(),
  executerEvaluationAdmin: jest.fn(),
  detailExecutionEvaluationAdmin: jest.fn(),
}))

import { GET as listerSets, POST as creerSet } from '../../app/api/ia/admin/evaluation/sets/route'
import {
  GET as detailSet,
  PATCH as modifierSet,
  DELETE as supprimerSet,
} from '../../app/api/ia/admin/evaluation/sets/[id]/route'
import { POST as creerCas } from '../../app/api/ia/admin/evaluation/sets/[id]/cases/route'
import {
  PATCH as modifierCas,
  DELETE as supprimerCas,
} from '../../app/api/ia/admin/evaluation/sets/[id]/cases/[caseId]/route'
import { POST as lancerRun } from '../../app/api/ia/admin/evaluation/runs/route'
import { GET as detailRun } from '../../app/api/ia/admin/evaluation/runs/[id]/route'
import { requireAuth } from '../api/serverAuth'
import {
  creerCasEvaluationAdmin,
  creerJeuEvaluationAdmin,
  detailExecutionEvaluationAdmin,
  detailJeuEvaluationAdmin,
  executerEvaluationAdmin,
  listerJeuxEvaluationAdmin,
  modifierCasEvaluationAdmin,
  modifierJeuEvaluationAdmin,
  supprimerCasEvaluationAdmin,
  supprimerJeuEvaluationAdmin,
} from '../ia/skills/evalStore'

const authMock = requireAuth as unknown as jest.Mock
const listerMock = listerJeuxEvaluationAdmin as unknown as jest.Mock
const creerSetMock = creerJeuEvaluationAdmin as unknown as jest.Mock
const detailSetMock = detailJeuEvaluationAdmin as unknown as jest.Mock
const modifierSetMock = modifierJeuEvaluationAdmin as unknown as jest.Mock
const supprimerSetMock = supprimerJeuEvaluationAdmin as unknown as jest.Mock
const creerCasMock = creerCasEvaluationAdmin as unknown as jest.Mock
const modifierCasMock = modifierCasEvaluationAdmin as unknown as jest.Mock
const supprimerCasMock = supprimerCasEvaluationAdmin as unknown as jest.Mock
const executerMock = executerEvaluationAdmin as unknown as jest.Mock
const detailRunMock = detailExecutionEvaluationAdmin as unknown as jest.Mock

function requete(corps: Record<string, unknown> = {}) {
  return {
    json: async () => corps,
    headers: new Headers(),
  } as unknown as Request
}

const contexteSet = { params: Promise.resolve({ id: 'set-1' }) }
const contexteCas = { params: Promise.resolve({ id: 'set-1', caseId: 'case-1' }) }
const contexteRun = { params: Promise.resolve({ id: 'run-1' }) }

const detailFixture = {
  jeu: { id: 'set-1', nom: 'Jeu inspecteur', nbCas: 1, nbCasActifs: 1, nbExecutions: 0, derniereExecution: null },
  cas: [],
  executions: [],
}

beforeEach(() => {
  process.env.IA_SKILLS_ENABLED = 'false'
  delete process.env.IA_SKILLS_VALIDATION_DUAL
  jest.clearAllMocks()
  authMock.mockResolvedValue({
    ok: true,
    admin: {},
    ctx: { userId: 'user-admin', role: 'admin' },
  })
  listerMock.mockResolvedValue([])
  creerSetMock.mockResolvedValue(detailFixture)
  detailSetMock.mockResolvedValue(detailFixture)
  modifierSetMock.mockResolvedValue(detailFixture)
  supprimerSetMock.mockResolvedValue({ ok: true })
  creerCasMock.mockResolvedValue(detailFixture)
  modifierCasMock.mockResolvedValue(detailFixture)
  supprimerCasMock.mockResolvedValue(detailFixture)
  executerMock.mockResolvedValue({
    id: 'run-1',
    setId: 'set-1',
    skillId: 'skill_a',
    skillVersion: 1,
    statut: 'termine',
    scoreGlobal: 100,
    nbCas: 1,
    resultats: [],
  })
  detailRunMock.mockResolvedValue({
    id: 'run-1',
    setId: 'set-1',
    skillId: 'skill_a',
    skillVersion: 1,
    statut: 'termine',
    scoreGlobal: 100,
    nbCas: 1,
    resultats: [],
  })
})

afterEach(() => {
  delete process.env.IA_SKILLS_ENABLED
  delete process.env.IA_SKILLS_VALIDATION_DUAL
})

describe('L1-Éval — protection admin des routes', () => {
  test('la liste exige requireAuth([admin]) et relaie un refus 403', async () => {
    const refus = { status: 403, body: { error: 'Réservé aux administrateurs' } }
    authMock.mockResolvedValueOnce({ ok: false, response: refus })
    const res = await listerSets(requete()) as any
    expect(requireAuth).toHaveBeenCalledWith(expect.anything(), ['admin'])
    expect(res).toBe(refus)
    expect(listerMock).not.toHaveBeenCalled()
  })

  test('la création de jeu, le lancement d’exécution et le détail exécution exigent admin', async () => {
    const refus = { status: 401, body: { error: 'Non authentifié' } }
    for (const appel of [
      () => creerSet(requete({ nom: 'Jeu inspecteur' })),
      () => lancerRun(requete({ setId: 'set-1', skillId: 'skill_a' })),
      () => detailRun(requete(), contexteRun),
    ]) {
      authMock.mockResolvedValueOnce({ ok: false, response: refus })
      const res = await appel() as any
      expect(res).toBe(refus)
      expect(requireAuth).toHaveBeenLastCalledWith(expect.anything(), ['admin'])
    }
    expect(creerSetMock).not.toHaveBeenCalled()
    expect(executerMock).not.toHaveBeenCalled()
    expect(detailRunMock).not.toHaveBeenCalled()
  })
})

describe('L1-Éval — CRUD jeux et cas', () => {
  test('liste les jeux avec flags (hors flag IA_SKILLS_ENABLED)', async () => {
    const res = await listerSets(requete()) as any
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      jeux: [],
      disponible: true,
      flags: { runtimeActives: false, validationDuale: false },
    })
  })

  test('crée un jeu en 201 en transmettant l’acteur', async () => {
    const res = await creerSet(requete({ nom: 'Jeu inspecteur', domaine: 'aga' })) as any
    expect(res.status).toBe(201)
    expect(creerSetMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      { nom: 'Jeu inspecteur', domaine: 'aga' },
    )
  })

  test('détaille, modifie et supprime un jeu', async () => {
    expect((await detailSet(requete(), contexteSet) as any).status).toBe(200)
    expect(detailSetMock).toHaveBeenCalledWith(expect.anything(), 'set-1')

    await modifierSet(requete({ nom: 'Nouveau nom' }), contexteSet)
    expect(modifierSetMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'set-1',
      { nom: 'Nouveau nom' },
    )

    const res = await supprimerSet(requete(), contexteSet) as any
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ ok: true })
    expect(supprimerSetMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'set-1',
    )
  })

  test('crée, modifie et supprime un cas de test', async () => {
    const res = await creerCas(requete({ titre: 'Cas balisage', demande: 'Demande valide' }), contexteSet) as any
    expect(res.status).toBe(201)
    expect(creerCasMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'set-1',
      { titre: 'Cas balisage', demande: 'Demande valide' },
    )

    await modifierCas(requete({ actif: false }), contexteCas)
    expect(modifierCasMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'set-1',
      'case-1',
      { actif: false },
    )

    const suppr = await supprimerCas(requete(), contexteCas) as any
    expect(suppr.status).toBe(200)
    expect(supprimerCasMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      'set-1',
      'case-1',
    )
  })
})

describe('L1-Éval — exécution et erreurs', () => {
  test('lance une exécution en 201 avec une version numérique bornée', async () => {
    const res = await lancerRun(requete({
      setId: 'set-1',
      skillId: 'skill_a',
      version: 2.9,
    })) as any
    expect(res.status).toBe(201)
    expect(executerMock).toHaveBeenCalledWith(
      expect.anything(),
      { userId: 'user-admin', role: 'admin' },
      { setId: 'set-1', skillId: 'skill_a', version: 2 },
    )
  })

  test('ignore une version invalide et normalise les champs manquants', async () => {
    await lancerRun(requete({ setId: 42, skillId: null, version: 'abc' }))
    expect(executerMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { setId: '', skillId: '', version: undefined },
    )
  })

  test('retourne le détail d’une exécution', async () => {
    const res = await detailRun(requete(), contexteRun) as any
    expect(res.status).toBe(200)
    expect(detailRunMock).toHaveBeenCalledWith(expect.anything(), 'run-1')
    expect(res.body.id).toBe('run-1')
    expect(res.body.flags).toEqual({ runtimeActives: false, validationDuale: false })
  })

  test('propage une erreur du store (ex. 503 EVALUATION_DB_ABSENTE ou 409 SKILLS_FLAG_OFF)', async () => {
    const { ErreurSkillsAdmin } = jest.requireActual('../ia/skills/adminStore')
    listerMock.mockRejectedValueOnce(new ErreurSkillsAdmin(
      'EVALUATION_DB_ABSENTE',
      503,
      'Tables d’évaluation absentes',
    ))
    const res503 = await listerSets(requete()) as any
    expect(res503.status).toBe(503)
    expect(res503.body.code).toBe('EVALUATION_DB_ABSENTE')

    executerMock.mockRejectedValueOnce(new ErreurSkillsAdmin(
      'SKILLS_FLAG_OFF',
      409,
      'Exécution d’évaluation désactivée',
    ))
    const res409 = await lancerRun(requete({ setId: 'set-1', skillId: 'skill_a' })) as any
    expect(res409.status).toBe(409)
    expect(res409.body.code).toBe('SKILLS_FLAG_OFF')
  })
})

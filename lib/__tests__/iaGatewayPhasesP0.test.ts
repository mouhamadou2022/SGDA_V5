// lib/__tests__/iaGatewayPhasesP0.test.ts
// Phase P0 : métadonnées de phases (préparation, routage, génération,
// tokens/s, tentatives), propagation du signal d'annulation et code ANNULE.

import { callWithFallback, estProviderLocal, AnnulationRequeteIAError } from '../ia/providers'
import { journaliserAppelIA } from '../ia/gateway/journal'
import { executerTacheIA } from '../ia/gateway'

jest.mock('../ia/providers', () => {
  const actual = jest.requireActual('../ia/providers')
  return {
    ...actual,
    callWithFallback: jest.fn(),
    estProviderLocal: jest.fn(),
  }
})

jest.mock('../ia/gateway/journal', () => ({
  journaliserAppelIA: jest.fn(async () => undefined),
}))

const callWithFallbackMock = callWithFallback as unknown as jest.Mock
const estProviderLocalMock = estProviderLocal as unknown as jest.Mock
const journalMock = journaliserAppelIA as unknown as jest.Mock

const ENV_DEFAUT = { ...process.env }
const REQUETE = { messages: [{ role: 'user', content: 'Rédige un écart.' }], max_tokens: 400 }

function diagnosticExemple() {
  return {
    routageMs: 12,
    tentatives: [
      { provider: 'groq_0', modele: 'm1', mode: 'cloud' as const, statut: 'succes' as const, dureeMs: 500 },
    ],
    providersCandidats: 1,
    providersFiltres: 1,
    budgetCloudMs: 20000,
    budgetLocalMs: 60000,
  }
}

beforeEach(() => {
  process.env = { ...ENV_DEFAUT, SGDA_LOCAL_FIRST: 'true' }
  callWithFallbackMock.mockReset()
  estProviderLocalMock.mockReset()
  estProviderLocalMock.mockReturnValue(false)
  journalMock.mockClear()
})

afterAll(() => {
  process.env = ENV_DEFAUT
})

describe('P0 — métadonnées de phases du gateway', () => {
  test('succès : phases et tokens/s journalisés', async () => {
    callWithFallbackMock.mockResolvedValue({
      content: 'Contenu',
      provider: 'groq_0',
      model: 'm1',
      usage: { prompt_tokens: 10, completion_tokens: 100, total_tokens: 110 },
      diagnostic: diagnosticExemple(),
    })

    const result = await executerTacheIA('redaction_ecart', REQUETE, {
      userId: 'u-1',
      userRole: 'inspector',
      preparationMs: 30,
    })

    expect(result.content).toBe('Contenu')
    // Sans signal fourni : l'objet d'options garde sa forme historique.
    const options = callWithFallbackMock.mock.calls[0][1]
    expect(options).not.toHaveProperty('signal')

    expect(journalMock).toHaveBeenCalledTimes(1)
    const entree = journalMock.mock.calls[0][0]
    expect(entree.statut).toBe('succes')
    const phases = entree.metadata.phases
    expect(phases.preparation_ms).toBe(30)
    expect(phases.routage_ms).toBe(12)
    expect(phases.generation_ms).toBe(500)
    expect(phases.tentatives).toHaveLength(1)
    // 100 tokens en 500 ms = 200 tokens/s
    expect(phases.tokens_par_seconde).toBe(200)
    expect(phases.cache_hit).toBe(false)
  })

  test('le signal fourni est transmis à callWithFallback', async () => {
    callWithFallbackMock.mockResolvedValue({
      content: 'ok', provider: 'groq_0', model: 'm1', diagnostic: diagnosticExemple(),
    })
    const controleur = new AbortController()
    await executerTacheIA('redaction_ecart', REQUETE, { signal: controleur.signal })
    expect(callWithFallbackMock.mock.calls[0][1].signal).toBe(controleur.signal)
  })

  test('annulation : code ANNULE, AbortError propagée, pas de fausse erreur confidentialité', async () => {
    const controleur = new AbortController()
    callWithFallbackMock.mockImplementation(async () => {
      controleur.abort()
      const e = new AnnulationRequeteIAError()
      e.diagnostic = diagnosticExemple()
      throw e
    })

    await expect(executerTacheIA('copilote_document', REQUETE, { signal: controleur.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })

    const entree = journalMock.mock.calls[0][0]
    expect(entree.statut).toBe('echec')
    expect(entree.codeErreur).toBe('ANNULE')
    expect(entree.metadata.phases.routage_ms).toBe(12)
    expect(entree.metadata.phases.tentatives).toHaveLength(1)
  })

  test('échec providers : le diagnostic des tentatives est journalisé', async () => {
    const erreur = new Error('Tous les providers LLM ont échoué:\ngroq_0: délai dépassé') as any
    erreur.diagnostic = {
      ...diagnosticExemple(),
      tentatives: [
        { provider: 'groq_0', modele: 'm1', mode: 'cloud', statut: 'echec', dureeMs: 20000, raison: 'timeout 20000ms' },
      ],
    }
    callWithFallbackMock.mockRejectedValue(erreur)

    await expect(executerTacheIA('redaction_ecart', REQUETE)).rejects.toThrow(/Tous les providers/)
    const entree = journalMock.mock.calls[0][0]
    expect(entree.statut).toBe('echec')
    expect(entree.codeErreur).toBe('ALL_PROVIDERS_FAILED')
    expect(entree.metadata.phases.tentatives[0].raison).toContain('timeout')
  })
})

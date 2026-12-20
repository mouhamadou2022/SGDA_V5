// lib/__tests__/aiGateway.test.ts
// Tests du AI Gateway souverain (Lot 1) : catalogue de tâches, politique de
// confidentialité, local-first par défaut, kill switches, filtrage providers
// et journalisation de traçabilité.

import { callWithFallback, estProviderLocal, filtrerProvidersSelonPolitique } from '../ia/providers'
import { journaliserAppelIA } from '../ia/gateway/journal'
import {
  CATALOGUE_TACHES_IA,
  GatewayIABloqueeError,
  TACHES_IA,
  calculerEmpreinteRequete,
  executerTacheIA,
  resoudrePolitiqueTache,
  tacheDepuisRequete,
} from '../ia/gateway'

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

beforeEach(() => {
  process.env = { ...ENV_DEFAUT }
  callWithFallbackMock.mockReset()
  estProviderLocalMock.mockReset()
  journalMock.mockClear()
})

afterAll(() => {
  process.env = ENV_DEFAUT
})

describe('catalogue et politique des tâches IA', () => {
  test('le catalogue expose toutes les tâches avec leurs métadonnées', () => {
    for (const tache of TACHES_IA) {
      const def = CATALOGUE_TACHES_IA[tache]
      expect(def.id).toBe(tache)
      expect(['public', 'interne', 'confidentiel']).toContain(def.confidentialite)
      expect(def.localFirstDefaut).toBe(true)
    }
  })

  test('local-first par défaut, inversible via SGDA_LOCAL_FIRST=false', () => {
    expect(resoudrePolitiqueTache('redaction_ecart', { env: {} }).localFirst).toBe(true)
    expect(resoudrePolitiqueTache('redaction_ecart', { env: { SGDA_LOCAL_FIRST: 'false' } }).localFirst).toBe(false)
  })

  test('cloud autorisé pour public/interne, bloqué pour confidentiel par défaut', () => {
    expect(resoudrePolitiqueTache('assistant_public', { env: {} }).cloudAutorise).toBe(true)
    expect(resoudrePolitiqueTache('redaction_ecart', { env: {} }).cloudAutorise).toBe(true)
    const copilote = resoudrePolitiqueTache('copilote_document', { env: {} })
    expect(copilote.confidentialite).toBe('confidentiel')
    expect(copilote.cloudAutorise).toBe(false)
    expect(copilote.motifCloud).toContain('confidentielle')
  })

  test('autorisations explicites : cloud confidentiel, tâches cloud, local-only', () => {
    expect(resoudrePolitiqueTache('copilote_document', {
      env: { IA_GATEWAY_ALLOW_CONFIDENTIEL_CLOUD: 'true' },
    }).cloudAutorise).toBe(true)

    expect(resoudrePolitiqueTache('copilote_document', {
      env: { IA_GATEWAY_CLOUD_TASKS: 'copilote_document' },
    }).cloudAutorise).toBe(true)

    expect(resoudrePolitiqueTache('assistant_public', {
      env: { IA_GATEWAY_LOCAL_ONLY: 'true' },
    }).cloudAutorise).toBe(false)

    expect(resoudrePolitiqueTache('checklist', {
      env: { IA_GATEWAY_LOCAL_ONLY_TASKS: 'checklist' },
    }).cloudAutorise).toBe(false)

    expect(resoudrePolitiqueTache('redaction_ecart', {
      env: { IA_GATEWAY_ALLOW_INTERNAL_CLOUD: 'false' },
    }).cloudAutorise).toBe(false)
  })

  test('override de confidentialité et liste blanche providers par tâche', () => {
    const p = resoudrePolitiqueTache('chat_interne', {
      env: {
        IA_GATEWAY_CONFIDENTIALITE_CHAT_INTERNE: 'confidentiel',
        IA_GATEWAY_PROVIDERS_CHAT_INTERNE: 'Ollama, Aerorisq',
      },
    })
    expect(p.confidentialite).toBe('confidentiel')
    expect(p.cloudAutorise).toBe(false)
    expect(p.providersAutorises).toEqual(['ollama', 'aerorisq'])
  })

  test('kill switches global, par tâche et par agent', () => {
    expect(resoudrePolitiqueTache('chat_interne', {
      env: { SGDA_IA_DISABLED: 'true' },
    }).desactivee).toBe(true)

    expect(resoudrePolitiqueTache('checklist', {
      env: { IA_GATEWAY_DISABLED_TASKS: 'checklist,chat_interne' },
    }).desactivee).toBe(true)

    expect(resoudrePolitiqueTache('analyse_risque', {
      env: { IA_GATEWAY_DISABLED_AGENTS: 'risk,ecart' },
      agentId: 'risk',
    }).desactivee).toBe(true)

    expect(resoudrePolitiqueTache('analyse_risque', {
      env: { IA_GATEWAY_DISABLED_AGENTS: 'risk,ecart' },
      agentId: 'rapport',
    }).desactivee).toBe(false)
  })

  test('tacheDepuisRequete : tâche explicite, sinon mapping agent, sinon générique', () => {
    expect(tacheDepuisRequete('bowtie', 'risk')).toBe('bowtie')
    expect(tacheDepuisRequete(undefined, 'ecart')).toBe('redaction_ecart')
    expect(tacheDepuisRequete(undefined, 'copilote')).toBe('copilote_document')
    expect(tacheDepuisRequete('inconnue', 'inconnu')).toBe('analyse_generique')
  })
})

describe('filtrage des providers selon la politique', () => {
  const providers = [
    { name: 'groq_0' },
    { name: 'aerorisq_0' },
    { name: 'ollama' },
    { name: 'ollama_fallback' },
    { name: 'openrouter_0' },
  ]

  test('local-only : garde Ollama et AERORISQ local, exclut le cloud', () => {
    const res = filtrerProvidersSelonPolitique(providers, {
      aerorisqEstLocal: true,
      autoriserCloud: false,
    })
    expect(res.map(p => p.name)).toEqual(['aerorisq_0', 'ollama', 'ollama_fallback'])
  })

  test('local-only avec AERORISQ distant : Ollama seul', () => {
    const res = filtrerProvidersSelonPolitique(providers, {
      aerorisqEstLocal: false,
      localOnly: true,
    })
    expect(res.map(p => p.name)).toEqual(['ollama', 'ollama_fallback'])
  })

  test('liste blanche de providers (préfixes)', () => {
    expect(
      filtrerProvidersSelonPolitique(providers, {
        aerorisqEstLocal: true,
        providersAutorises: ['groq'],
      }).map(p => p.name),
    ).toEqual(['groq_0'])

    expect(
      filtrerProvidersSelonPolitique(providers, {
        aerorisqEstLocal: true,
        providersAutorises: ['ollama', 'aerorisq'],
      }).map(p => p.name),
    ).toEqual(['aerorisq_0', 'ollama', 'ollama_fallback'])
  })
})

describe('executerTacheIA : routage, refus et journalisation', () => {
  test('succès : transmet la politique à callWithFallback et journalise sans le prompt', async () => {
    callWithFallbackMock.mockResolvedValue({
      content: 'Libellé généré',
      provider: 'ollama',
      model: 'mistral',
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    })
    estProviderLocalMock.mockReturnValue(true)

    const requete = {
      messages: [{ role: 'user', content: 'DONNÉE CONFIDENTIELLE NE DOIT PAS FUIR' }],
      temperature: 0.2,
      max_tokens: 400,
    }
    const result = await executerTacheIA('redaction_ecart', requete, {
      userId: 'u1',
      userRole: 'inspector',
      aerodromeId: 'aero-1',
      agentId: 'ecart',
    })

    expect(callWithFallbackMock).toHaveBeenCalledWith(requete, {
      localFirst: true,
      autoriserCloud: true,
      providersAutorises: undefined,
    })
    expect(result).toMatchObject({
      content: 'Libellé généré',
      tache: 'redaction_ecart',
      confidentialite: 'interne',
      local: true,
    })
    expect(typeof result.dureeMs).toBe('number')

    expect(journalMock).toHaveBeenCalledTimes(1)
    const entree = journalMock.mock.calls[0][0]
    expect(entree).toMatchObject({
      tache: 'redaction_ecart',
      statut: 'succes',
      fournisseur: 'ollama',
      modele: 'mistral',
      mode: 'local',
      confidentialite: 'interne',
      userId: 'u1',
      agentId: 'ecart',
      tokensTotal: 15,
    })
    expect(entree.empreinteRequete).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(entree)).not.toContain('DONNÉE CONFIDENTIELLE')
  })

  test('tâche confidentielle : cloud interdit transmis, échec en IA_CONFIDENTIALITE', async () => {
    callWithFallbackMock.mockRejectedValue(new Error('Ollama injoignable'))
    estProviderLocalMock.mockReturnValue(false)

    await expect(
      executerTacheIA('copilote_document', {
        messages: [{ role: 'user', content: 'Document interne' }],
      }, { agentId: 'copilote' }),
    ).rejects.toMatchObject({ code: 'IA_CONFIDENTIALITE' })

    expect(callWithFallbackMock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ localFirst: true, autoriserCloud: false }),
    )
    const entree = journalMock.mock.calls[0][0]
    expect(entree).toMatchObject({
      tache: 'copilote_document',
      statut: 'echec',
      codeErreur: 'IA_CONFIDENTIALITE',
    })
  })

  test('IA désactivée : aucun appel provider, erreur IA_DESACTIVEE journalisée', async () => {
    process.env.SGDA_IA_DISABLED = 'true'
    let erreur: unknown
    try {
      await executerTacheIA('chat_interne', {
        messages: [{ role: 'user', content: 'Bonjour' }],
      })
    } catch (e) {
      erreur = e
    }
    expect(erreur).toBeInstanceOf(GatewayIABloqueeError)
    expect((erreur as GatewayIABloqueeError).code).toBe('IA_DESACTIVEE')
    expect(callWithFallbackMock).not.toHaveBeenCalled()
    expect(journalMock).toHaveBeenCalledWith(expect.objectContaining({
      statut: 'echec',
      codeErreur: 'IA_DESACTIVEE',
    }))
  })

  test('agent désactivé : refus sans appel provider', async () => {
    process.env.IA_GATEWAY_DISABLED_AGENTS = 'risk'
    await expect(
      executerTacheIA('analyse_risque', {
        messages: [{ role: 'user', content: 'Analyse' }],
      }, { agentId: 'risk' }),
    ).rejects.toMatchObject({ code: 'IA_DESACTIVEE' })
    expect(callWithFallbackMock).not.toHaveBeenCalled()
  })

  test('local-only global : callWithFallback reçoit autoriserCloud=false', async () => {
    process.env.IA_GATEWAY_LOCAL_ONLY = 'true'
    callWithFallbackMock.mockResolvedValue({
      content: 'ok',
      provider: 'ollama',
      model: 'mistral',
    })
    estProviderLocalMock.mockReturnValue(true)
    await executerTacheIA('assistant_public', {
      messages: [{ role: 'user', content: 'Bonjour' }],
    })
    expect(callWithFallbackMock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ autoriserCloud: false }),
    )
  })

  test('empreinte stable, non réversible, sans le contenu', () => {
    const a = calculerEmpreinteRequete({ messages: [{ role: 'user', content: 'secret A' }] })
    const b = calculerEmpreinteRequete({ messages: [{ role: 'user', content: 'secret A' }] })
    const c = calculerEmpreinteRequete({ messages: [{ role: 'user', content: 'secret B' }] })
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).toMatch(/^[a-f0-9]{64}$/)
    expect(a).not.toContain('secret')
  })
})

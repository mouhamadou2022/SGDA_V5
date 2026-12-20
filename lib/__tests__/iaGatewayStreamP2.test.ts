// lib/__tests__/iaGatewayStreamP2.test.ts
// Phase P2 : flux NDJSON de /api/ia/analyze, propagation du signal, politiques
// de confidentialité inchangées et métadonnées de performance enrichies
// (streaming, premier_token_ms, tokens/s) journalisées par le gateway.

import { ReadableStream as WebReadableStream } from 'stream/web'
import { TextDecoder, TextEncoder } from 'util'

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

jest.mock('../ia/providers', () => {
  const actual = jest.requireActual('../ia/providers')
  return {
    ...actual,
    callWithFallback: jest.fn(),
    isLLMConfigured: jest.fn(() => true),
  }
})

jest.mock('../ia/gateway/journal', () => ({
  journaliserAppelIA: jest.fn(async () => undefined),
}))

import { POST } from '../../app/api/ia/analyze/route'
import { AnnulationRequeteIAError, callWithFallback } from '../ia/providers'
import { requireAuth } from '../api/serverAuth'
import { journaliserAppelIA } from '../ia/gateway/journal'

const authMock = requireAuth as unknown as jest.Mock
const fallbackMock = callWithFallback as unknown as jest.Mock
const journalMock = journaliserAppelIA as unknown as jest.Mock

// Polyfills jsdom pour le flux Web standard utilisé par la route.
class ReponseFactice {
  status: number
  headers: unknown
  body: unknown
  constructor(body: unknown, init?: { status?: number; headers?: unknown }) {
    this.body = body
    this.status = init?.status ?? 200
    this.headers = init?.headers ?? {}
  }
}
Object.assign(globalThis, {
  TextEncoder,
  TextDecoder,
  ReadableStream: WebReadableStream,
  Response: ReponseFactice,
})

function requeteFactice(body: unknown, signal?: AbortSignal): Request {
  return {
    json: async () => body,
    signal: signal ?? new AbortController().signal,
  } as unknown as Request
}

async function lireEvenementsFlux(reponse: any): Promise<any[]> {
  const lecteur = reponse.body.getReader()
  const decodeur = new TextDecoder()
  const evenements: any[] = []
  let tampon = ''
  for (;;) {
    const { done, value } = await lecteur.read()
    if (done) break
    tampon += decodeur.decode(value, { stream: true })
    const lignes = tampon.split(/\r?\n/)
    tampon = lignes.pop() ?? ''
    for (const ligne of lignes) {
      if (ligne.trim()) evenements.push(JSON.parse(ligne))
    }
  }
  if (tampon.trim()) evenements.push(JSON.parse(tampon))
  return evenements
}

function diagnosticExemple() {
  return {
    routageMs: 5,
    tentatives: [
      {
        provider: 'ollama',
        modele: 'mistral',
        mode: 'local' as const,
        statut: 'succes' as const,
        dureeMs: 100,
        premierTokenMs: 40,
        tokensParSeconde: 20,
      },
    ],
    providersCandidats: 1,
    providersFiltres: 1,
    budgetCloudMs: 20000,
    budgetLocalMs: 120000,
  }
}

beforeEach(() => {
  authMock.mockReset()
  fallbackMock.mockReset()
  journalMock.mockClear()
  authMock.mockResolvedValue({
    ok: true,
    ctx: { userId: 'u-1', role: 'inspector', aerodromeId: 'a-1' },
  })
})

describe('P2 — /api/ia/analyze en flux NDJSON', () => {
  test('stream:true émet progress/token/done et préserve la politique confidentielle', async () => {
    fallbackMock.mockImplementation(async (_requete: any, options: any) => {
      options.onToken?.('Bon')
      options.onToken?.('jour')
      return {
        content: 'Bonjour',
        provider: 'ollama',
        model: 'mistral',
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        diagnostic: diagnosticExemple(),
      }
    })

    const reponse = await POST(requeteFactice({
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'question confidentielle' }],
      maxTokens: 400,
      stream: true,
      tache: 'copilote_document',
    })) as any

    expect(reponse.status).toBe(200)
    expect(String(reponse.headers['Content-Type'])).toContain('application/x-ndjson')

    const evenements = await lireEvenementsFlux(reponse)
    expect(evenements.map(e => e.type)).toEqual(['progress', 'token', 'token', 'done'])
    expect(evenements[0]).toMatchObject({ type: 'progress', phase: 'generation' })
    expect(evenements.filter(e => e.type === 'token').map(e => e.delta)).toEqual(['Bon', 'jour'])
    const fin = evenements.find(e => e.type === 'done')
    expect(fin).toMatchObject({
      content: 'Bonjour',
      model: 'mistral',
      provider: 'ollama',
      local: true,
      confidentialite: 'confidentiel',
      dureeMs: expect.any(Number),
    })

    // La politique de confidentialité reste appliquée en mode flux.
    const options = fallbackMock.mock.calls[0][1]
    expect(typeof options.onToken).toBe('function')
    expect(options.autoriserCloud).toBe(false)
    expect(options.localFirst).toBe(true)
    expect(options.signal).toBeTruthy()

    // Métadonnées de performance enrichies (streaming, TTFT, débit).
    expect(journalMock).toHaveBeenCalledTimes(1)
    const journal = journalMock.mock.calls[0][0]
    expect(journal.statut).toBe('succes')
    expect(journal.metadata.politique.cloudAutorise).toBe(false)
    expect(journal.metadata.phases).toMatchObject({
      streaming: true,
      premier_token_ms: 40,
      tokens_par_seconde: 20,
      generation_ms: 100,
      jetons_sortie: 2,
    })
    expect(journal.metadata.phases.tentatives[0]).toMatchObject({
      premierTokenMs: 40,
      tokensParSeconde: 20,
    })
  })

  test('sans stream:true : réponse JSON historique, aucun onToken transmis', async () => {
    fallbackMock.mockResolvedValue({
      content: 'Réponse classique',
      provider: 'ollama',
      model: 'mistral',
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
      diagnostic: {
        ...diagnosticExemple(),
        tentatives: [
          {
            provider: 'ollama',
            modele: 'mistral',
            mode: 'local' as const,
            statut: 'succes' as const,
            dureeMs: 100,
          },
        ],
      },
    })

    const reponse = await POST(requeteFactice({
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'question' }],
      maxTokens: 400,
    })) as any

    expect(reponse.status).toBe(200)
    expect(reponse.body.content).toBe('Réponse classique')
    expect(fallbackMock.mock.calls[0][1]).not.toHaveProperty('onToken')
    const journal = journalMock.mock.calls[0][0]
    expect(journal.metadata.phases.streaming).toBe(false)
    expect(journal.metadata.phases.premier_token_ms).toBeNull()
  })

  test('annulation client en cours de flux : événement error code ANNULE, journal cohérent', async () => {
    fallbackMock.mockImplementation((_requete: any, options: any) =>
      new Promise((_resolve, reject) => {
        const rejeter = () => {
          const erreur = new AnnulationRequeteIAError()
          erreur.diagnostic = diagnosticExemple()
          reject(erreur)
        }
        if (options.signal?.aborted) {
          rejeter()
          return
        }
        options.signal?.addEventListener('abort', rejeter, { once: true })
      }))

    const controleur = new AbortController()
    const reponse = await POST(requeteFactice({
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'question annulable' }],
      stream: true,
      tache: 'copilote_document',
    }, controleur.signal)) as any

    const lecteur = reponse.body.getReader()
    const decodeur = new TextDecoder()
    const premier = await lecteur.read()
    const premierEvenement = JSON.parse(decodeur.decode(premier.value).trim())
    expect(premierEvenement.type).toBe('progress')

    controleur.abort()

    const evenements = [premierEvenement]
    for (;;) {
      const { done, value } = await lecteur.read()
      if (done) break
      for (const ligne of decodeur.decode(value).split(/\r?\n/)) {
        if (ligne.trim()) evenements.push(JSON.parse(ligne))
      }
    }

    const dernier = evenements[evenements.length - 1]
    expect(dernier.type).toBe('error')
    expect(dernier.code).toBe('ANNULE')
    const journal = journalMock.mock.calls[0][0]
    expect(journal.statut).toBe('echec')
    expect(journal.codeErreur).toBe('ANNULE')
  })

  test('échec d’une tâche confidentielle : code IA_CONFIDENTIALITE propagé dans le flux', async () => {
    fallbackMock.mockRejectedValue(new Error('moteur local indisponible'))

    const reponse = await POST(requeteFactice({
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'question' }],
      stream: true,
      tache: 'copilote_document',
    })) as any

    const evenements = await lireEvenementsFlux(reponse)
    const erreur = evenements[evenements.length - 1]
    expect(erreur.type).toBe('error')
    expect(erreur.code).toBe('IA_CONFIDENTIALITE')
    expect(erreur.error).toMatch(/confidentialité/i)
  })
})

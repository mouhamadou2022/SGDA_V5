// lib/__tests__/iaPerformanceP2.test.ts
// Phase P2 : streaming opt-in (providers Ollama natif / SSE OpenAI-compat),
// fallback uniquement avant le premier fragment, annulation en cours de flux,
// parsing NDJSON côté client et progression lisible du copilote.

import { TextDecoder, TextEncoder } from 'util'
import { aiClient } from '../ia/aiClient'
import { copiloteAgent, preparerContextePieces, viderCacheLectureDocumentaire } from '../ia/agents/copiloteAgent'

Object.assign(globalThis, { TextEncoder, TextDecoder })

const ENV_INITIAL = { ...process.env }
const FETCH_INITIAL = global.fetch

function chargerProviders(): typeof import('../ia/providers') {
  let mod: typeof import('../ia/providers') | undefined
  jest.isolateModules(() => {
    mod = require('../ia/providers')
  })
  return mod!
}

const encodeur = new TextEncoder()

/** Réponse HTTP factice avec corps lisible en flux (chunks texte). */
function reponseFlux(
  lignes: string[],
  options: { typeContenu?: string; statut?: number } = {},
): Response {
  const chunks = lignes.map(ligne => encodeur.encode(`${ligne}\n`))
  let index = 0
  let annule = false
  const lecteur = {
    async read() {
      if (annule || index >= chunks.length) return { done: true, value: undefined }
      return { done: false, value: chunks[index++] }
    },
    async cancel() { annule = true },
    releaseLock() { /* no-op */ },
  }
  return {
    ok: (options.statut ?? 200) >= 200 && (options.statut ?? 200) < 300,
    status: options.statut ?? 200,
    headers: {
      get: (nom: string) =>
        nom.toLowerCase() === 'content-type'
          ? (options.typeContenu ?? 'application/x-ndjson')
          : null,
    },
    body: { getReader: () => lecteur },
    text: async () => lignes.join('\n'),
    json: async () => ({}),
  } as unknown as Response
}

function reponseErreur(statut: number, texte: string): Response {
  return {
    ok: false,
    status: statut,
    headers: { get: () => 'text/plain' },
    text: async () => texte,
    json: async () => ({ error: texte }),
  } as unknown as Response
}

/** Réponse flux à partir de chunks bruts (permet de couper une ligne JSON). */
function reponseFluxChunks(chunksTexte: string[]): Response {
  const chunks = chunksTexte.map(texte => encodeur.encode(texte))
  let index = 0
  const lecteur = {
    async read() {
      if (index >= chunks.length) return { done: true, value: undefined }
      return { done: false, value: chunks[index++] }
    },
    async cancel() { index = chunks.length },
    releaseLock() { /* no-op */ },
  }
  return {
    ok: true,
    status: 200,
    headers: {
      get: (nom: string) =>
        nom.toLowerCase() === 'content-type' ? 'application/x-ndjson' : null,
    },
    body: { getReader: () => lecteur },
    text: async () => chunksTexte.join(''),
    json: async () => ({}),
  } as unknown as Response
}

const REQUETE = {
  messages: [{ role: 'user', content: 'Bonjour, réponse courte.' }],
  max_tokens: 400,
}

function corpsAppel(fetchMock: jest.Mock, index = 0): any {
  const appel = fetchMock.mock.calls[index]
  return JSON.parse(String((appel[1] as RequestInit).body))
}

beforeEach(() => {
  process.env = { ...ENV_INITIAL }
  for (const p of ['groq', 'openrouter', 'google_ai', 'deepseek', 'mistral', 'huggingface', 'cloudflare', 'aerorisq', 'ollama']) {
    process.env[`IA_ENABLE_${p.toUpperCase()}`] = 'false'
  }
  delete process.env.AERORISQ_API_URL
  delete process.env.OLLAMA_URL
  delete process.env.NEXT_PUBLIC_OLLAMA_URL
  delete process.env.NEXT_PUBLIC_LOCAL_BUDGET_MS
  delete process.env.NEXT_PUBLIC_CLOUD_BUDGET_MS
  delete process.env.IA_LOCAL_BUDGET_EXTRACTION_MS
  delete process.env.IA_LOCAL_BUDGET_SYNTHESE_MS
  delete process.env.OLLAMA_NUM_CTX
  delete process.env.AERORISQ_NUM_CTX
  delete process.env.OLLAMA_KEEP_ALIVE
  delete process.env.AERORISQ_KEEP_ALIVE
  delete process.env.OLLAMA_UNLOAD_ON_SWITCH
  delete process.env.SGDA_LOCAL_FIRST
  delete process.env.IA_CIRCUIT_BREAKER_BASE_MS
  viderCacheLectureDocumentaire()
})

afterAll(() => {
  process.env = ENV_INITIAL
  global.fetch = FETCH_INITIAL
})

describe('P2 — streaming providers', () => {
  test('Ollama natif /api/chat : NDJSON stream:true, fragments transmis, TTFT et débit', async () => {
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string) => {
      if (String(url).endsWith('/api/chat')) {
        return reponseFlux([
          JSON.stringify({ model: 'mistral', message: { role: 'assistant', content: 'Bon' }, done: false }),
          JSON.stringify({ model: 'mistral', message: { role: 'assistant', content: 'jour' }, done: false }),
          JSON.stringify({
            model: 'mistral',
            message: { role: 'assistant', content: '' },
            done: true,
            prompt_eval_count: 10,
            eval_count: 2,
          }),
        ])
      }
      return reponseErreur(404, 'inattendu')
    })
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    const result = await p.callWithFallback(REQUETE, {
      localFirst: true,
      onToken: (texte: string) => tokens.push(texte),
    })

    expect(tokens).toEqual(['Bon', 'jour'])
    expect(result.content).toBe('Bonjour')
    expect(result.usage?.completion_tokens).toBe(2)

    const tentative = result.diagnostic?.tentatives[0]
    expect(tentative?.statut).toBe('succes')
    expect(typeof tentative?.premierTokenMs).toBe('number')
    expect(tentative?.tokensParSeconde).toBeGreaterThan(0)

    const indexChat = fetchMock.mock.calls.findIndex(c => String(c[0]).endsWith('/api/chat'))
    expect(indexChat).toBeGreaterThanOrEqual(0)
    const corps = corpsAppel(fetchMock, indexChat)
    expect(corps.stream).toBe(true)
    expect(corps.options.num_ctx).toBe(8192)
  })

  test('provider OpenAI-compatible : SSE `data: {...}` + [DONE] consommé en flux', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-test'
    const p = chargerProviders()

    const fetchMock = jest.fn(async () => reponseFlux([
      'data: {"model":"qwen","choices":[{"delta":{"content":"Bon"}}]}',
      'data: {"model":"qwen","choices":[{"delta":{"content":"jour"}}],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}',
      'data: [DONE]',
    ], { typeContenu: 'text/event-stream' }))
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    const result = await p.callWithFallback(REQUETE, {
      localFirst: false,
      onToken: (texte: string) => tokens.push(texte),
    })

    expect(tokens).toEqual(['Bon', 'jour'])
    expect(result.content).toBe('Bonjour')
    expect(result.usage?.completion_tokens).toBe(2)
    const corps = corpsAppel(fetchMock)
    expect(corps.stream).toBe(true)
  })
})

describe('P2 — fallback et annulation en flux', () => {
  test('bascule vers le provider suivant tant qu’aucun fragment n’a été émis', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-test'
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string) => {
      if (String(url).includes('api.groq.com')) return reponseErreur(500, 'panne groq')
      if (String(url).endsWith('/api/chat')) {
        return reponseFlux([
          JSON.stringify({ model: 'mistral', message: { role: 'assistant', content: 'Salut' }, done: false }),
          JSON.stringify({
            model: 'mistral',
            message: { role: 'assistant', content: '' },
            done: true,
            prompt_eval_count: 4,
            eval_count: 1,
          }),
        ])
      }
      return reponseErreur(404, 'inattendu')
    })
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    const result = await p.callWithFallback(REQUETE, {
      localFirst: false,
      onToken: (texte: string) => tokens.push(texte),
    })

    expect(result.provider).toBe('ollama')
    expect(tokens).toEqual(['Salut'])
    expect(result.content).toBe('Salut')
    const tentatives = result.diagnostic?.tentatives ?? []
    expect(tentatives.length).toBeGreaterThanOrEqual(2)
    expect(tentatives[0].statut).toBe('echec')
    expect(tentatives[tentatives.length - 1].statut).toBe('succes')
  })

  test('après le premier fragment, une panne de flux ne bascule pas sur un autre provider', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-test'
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string) => {
      if (String(url).includes('api.groq.com')) {
        return reponseFlux([
          'data: {"choices":[{"delta":{"content":"Partiel"}}]}',
          'data: {"error":"panne flux en cours"}',
        ], { typeContenu: 'text/event-stream' })
      }
      return reponseFlux([
        JSON.stringify({ message: { content: 'Ne doit pas arriver' }, done: true }),
      ])
    })
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    await expect(p.callWithFallback(REQUETE, {
      localFirst: false,
      onToken: (texte: string) => tokens.push(texte),
    })).rejects.toThrow(/flux interrompu/i)

    expect(tokens).toEqual(['Partiel'])
    expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/api/chat'))).toBe(false)
  })

  test('annulation utilisateur en cours de flux : AbortError, aucune bascule provider', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-test'
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string) => {
      if (String(url).includes('api.groq.com')) {
        return reponseFlux([
          'data: {"choices":[{"delta":{"content":"Début"}}]}',
          'data: {"choices":[{"delta":{"content":"Suite"}}]}',
          'data: [DONE]',
        ], { typeContenu: 'text/event-stream' })
      }
      return reponseFlux([
        JSON.stringify({ message: { content: 'Ne doit pas arriver' }, done: true }),
      ])
    })
    ;(global as any).fetch = fetchMock

    const controleur = new AbortController()
    const tokens: string[] = []
    let erreur: any
    try {
      await p.callWithFallback(REQUETE, {
        localFirst: false,
        signal: controleur.signal,
        onToken: (texte: string) => {
          tokens.push(texte)
          controleur.abort()
        },
      })
    } catch (e) {
      erreur = e
    }

    expect(erreur?.name).toBe('AbortError')
    expect(tokens).toEqual(['Début'])
    expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/api/chat'))).toBe(false)
    expect(erreur?.diagnostic?.tentatives?.some((t: any) => t.statut === 'annule')).toBe(true)
  })
})

describe('P2 — client IA en flux NDJSON', () => {
  test('aiClient.call stream:true consomme progress/token/done et transmet les fragments', async () => {
    const fetchMock = jest.fn(async () => reponseFlux([
      JSON.stringify({ type: 'progress', phase: 'generation', label: 'Génération de la réponse…' }),
      JSON.stringify({ type: 'token', delta: 'Bon' }),
      JSON.stringify({ type: 'token', delta: 'jour' }),
      JSON.stringify({
        type: 'done',
        content: 'Bonjour',
        model: 'mistral',
        provider: 'ollama',
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
        tache: 'copilote_document',
        confidentialite: 'confidentiel',
        local: true,
        dureeMs: 950,
      }),
    ]))
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    const progressions: Array<{ phase: string; label?: string }> = []
    const result = await aiClient.call({
      systemPrompt: 'sys',
      userMessage: 'question',
      stream: true,
      onToken: (texte: string) => tokens.push(texte),
      onProgression: (progression) => progressions.push(progression),
    })

    expect(result.ok).toBe(true)
    expect(result.content).toBe('Bonjour')
    expect(result.usage?.completion_tokens).toBe(2)
    expect(result.modele).toBe('mistral')
    expect(result.fournisseur).toBe('ollama')
    expect(result.dureeMs).toBe(950)
    expect(tokens).toEqual(['Bon', 'jour'])
    expect(progressions[0]).toEqual({ phase: 'generation', label: 'Génération de la réponse…' })

    const corps = corpsAppel(fetchMock)
    expect(corps.stream).toBe(true)
  })

  test('un événement error en cours de flux renvoie un échec sans exposer de contenu tronqué', async () => {
    const fetchMock = jest.fn(async () => reponseFlux([
      JSON.stringify({ type: 'progress', phase: 'generation' }),
      JSON.stringify({ type: 'token', delta: 'Partiel' }),
      JSON.stringify({ type: 'error', error: 'Flux coupé', code: 'ALL_PROVIDERS_FAILED' }),
    ]))
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    const result = await aiClient.call({
      systemPrompt: 'sys',
      userMessage: 'question',
      stream: true,
      onToken: (texte: string) => tokens.push(texte),
    })

    expect(result.ok).toBe(false)
    expect(result.content).toBe('')
    expect(result.error).toBe('Flux coupé')
    expect(tokens).toEqual(['Partiel'])
  })

  test('lignes NDJSON coupées entre deux chunks : reconstruction puis diffusion complète', async () => {
    const fetchMock = jest.fn(async () => reponseFluxChunks([
      '{"type":"token","del',
      'ta":"Bon"}\n{"type":"token","del',
      'ta":"jour"}\n{"type":"done","content":"Bonjour",',
      '"model":"mistral","provider":"ollama"}',
    ]))
    ;(global as any).fetch = fetchMock

    const tokens: string[] = []
    const result = await aiClient.call({
      systemPrompt: 'sys',
      userMessage: 'question',
      stream: true,
      onToken: (texte: string) => tokens.push(texte),
    })

    expect(result.ok).toBe(true)
    expect(result.content).toBe('Bonjour')
    expect(tokens).toEqual(['Bon', 'jour'])
  })

  test('annulation utilisateur pendant l’attente d’un chunk : annule=true, pas de réponse tronquée', async () => {
    const controleur = new AbortController()
    const premierChunk = encodeur.encode('{"type":"token","delta":"Début"}\n')
    let premier = true
    let liberer: (() => void) | null = null
    const lecteur = {
      read() {
        if (premier) {
          premier = false
          return Promise.resolve({ done: false, value: premierChunk })
        }
        return new Promise((resolve) => {
          liberer = () => resolve({ done: true, value: undefined })
          controleur.abort()
        })
      },
      async cancel() { liberer?.(); liberer = null },
      releaseLock() { /* no-op */ },
    }
    ;(global as any).fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: (nom: string) => nom.toLowerCase() === 'content-type' ? 'application/x-ndjson' : null },
      body: { getReader: () => lecteur },
    }))

    const tokens: string[] = []
    const result = await aiClient.call({
      systemPrompt: 'sys',
      userMessage: 'question',
      stream: true,
      signal: controleur.signal,
      onToken: (texte: string) => tokens.push(texte),
    })

    expect(result.ok).toBe(false)
    expect(result.annule).toBe(true)
    expect(result.content).toBe('')
    expect(tokens).toEqual(['Début'])
  })

  test('sans onToken : aucun stream envoyé, comportement JSON historique inchangé', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ content: 'ok' }),
    }))
    ;(global as any).fetch = fetchMock

    const result = await aiClient.call({ systemPrompt: 'sys', userMessage: 'question' })
    expect(result.ok).toBe(true)
    expect(result.content).toBe('ok')
    const corps = corpsAppel(fetchMock)
    expect(corps).not.toHaveProperty('stream')
  })
})

describe('P2 — copilote : streaming opt-in et progression', () => {
  test('repondre transmet onToken/stream au fournisseur et signale les phases', async () => {
    const espion = jest.spyOn(aiClient, 'call').mockImplementation(async (options: any) => {
      if (options.stream && options.onToken) {
        options.onToken('Bon')
        options.onToken('jour')
      }
      return { content: 'Bonjour', ok: true, usage: { completion_tokens: 2 } }
    })

    const tokens: string[] = []
    const progressions: Array<{ phase: string; label?: string }> = []
    const texte = await copiloteAgent.repondre({
      question: 'Question P2 streaming opt-in — réponse courte unique.',
      historique: [],
      onToken: (texte) => tokens.push(texte),
      onProgression: (progression) => progressions.push(progression),
    })

    expect(texte).toBe('Bonjour')
    expect(tokens).toEqual(['Bon', 'jour'])
    const phases = progressions.map(p => p.phase)
    expect(phases).toContain('redaction')
    expect(phases).toContain('termine')

    expect(espion).toHaveBeenCalledTimes(1)
    const options = espion.mock.calls[0][0] as any
    expect(options.stream).toBe(true)
    expect(typeof options.onToken).toBe('function')
    expect(typeof options.onProgression).toBe('function')
    espion.mockRestore()
  })

  test('sans onToken : la requête du copilote reste non-streaming (zéro régression)', async () => {
    const espion = jest.spyOn(aiClient, 'call').mockResolvedValue({
      content: 'Réponse directe',
      ok: true,
      usage: { completion_tokens: 2 },
    })

    const texte = await copiloteAgent.repondre({
      question: 'Question P2 sans flux — réponse directe unique.',
      historique: [],
    })

    expect(texte).toBe('Réponse directe')
    const options = espion.mock.calls[0][0] as any
    expect(options).not.toHaveProperty('stream')
    expect(options).not.toHaveProperty('onToken')
    expect(options).not.toHaveProperty('onProgression')
    espion.mockRestore()
  })

  test('lecture intégrale d’un document long : progression par partie', async () => {
    const espion = jest.spyOn(aiClient, 'call').mockResolvedValue({
      content: 'Fait du lot.',
      ok: true,
      usage: { completion_tokens: 5 },
    })
    const piece = {
      id: 'p-progression',
      nom: 'gros.pdf',
      texte: Array.from({ length: 4 }, (_, i) => `Partie ${i + 1} : ${'z'.repeat(8980)}`).join(''),
      statutLecture: 'ok' as const,
    }

    const progressions: Array<{ phase: string; label?: string }> = []
    await preparerContextePieces(
      [piece],
      'Analyse ce document en entier.',
      6000,
      undefined,
      (progression) => progressions.push(progression),
    )

    const phases = progressions.map(p => p.phase)
    expect(phases).toContain('lecture_integrale')
    expect(phases.filter(p => p === 'lecture_lot').length).toBeGreaterThanOrEqual(1)
    expect(progressions.some(p => /partie/i.test(p.label || ''))).toBe(true)
    espion.mockRestore()
  })
})

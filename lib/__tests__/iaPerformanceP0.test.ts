// lib/__tests__/iaPerformanceP0.test.ts
// Phase P0 performance IA : budgets adaptatifs, 429 non bloquant, circuit
// breaker, annulation réelle, confidentialité (cloud bloqué) et gestion
// mémoire Ollama (num_ctx / keep_alive).

const ENV_INITIAL = { ...process.env }

/** Charge un module providers frais (isole les caches/maps internes). */
function chargerProviders(): typeof import('../ia/providers') {
  let mod: typeof import('../ia/providers') | undefined
  jest.isolateModules(() => {
    mod = require('../ia/providers')
  })
  return mod!
}

function reponseJson(content: string, extra: Record<string, unknown> = {}): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({
      model: 'modele-test',
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      ...extra,
    }),
    text: async () => JSON.stringify({ content }),
  } as unknown as Response
}

function reponseOllamaNatif(content: string): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({
      model: 'modele-test',
      message: { role: 'assistant', content },
      prompt_eval_count: 10,
      eval_count: 5,
    }),
    text: async () => JSON.stringify({ message: { content } }),
  } as unknown as Response
}

const REQUETE = {
  messages: [{ role: 'user', content: 'Bonjour, synthèse courte.' }],
  max_tokens: 400,
}

beforeEach(() => {
  process.env = { ...ENV_INITIAL }
  // Par défaut : aucun provider réel (chaque test active ce qui le concerne).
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
})

afterAll(() => {
  process.env = ENV_INITIAL
})

describe('P0 — budgets et gestion mémoire Ollama', () => {
  test('budgets par défaut : cloud 20 s, local adaptatif plafonné à 120 s', () => {
    const p = chargerProviders()
    expect(p.CLOUD_BUDGET_MS).toBe(20000)
    expect(p.LOCAL_BUDGET_MS).toBe(120000)
    expect(p.LOCAL_BUDGET_EXTRACTION_MS).toBe(60000)

    // Extraction / libellé court <= 700 tokens → 60 s
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 400 })).toBe(60000)
    // Réponse moyenne <= 2048 tokens → 90 s
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 1500 })).toBe(90000)
    // Synthèse > 2048 tokens → 120 s
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 4096 })).toBe(120000)
    // Override explicite plafonné au budget global
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 4096 }, 900000)).toBe(120000)
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 4096 }, 30000)).toBe(30000)
  })

  test('NEXT_PUBLIC_LOCAL_BUDGET_MS s’applique à toutes les requêtes (surcharge)', () => {
    process.env.NEXT_PUBLIC_LOCAL_BUDGET_MS = '45000'
    const p = chargerProviders()
    expect(p.LOCAL_BUDGET_MS).toBe(45000)
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 400 })).toBe(45000)
    expect(p.budgetLocalPourRequete({ messages: [], max_tokens: 4096 })).toBe(45000)
  })

  test('num_ctx Ollama : 8192 par défaut, surchargeable et borné', () => {
    let p = chargerProviders()
    expect(p.numCtxOllama()).toBe(8192)

    process.env.OLLAMA_NUM_CTX = '4096'
    p = chargerProviders()
    expect(p.numCtxOllama()).toBe(4096)

    process.env.OLLAMA_NUM_CTX = '10'
    p = chargerProviders()
    expect(p.numCtxOllama()).toBe(512)

    process.env.OLLAMA_NUM_CTX = '999999'
    p = chargerProviders()
    expect(p.numCtxOllama()).toBe(131072)
  })

  test('keep_alive Ollama : 10 min par défaut', () => {
    const p = chargerProviders()
    expect(p.keepAliveOllama()).toBe('10m')
  })
})

describe('P0 — circuit breaker par couple provider/modèle', () => {
  test('TTL exponentiel 30 s → plafonné à 5 min, fermeture sur succès', () => {
    const cb = require('../ia/circuitBreaker') as typeof import('../ia/circuitBreaker')
    cb.reinitialiserCircuits()
    const t0 = 1_000_000

    expect(cb.etatCircuit('groq_0', 'm1', t0).ouvert).toBe(false)
    expect(cb.marquerCircuitEchec('groq_0', 'm1', 'timeout', t0)).toBe(30_000)
    expect(cb.etatCircuit('groq_0', 'm1', t0 + 1000).ouvert).toBe(true)
    expect(cb.etatCircuit('groq_0', 'm1', t0 + 30_001).ouvert).toBe(false) // half-open

    expect(cb.marquerCircuitEchec('groq_0', 'm1', 'timeout', t0 + 30_001)).toBe(60_000)
    expect(cb.marquerCircuitEchec('groq_0', 'm1', 'timeout', t0 + 90_002)).toBe(120_000)
    expect(cb.marquerCircuitEchec('groq_0', 'm1', 'timeout', t0 + 210_003)).toBe(240_000)
    expect(cb.marquerCircuitEchec('groq_0', 'm1', 'timeout', t0 + 450_004)).toBe(300_000)
    expect(cb.marquerCircuitEchec('groq_0', 'm1', 'timeout', t0 + 750_005)).toBe(300_000)

    // Clé modèle distincte : un modèle de repli n'est pas bloqué par l'autre.
    expect(cb.etatCircuit('groq_0', 'm2', t0 + 1000).ouvert).toBe(false)

    cb.fermerCircuit('groq_0', 'm1')
    expect(cb.etatCircuit('groq_0', 'm1', t0 + 1000).ouvert).toBe(false)
  })

  test('un provider qui vient de timeouter est sauté sans nouvelle requête réseau', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-test'
    process.env.IA_CIRCUIT_BREAKER_BASE_MS = '30000'
    const p = chargerProviders()

    const fetchMock = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    ;(global as any).fetch = fetchMock

    await expect(p.callWithFallback(REQUETE, { localFirst: false, cloudBudgetMs: 5000 }))
      .rejects.toThrow(/Tous les providers LLM ont échoué/)
    const appelsApresEchec = fetchMock.mock.calls.length
    expect(appelsApresEchec).toBeGreaterThan(0)

    // 2e appel immédiat : circuits ouverts → aucune requête réseau supplémentaire.
    await expect(p.callWithFallback(REQUETE, { localFirst: false, cloudBudgetMs: 5000 }))
      .rejects.toThrow(/circuit ouvert/)
    expect(fetchMock.mock.calls.length).toBe(appelsApresEchec)
  })
})

describe('P0 — 429 non bloquant : provider mis en pause, bascule immédiate', () => {
  test('Retry-After: 60 ignoré — le provider suivant répond sans attente', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-groq'
    process.env.IA_ENABLE_OPENROUTER = 'true'
    process.env.OPENROUTER_API_KEY = 'cle-openrouter'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string) => {
      if (String(url).includes('groq.com')) {
        return {
          ok: false,
          status: 429,
          headers: new Headers({ 'retry-after': '60' }),
          text: async () => 'rate limited',
          json: async () => ({}),
        } as unknown as Response
      }
      return reponseJson('Réponse du provider suivant')
    })
    ;(global as any).fetch = fetchMock

    const debut = Date.now()
    const result = await p.callWithFallback(REQUETE, { localFirst: false, cloudBudgetMs: 15000 })
    const duree = Date.now() - debut

    expect(result.content).toBe('Réponse du provider suivant')
    expect(result.provider).toBe('openrouter_0')
    // Aucune attente Retry-After (60 s) : bascule quasi immédiate.
    expect(duree).toBeLessThan(2000)
    expect(p.quotaEnPause('groq_0')).toBe(true)
    // Le jumeau groq_fallback_0 partage le quota → sauté lui aussi.
    const urls = fetchMock.mock.calls.map(c => String(c[0]))
    expect(urls.filter(u => u.includes('groq.com'))).toHaveLength(1)
    const diag = result.diagnostic!
    expect(diag.tentatives.some(t => t.provider === 'groq_0' && t.codeHttp === 429)).toBe(true)
    expect(diag.tentatives.some(t => t.provider === 'groq_fallback_0' && t.statut === 'ignore')).toBe(true)
  })
})

describe('P0 — confidentialité : cloud jamais appelé si non autorisé', () => {
  test('autoriserCloud=false : seuls les moteurs locaux sont appelés', async () => {
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-groq-ne-doit-pas-sortir'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => (
      String(url).endsWith('/api/chat')
        ? reponseOllamaNatif('réponse locale')
        : reponseJson('réponse locale')
    ))
    ;(global as any).fetch = fetchMock

    const result = await p.callWithFallback(REQUETE, {
      autoriserCloud: false,
      localFirst: true,
    })
    expect(result.content).toBe('réponse locale')
    const urls = fetchMock.mock.calls.map(c => String(c[0]))
    expect(urls.length).toBeGreaterThan(0)
    for (const u of urls) {
      expect(u).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):11434\//)
      expect(u).not.toContain('groq.com')
    }
    // La requête locale passe par /api/chat natif avec num_ctx borné et keep_alive.
    const appelChat = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/api/chat'))
    expect(appelChat).toBeTruthy()
    const corps = JSON.parse(String((appelChat![1] as RequestInit).body))
    expect(corps.options.num_ctx).toBe(8192)
    expect(corps.keep_alive).toBe('10m')
    expect(corps.stream).toBe(false)
  })

  test('Ollama natif : OLLAMA_NUM_CTX surchargé respecté dans options.num_ctx', async () => {
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    process.env.OLLAMA_NUM_CTX = '4096'
    const p = chargerProviders()

    const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => (
      String(url).endsWith('/api/chat')
        ? reponseOllamaNatif('ok')
        : reponseJson('ok')
    ))
    ;(global as any).fetch = fetchMock

    const resultNatif = await p.callWithFallback(REQUETE, { localFirst: true })
    expect(resultNatif.content).toBe('ok')
    const appelChat = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/api/chat'))
    expect(appelChat).toBeTruthy()
    const corps = JSON.parse(String((appelChat![1] as RequestInit).body))
    expect(corps.options.num_ctx).toBe(4096)
    // La réponse native est ré-emballée au format OpenAI pour la boucle commune.
    expect(corps.format).toBeUndefined()
  })

  test('aucun moteur local disponible + cloud interdit → erreur de politique, zéro appel réseau', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-groq'
    const p = chargerProviders()
    const fetchMock = jest.fn()
    ;(global as any).fetch = fetchMock

    await expect(p.callWithFallback(REQUETE, { autoriserCloud: false, localFirst: true }))
      .rejects.toThrow(/Politique IA : aucun provider autorisé/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('P0 — annulation réelle et budget local', () => {
  test('signal avorté en cours de requête : rejet AbortError immédiat, tentative marquée annule', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-groq'
    const p = chargerProviders()

    const fetchMock = jest.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal
      if (signal?.aborted) {
        reject(new DOMException('aborted', 'AbortError'))
        return
      }
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    }))
    ;(global as any).fetch = fetchMock

    const controleur = new AbortController()
    const debut = Date.now()
    const promesse = p.callWithFallback(REQUETE, {
      localFirst: false,
      cloudBudgetMs: 15000,
      signal: controleur.signal,
    })
    setTimeout(() => controleur.abort(), 30)

    let erreur: any
    try { await promesse } catch (e) { erreur = e }
    const duree = Date.now() - debut
    expect(erreur?.name).toBe('AbortError')
    expect(duree).toBeLessThan(1000)
    expect(erreur?.diagnostic?.tentatives?.some((t: any) => t.statut === 'annule')).toBe(true)
  })

  test('signal déjà avorté : aucun appel réseau', async () => {
    process.env.IA_ENABLE_GROQ = 'true'
    process.env.GROQ_API_KEY = 'cle-groq'
    const p = chargerProviders()
    const fetchMock = jest.fn()
    ;(global as any).fetch = fetchMock
    const controleur = new AbortController()
    controleur.abort()

    await expect(p.callWithFallback(REQUETE, { localFirst: false, signal: controleur.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('budget local dépassé : la requête s’arrête au budget, pas au-delà', async () => {
    process.env.IA_ENABLE_OLLAMA = 'true'
    process.env.OLLAMA_URL = 'http://localhost:11434'
    const p = chargerProviders()

    const fetchMock = jest.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    }))
    ;(global as any).fetch = fetchMock

    const debut = Date.now()
    let erreur: any
    try {
      await p.callWithFallback(REQUETE, { localFirst: true, localBudgetMs: 1200 })
    } catch (e) { erreur = e }
    const duree = Date.now() - debut

    expect(erreur?.diagnostic?.budgetLocalMs).toBe(1200)
    // Timeout du provider à ~1,2 s (puis fallback ollama_fallback éventuel
    // ignorant car budget épuisé) — jamais les 240 s historiques.
    expect(duree).toBeLessThan(3000)
    expect(erreur?.diagnostic?.tentatives?.some((t: any) => /timeout/.test(t.raison || ''))).toBe(true)
  })
})

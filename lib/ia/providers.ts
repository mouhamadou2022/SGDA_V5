// lib/ia/providers.ts
// Multi-provider LLM client avec fallback multi-clés (env → Supabase)
// Utilisé par toutes les routes API IA

import {
  etatCircuit,
  fermerCircuit,
  marquerCircuitEchec,
} from './circuitBreaker'

export interface LLMRequest {
  model?: string
  messages: Array<{ role: string; content: string }>
  temperature?: number
  max_tokens?: number
  top_p?: number
  response_format?: { type: 'json_object' }
  /** Réflexion qwen3 côté local (défaut false). Ignoré par les clouds. */
  think?: boolean
  /**
   * Mode flux (interne) : positionné par callWithFallback quand un `onToken`
   * est fourni. Les providers OpenAI-compat et Ollama natif renvoient alors
   * SSE / NDJSON au lieu d'un unique objet JSON.
   */
  stream?: boolean
}

export interface LLMResponse {
  content: string
  model: string
  provider: string
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
}

/** Trace par tentative provider (sans contenu de prompt — journalisable). */
export interface TentativeProviderDiagnostic {
  provider: string
  modele: string
  mode: 'local' | 'cloud'
  statut: 'succes' | 'echec' | 'ignore' | 'annule'
  dureeMs?: number
  codeHttp?: number
  raison?: string
  /** Mode flux : latence avant le premier fragment émis (ms, depuis le début de la tentative). */
  premierTokenMs?: number
  /** Mode flux : débit de génération (tokens de sortie / durée totale de la tentative). */
  tokensParSeconde?: number
}

/** Diagnostic de routage/exécution (observabilité par phase). */
export interface DiagnosticFallback {
  routageMs: number
  tentatives: TentativeProviderDiagnostic[]
  providersCandidats: number
  providersFiltres: number
  budgetCloudMs: number
  budgetLocalMs: number
}

/** Options de politique passées par l'AI Gateway (souveraineté / confidentialité). */
export interface LLMFallbackOptions {
  /** true = local avant cloud ; false = cloud avant local. Défaut : true. */
  localFirst?: boolean
  /** false = aucun provider cloud autorisé (local uniquement). */
  autoriserCloud?: boolean
  /** Force le local uniquement (équivalent à autoriserCloud=false). */
  localOnly?: boolean
  /** Liste blanche de préfixes providers (ex. ['ollama','aerorisq']). */
  providersAutorises?: string[]
  /** Signal d'annulation (client débranché / action utilisateur). */
  signal?: AbortSignal
  /**
   * Streaming : chaque fragment de texte est transmis dès réception. Le
   * résultat final (`content`) reste complet. Un basculement de provider n'a
   * lieu que tant qu'aucun fragment n'a été émis.
   */
  onToken?: (texte: string) => void
  /** Surcharges de budget (ms) ; jamais supérieures au plafond global local. */
  localBudgetMs?: number
  cloudBudgetMs?: number
}

export class AnnulationRequeteIAError extends Error {
  diagnostic?: DiagnosticFallback
  constructor(message = 'Requête IA annulée') {
    super(message)
    this.name = 'AbortError'
  }
}

export function estErreurAnnulation(err: unknown): boolean {
  if (!err) return false
  const e = err as { name?: string; code?: string; message?: string }
  return e.name === 'AbortError'
    || e.name === 'TimeoutError'
    || e.code === 'ABORT_ERR'
    || /aborted|annul[ée]e?|requ[êe]te annul[ée]e/i.test(String(e.message ?? ''))
}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const GOOGLE_AI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions'
const MISTRAL_URL = 'https://api.mistral.ai/v1/chat/completions'
const HF_URL = 'https://api-inference.huggingface.co/v1/chat/completions'
const OLLAMA_URL = 'http://localhost:11434/v1/chat/completions'
const AERORISQ_URL = process.env.AERORISQ_API_URL // IA maison — serveur d'inférence propre

// Modèles Groq VÉRIFIÉS EN DIRECT sur le compte actuel (GET /models + appel
// réel le 2026-09-30) : Groq a retiré llama-3.3-70b-versatile, llama-3.1-8b-instant
// ET groq/compound-mini + groq/compound (404 model_not_found).
// qwen/qwen3.8-27b (id exact renvoyé par l'API) répond sans reasoning parasite ;
// openai/gpt-oss-20b répond aussi (reasoning court, contenu présent) en repli.
const GROQ_PRIMARY = 'qwen/qwen3.8-27b'
const GROQ_FALLBACK_MODEL = 'openai/gpt-oss-20b'
// 2026-10 : qwen/qwen3.8-27b:free retiré (404 « use qwen/qwen3.8-27b » payant)
// + deepseek/deepseek-chat en 402 permanent (zéro crédit). Remplacés par des
// :free EXISTANTS vérifiés le 2026-10-05 (liste /models + ping réel) — le
// gratuit OpenRouter tourne vite (429/vides) : la pause auto absorbe.
// Si le compte reste à zéro crédit durablement : IA_ENABLE_OPENROUTER=false.
const OPENROUTER_PRIMARY = 'google/gemma-4-26b-a4b-it:free'
const OPENROUTER_FALLBACK = 'google/gemma-4-31b-it:free'
const GOOGLE_PRIMARY = 'gemini-2.5-flash'
// 2026-10 : gemini-2.0-flash retiré par Google (404 « no longer available »,
// consigne : gemini-3.8-flash). Si ce successeur échoue aussi, la pause auto
// sur 404 contient l'erreur sans casser la chaîne.
const GOOGLE_FALLBACK = 'gemini-3.8-flash'
const DEEPSEEK_PRIMARY = 'deepseek-chat'
const DEEPSEEK_FALLBACK = 'deepseek-chat'
const MISTRAL_PRIMARY = 'mistral-large-latest'
const MISTRAL_FALLBACK = 'mistral-small-latest'
const HF_PRIMARY = 'mistralai/Mistral-7B-Instruct-v0.3'
const HF_FALLBACK = 'HuggingFaceH4/zephyr-7b-beta'
const OLLAMA_PRIMARY = 'mistral'
const OLLAMA_FALLBACK = 'llama3.2'
const AERORISQ_PRIMARY = process.env.AERORISQ_MODEL || 'mistral' // modèle de l'IA maison AERORISQ (Ollama par défaut)

// ── Gestion mémoire Ollama (CPU / 16 Go RAM, un seul modèle à la fois) ──
// Sans num_ctx explicite, qwen3:4b demande ~38 Go de buffer et échoue en OOM.
// 8192 couvre le garde-fou client (6000 tokens d'entrée) avec de la marge ;
// surchargeable via OLLAMA_NUM_CTX / AERORISQ_NUM_CTX.
function envEntierPositif(cle: string): number | undefined {
  const v = process.env[cle]
  const n = v ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined
}
export function numCtxOllama(): number {
  return Math.min(
    131072,
    Math.max(512, envEntierPositif('OLLAMA_NUM_CTX') ?? envEntierPositif('AERORISQ_NUM_CTX') ?? 8192),
  )
}
// Durée de rétention du modèle en mémoire après un appel. Réduite par défaut
// (10 min au lieu de 30) pour limiter la pression mémoire ; surchargeable.
export function keepAliveOllama(): string {
  return process.env.OLLAMA_KEEP_ALIVE || process.env.AERORISQ_KEEP_ALIVE || '10m'
}
function dechargerModeleSurSwitch(): boolean {
  const v = process.env.OLLAMA_UNLOAD_ON_SWITCH
  if (v === undefined) return true
  return !['false', '0', 'non', 'no', 'off'].includes(v.trim().toLowerCase())
}
// Dernier modèle utilisé par origin Ollama : lors d'un changement de modèle
// (ex. extraction rapide → synthèse forte), l'ancien est déchargé pour éviter
// deux modèles résidents simultanés sur une machine à 16 Go.
const derniersModelesLocaux = new Map<string, string>()
async function preparerModeleLocal(chatUrl: string, modele: string): Promise<void> {
  let origin: string
  try { origin = new URL(chatUrl).origin } catch { return }
  const precedent = derniersModelesLocaux.get(origin)
  if (precedent && precedent !== modele && dechargerModeleSurSwitch()) {
    try {
      const base = chatUrl.replace(/\/v1\/chat\/completions\/?$/, '')
      await fetch(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: precedent, keep_alive: 0 }),
        signal: AbortSignal.timeout(3000),
      })
    } catch { /* best-effort : un déchargement raté ne bloque jamais l'appel */ }
  }
  derniersModelesLocaux.set(origin, modele)
}

// ── Désactivation explicite des providers ─────────────────────────────
// Un provider (service cloud) n'est essayé QUE s'il est explicitement activé
// via IA_ENABLE_<SERVICE>=true dans l'environnement. Sans drapeau, il ne sera
// JAMAIS appelé → zéro latence ajoutée par les API mortes / payantes.
// Par défaut seuls AERORISQ et Groq sont actifs pendant la phase de test.
export function isProviderEnabled(service: string): boolean {
  const flag = process.env[`IA_ENABLE_${service.toUpperCase()}`]
  if (flag !== undefined) return flag.trim().toLowerCase() === 'true'
  // Valeurs par défaut : AERORISQ, Groq et Ollama local actifs, le reste inactif.
  // Ollama local est le socle souverain : toujours tentable (IA_ENABLE_OLLAMA=false
  // pour le désactiver explicitement).
  return service === 'aerorisq' || service === 'groq' || service === 'ollama'
}

interface KeyEntry {
  key_value: string
  fallback_order: number
  is_active: boolean
}

type ProviderCall = (apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal) => Promise<Response>

const apiFetch = (url: string, apiKey: string | null, body: LLMRequest, model: string, signal?: AbortSignal, extraBody?: Record<string, unknown>): Promise<Response> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const payload: Record<string, unknown> = { ...body, ...extraBody, model }
  // Champs Ollama uniquement (think, keep_alive) : les endpoints OpenAI
  // stricts (Google…) les rejettent en 400 « Unknown name ». On ne les envoie
  // que si l'appelant les a explicitement demandés (chemins Ollama/AERORISQ
  // local) — jamais par héritage du LLMRequest vers un cloud.
  if (!extraBody || !('think' in extraBody)) delete payload.think
  if (!extraBody || !('keep_alive' in extraBody)) delete payload.keep_alive
  if (!extraBody || !('num_ctx' in extraBody)) delete payload.num_ctx
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal })
}

async function callGroq(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  return apiFetch(GROQ_URL, apiKey, body, model, signal)
}

async function callOpenRouter(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  return fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://sgda.anacim.sn', 'X-Title': 'SGDA ANACIM' },
    body: JSON.stringify({ ...body, model }),
    signal,
  })
}

async function callGoogle(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  return apiFetch(GOOGLE_AI_URL, apiKey, body, model, signal)
}

async function callDeepSeek(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  return apiFetch(DEEPSEEK_URL, apiKey, body, model, signal)
}

async function callMistral(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  return apiFetch(MISTRAL_URL, apiKey, body, model, signal)
}

async function callHuggingFace(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  return apiFetch(HF_URL, apiKey, body, model, signal)
}

async function callCloudflare(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  if (!accountId) throw new Error('CLOUDFLARE_ACCOUNT_ID non configuré')
  return apiFetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`, apiKey, body, model, signal)
}

/**
 * URLs Ollama à essayer : le cas classique est `localhost` résolu en ::1
 * (IPv6) alors qu'Ollama n'écoute que 127.0.0.1 (IPv4), ou l'inverse.
 * Même règle que le pilote (variantesUrlOllama) — configurable via
 * OLLAMA_URL ou NEXT_PUBLIC_OLLAMA_URL.
 */
/**
 * Partition stable local-d'abord (SGDA_LOCAL_FIRST) : les providers locaux
 * (Ollama, AERORISQ local) devant, le cloud en secours. Ordre relatif conservé.
 */
export function estProviderLocalNom(nom: string, aerorisqEstLocal: boolean): boolean {
  return nom.startsWith('ollama') || (nom.startsWith('aerorisq') && aerorisqEstLocal)
}

export function ordonnerProvidersLocalFirst<T extends { name: string }>(
  providers: T[],
  aerorisqEstLocal: boolean,
): T[] {
  const estLocal = (nom: string) => estProviderLocalNom(nom, aerorisqEstLocal)
  return [...providers.filter(p => estLocal(p.name)), ...providers.filter(p => !estLocal(p.name))]
}

/**
 * Applique la politique de souveraineté (localOnly / cloud interdit / liste
 * blanche providers) à la chaîne construite. Fonction pure, testée.
 */
export function filtrerProvidersSelonPolitique<T extends { name: string }>(
  providers: T[],
  options: {
    aerorisqEstLocal: boolean
    localOnly?: boolean
    autoriserCloud?: boolean
    providersAutorises?: string[]
  },
): T[] {
  const localOnly = options.localOnly === true || options.autoriserCloud === false
  let resultat = localOnly
    ? providers.filter(p => estProviderLocalNom(p.name, options.aerorisqEstLocal))
    : [...providers]

  if (options.providersAutorises && options.providersAutorises.length > 0) {
    const prefixes = options.providersAutorises
      .map(p => p.trim().toLowerCase())
      .filter(Boolean)
    resultat = resultat.filter((p) => {
      const nom = p.name.toLowerCase()
      return prefixes.some(pref =>
        nom === pref || nom.startsWith(`${pref}_`) || nom.startsWith(pref),
      )
    })
  }
  return resultat
}

export function urlsOllama(): string[] {
  const brut = process.env.OLLAMA_URL || process.env.NEXT_PUBLIC_OLLAMA_URL || OLLAMA_URL
  const base = brut.replace(/\/v1\/chat\/completions\/?$/, '').replace(/\/+$/, '')
  const variantes = [base]
  if (base.includes('localhost')) variantes.push(base.replace('localhost', '127.0.0.1'))
  else if (base.includes('127.0.0.1')) variantes.push(base.replace('127.0.0.1', 'localhost'))
  return variantes.map(v => `${v}/v1/chat/completions`)
}

async function callOllama(_apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  // keep_alive : voir note dans callAerorisq (même objectif warm-up local).
  // think:false : qwen3 réfléchit sinon en cachette (minutes sur CPU) —
  // ignoré sans effet par les versions qui ne le supportent pas.
  let derniere: Response | null = null
  let derniereErreur: unknown = null
  for (const url of urlsOllama()) {
    try {
      await preparerModeleLocal(url, model)
      const res = await apiFetchOllamaNatif(url, null, body, model, signal)
      if (res.ok) return res
      derniere = res
    } catch (e) {
      derniereErreur = e
      if (estErreurAnnulation(e)) break
    }
  }
  if (derniere) return derniere
  throw derniereErreur instanceof Error ? derniereErreur : new Error('Ollama injoignable (localhost et 127.0.0.1 essayés)')
}

// Ollama expose /api/chat (natif) et /v1/chat/completions (compat OpenAI).
// Seul le natif honore `num_ctx` / `keep_alive` / `think` : sur l'endpoint
// OpenAI-compat, `num_ctx` est ignoré et qwen3:4b retombe sur son contexte
// par défaut (~36 Go de buffer → OOM). On passe donc par /api/chat dès que
// l'URL est un endpoint Ollama compatible, et on ré-emballe la réponse au
// format OpenAI attendu par la boucle de fallback.
function urlNatifOllama(chatUrl: string): string | null {
  try {
    const u = new URL(chatUrl)
    if (!/\/v1\/chat\/completions\/?$/.test(u.pathname)) return null
    u.pathname = '/api/chat'
    return u.toString()
  } catch {
    return null
  }
}

function construireRequeteOllamaNatif(body: LLMRequest, model: string): Record<string, unknown> {
  const options: Record<string, unknown> = {
    num_ctx: numCtxOllama(),
    temperature: body.temperature ?? 0.3,
    top_p: body.top_p ?? 0.9,
    num_predict: body.max_tokens ?? 2048,
  }
  return {
    model,
    stream: body.stream === true,
    think: body.think ?? false,
    keep_alive: keepAliveOllama(),
    ...(body.response_format?.type === 'json_object' ? { format: 'json' } : {}),
    options,
    messages: body.messages.map(m => ({ role: m.role, content: m.content })),
  }
}

// Réponse synthétique minimale (mêmes champs que Response utilisés par la
// boucle de fallback) — évite de dépendre du constructeur global `Response`
// hors environnement Node.
function reponseSynthetique(statut: number, corps: string, entetes: Record<string, string> = {}): Response {
  const bas = new Map<string, string>()
  for (const [k, v] of Object.entries(entetes)) bas.set(k.toLowerCase(), v)
  return {
    ok: statut >= 200 && statut < 300,
    status: statut,
    headers: { get: (nom: string) => bas.get(String(nom).toLowerCase()) ?? null },
    text: async () => corps,
    json: async () => { try { return JSON.parse(corps) } catch { return {} } },
  } as unknown as Response
}

async function apiFetchOllamaNatif(
  chatUrl: string,
  apiKey: string | null,
  body: LLMRequest,
  model: string,
  signal?: AbortSignal,
): Promise<Response> {
  const natif = urlNatifOllama(chatUrl)
  if (!natif) {
    return apiFetch(chatUrl, apiKey, body, model, signal, {
      keep_alive: keepAliveOllama(),
      think: body.think ?? false,
      num_ctx: numCtxOllama(),
    })
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const res = await fetch(natif, {
    method: 'POST',
    headers,
    body: JSON.stringify(construireRequeteOllamaNatif(body, model)),
    signal,
  })
  // Mode flux : le corps NDJSON doit être consommé au fil de l'eau par
  // `consommerFluxLLM` — on renvoie la réponse brute sans `res.json()`
  // (qui échouerait sur plusieurs lignes JSON et attendrait la fin complète).
  if (body.stream === true) return res
  if (!res.ok) {
    const texte = await res.text().catch(() => '')
    const entetes: Record<string, string> = {
      'content-type': res.headers?.get?.('content-type') || 'application/json',
    }
    const retryAfter = res.headers?.get?.('retry-after')
    if (retryAfter) entetes['retry-after'] = retryAfter
    return reponseSynthetique(res.status, texte, entetes)
  }
  const data = await res.json().catch(() => ({}))
  const content = data?.message?.content ?? ''
  const aUsage = data?.prompt_eval_count != null || data?.eval_count != null
  const usage = aUsage
    ? {
        prompt_tokens: data.prompt_eval_count ?? 0,
        completion_tokens: data.eval_count ?? 0,
        total_tokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0),
      }
    : undefined
  return reponseSynthetique(
    200,
    JSON.stringify({
      model: data?.model || model,
      choices: [{ message: { content } }],
      usage,
    }),
    { 'content-type': 'application/json' },
  )
}

export interface ResultatFluxLLM {
  content: string
  model?: string
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
}

function extraireUsageFlux(obj: any): LLMResponse['usage'] | undefined {
  const u = obj?.usage
  if (u && typeof u === 'object') {
    const prompt = Number(u.prompt_tokens) || 0
    const completion = Number(u.completion_tokens) || 0
    if (prompt > 0 || completion > 0) {
      return {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: Number(u.total_tokens) || prompt + completion,
      }
    }
  }
  if (obj?.prompt_eval_count != null || obj?.eval_count != null) {
    const prompt = Number(obj.prompt_eval_count) || 0
    const completion = Number(obj.eval_count) || 0
    if (prompt > 0 || completion > 0) {
      return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion }
    }
  }
  return undefined
}

function extraireFragmentFlux(obj: any): { texte: string; modele?: string; usage?: LLMResponse['usage'] } {
  const choix = obj?.choices?.[0]
  const delta = choix?.delta?.content
  const messageOpenAi = choix?.message?.content
  const messageOllama = obj?.message?.content
  let texte = ''
  if (typeof delta === 'string') texte = delta
  else if (typeof messageOpenAi === 'string') texte = messageOpenAi
  else if (typeof messageOllama === 'string') texte = messageOllama
  const usage = extraireUsageFlux(obj)
  return {
    texte,
    ...(typeof obj?.model === 'string' && obj.model ? { modele: obj.model } : {}),
    ...(usage ? { usage } : {}),
  }
}

/**
 * Consomme une réponse LLM en flux : NDJSON Ollama natif (`/api/chat`) ou SSE
 * OpenAI-compat (`data: {...}` + `data: [DONE]`). Chaque fragment est transmis
 * à `onToken` ; le contenu complet, le modèle et l'usage éventuel sont
 * retournés à la fin. Un provider qui répond finalement en JSON classique est
 * accepté tel quel (fragment unique).
 */
export async function consommerFluxLLM(
  res: Response,
  onToken: (texte: string) => void,
  signal?: AbortSignal,
): Promise<ResultatFluxLLM> {
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  const typeContenu = (res.headers?.get?.('content-type') || '').toLowerCase()
  const lecteurDispo = !!res.body && typeof res.body.getReader === 'function'

  if (!lecteurDispo || typeContenu.includes('application/json')) {
    const data = await res.json().catch(() => ({}))
    if (data?.error) {
      const brut = data.error
      const msg = typeof brut === 'string' ? brut : (brut?.message || JSON.stringify(brut))
      throw new Error(String(msg).slice(0, 400))
    }
    const frag = extraireFragmentFlux(data)
    if (frag.texte) onToken(frag.texte)
    return {
      content: frag.texte,
      ...(frag.modele ? { model: frag.modele } : {}),
      ...(frag.usage ? { usage: frag.usage } : {}),
    }
  }

  let content = ''
  let modele: string | undefined
  let usage: LLMResponse['usage'] | undefined

  const traiterLigne = (ligneBrute: string) => {
    let t = ligneBrute.trim()
    if (!t || t.startsWith(':')) return
    if (t.startsWith('event:')) return
    if (t.startsWith('data:')) t = t.slice(5).trim()
    if (!t || t === '[DONE]') return
    let obj: any
    try {
      obj = JSON.parse(t)
    } catch {
      return // ligne partielle / heartbeat non JSON : ignorée
    }
    if (obj?.error) {
      const brut = obj.error
      const msg = typeof brut === 'string' ? brut : (brut?.message || JSON.stringify(brut))
      throw new Error(String(msg).slice(0, 400))
    }
    const frag = extraireFragmentFlux(obj)
    if (frag.modele) modele = frag.modele
    if (frag.usage) usage = frag.usage
    if (frag.texte) {
      content += frag.texte
      onToken(frag.texte)
    }
  }

  const lecteur = res.body!.getReader()
  const decodeur = new TextDecoder()
  let tampon = ''
  const annulerLecture = () => {
    lecteur.cancel().catch(() => undefined)
  }
  if (signal) {
    if (signal.aborted) {
      annulerLecture()
      throw new DOMException('aborted', 'AbortError')
    }
    signal.addEventListener('abort', annulerLecture, { once: true })
  }
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
      const { done, value } = await lecteur.read()
      if (done) break
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
      if (value) {
        tampon += decodeur.decode(value, { stream: true })
        const lignes = tampon.split(/\r?\n/)
        tampon = lignes.pop() ?? ''
        for (const ligne of lignes) traiterLigne(ligne)
      }
    }
    tampon += decodeur.decode()
    if (tampon.trim()) traiterLigne(tampon)
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  } finally {
    signal?.removeEventListener('abort', annulerLecture)
    try { lecteur.releaseLock?.() } catch { /* déjà libéré */ }
  }

  return {
    content,
    ...(modele ? { model: modele } : {}),
    ...(usage ? { usage } : {}),
  }
}

// AERORISQ — IA maison (OpenAI-compatible). Prioritaire quand AERORISQ_API_URL est configuré.
async function callAerorisq(apiKey: string, model: string, body: LLMRequest, signal?: AbortSignal): Promise<Response> {
  if (!AERORISQ_URL) throw new Error('AERORISQ_API_URL non configuré')
  // keep_alive (paramètre Ollama, OpenAI-compatible) : garde le modèle chargé en
  // mémoire entre les appels — supprime le chargement à froid (10-30s+) au
  // premier hit après inactivité. num_ctx borné pour éviter les allocations
  // mémoire démesurées et le swap CPU. Uniquement si AERORISQ_URL est local.
  // /api/chat natif : seul endpoint qui honore réellement num_ctx/keep_alive.
  const localOllama = isLocalUrl(AERORISQ_URL)
  if (localOllama) {
    await preparerModeleLocal(AERORISQ_URL!, model)
    return apiFetchOllamaNatif(AERORISQ_URL!, apiKey || null, body, model, signal)
  }
  return apiFetch(AERORISQ_URL, apiKey || null, body, model, signal, undefined)
}

// Cache des clés API (5 min TTL) — évite 7+ requêtes Supabase à chaque appel LLM
const keysCache = new Map<string, { data: KeyEntry[]; expiresAt: number }>()
const KEYS_CACHE_TTL = 5 * 60 * 1000

// Charge les clés depuis Supabase (service role) avec fallback .env
export async function getServiceKeys(service: string): Promise<KeyEntry[]> {
  const cached = keysCache.get(service)
  if (cached && cached.expiresAt > Date.now()) return cached.data

  const keys: KeyEntry[] = []
  // Fallback .env
  const envMap: Record<string, string | undefined> = {
    groq: process.env.GROQ_API_KEY,
    openrouter: process.env.OPENROUTER_API_KEY,
    google_ai: process.env.GOOGLE_AI_API_KEY,
    deepseek: process.env.DEEPSEEK_API_KEY,
    cloudflare: process.env.CLOUDFLARE_AI_KEY,
    mistral: process.env.MISTRAL_API_KEY,
    huggingface: process.env.HF_API_KEY,
    aerorisq: process.env.AERORISQ_API_KEY,
    resend: process.env.RESEND_API_KEY,
    twilio_account_sid: process.env.TWILIO_ACCOUNT_SID,
    twilio_auth_token: process.env.TWILIO_AUTH_TOKEN,
    twilio_auth_sid: process.env.TWILIO_AUTH_SID,
  }
  if (envMap[service]) keys.push({ key_value: envMap[service]!, fallback_order: 0, is_active: true })
  // Clés depuis Supabase
  try {
    const { createClient } = await import('@supabase/supabase-js')
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (supabaseUrl && serviceKey) {
      const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
      const { data } = await sb.from('api_keys').select('key_value, fallback_order, is_active').eq('service', service).eq('is_active', true).order('fallback_order')
      if (data) keys.push(...data.map(k => ({ key_value: k.key_value, fallback_order: keys.length + k.fallback_order, is_active: k.is_active })))
    }
  } catch { console.warn('[providers] getServiceKeys: Supabase query failed') }

  keysCache.set(service, { data: keys, expiresAt: Date.now() + KEYS_CACHE_TTL })
  return keys
}

// --- Pause auto sur quota épuisé avec backoff exponentiel ---
// Un provider en échec quota/clé (401 clé invalide, 402 crédits épuisés,
// 429 sans retry) est sauté progressivement au lieu de brûler le budget cloud
// à chaque appel. Backoff exponentiel : 1min → 2min → 4min → 8min → 15min max.
// Un provider qui récupère vite n'est pas pénalisé 15 minutes. Purement mémoire
// (repart à zéro au redémarrage ; un réapprovisionnement refonctionne à l'expiration).
// Les 400 et contenus vides ne déclenchent PAS de pause (liés à la requête, pas au provider).
const pausesQuota = new Map<string, number>()
const tentativesPause = new Map<string, number>()
export const DUREE_PAUSE_QUOTA_MS = 15 * 60 * 1000

function backoffDuree(tentatives: number): number {
  return Math.min(DUREE_PAUSE_QUOTA_MS, 60000 * Math.pow(2, Math.min(tentatives, 4)))
}

/** Préfixe de service (groq_0 + groq_fallback_0 partagent la même clé/quota). */
export function prefixeService(nom: string): string {
  return nom.split('_')[0]
}

/** Marque un provider en pause quota (testable directement). */
export function marquerQuotaEpuise(nom: string, dureeMs: number = 0): void {
  const prefixe = prefixeService(nom)
  const tentatives = (tentativesPause.get(prefixe) ?? 0) + 1
  tentativesPause.set(prefixe, tentatives)
  const jusqu = Date.now() + (dureeMs || backoffDuree(tentatives))
  pausesQuota.set(nom, jusqu)
  pausesQuota.set(prefixe, jusqu)
}

/** Vrai si le provider est en pause quota (expirée = nettoyée). */
export function quotaEnPause(nom: string, maintenant: number = Date.now()): boolean {
  const jusqu = pausesQuota.get(nom) ?? pausesQuota.get(prefixeService(nom))
  if (jusqu == null) return false
  if (maintenant >= jusqu) {
    pausesQuota.delete(nom)
    pausesQuota.delete(prefixeService(nom))
    tentativesPause.delete(prefixeService(nom))
    return false
  }
  return true
}

/** Fin de pause anticipée (clé réparée / crédits rechargés). */
export function leverPauseQuota(nom: string): void {
  pausesQuota.delete(nom)
  const prefixe = prefixeService(nom)
  pausesQuota.delete(prefixe)
  tentativesPause.delete(prefixe)
}

// --- Context-aware routing helpers ---
function estimateInputTokens(messages: Array<{ role: string; content: string }>): number {
  const totalChars = messages.reduce((sum, m) => sum + (m.content?.length ?? 0) + m.role.length, 0)
  // chars/3 est plus prudent que /4 pour le français (accents, ponctuation, RAG),
  // évite de sous-estimer la vraie limite et les erreurs 413 malgré le contrôle.
  return Math.ceil(totalChars / 3)
}

/**
 * Plafond d'entrée par TIER (pas par modèle) : le tier gratuit Groq refuse
 * au-delà de ~7000 tokens/min (413 « Request too large ») — retenter est
 * inutile, on saute direct vers le local (Ollama, sans plafond) ou un autre
 * provider. Surchargeable : GROQ_TIER_INPUT_CAP.
 */
export function getProviderTierInputCap(providerName: string): number {
  if (providerName.startsWith('groq')) {
    const v = process.env.GROQ_TIER_INPUT_CAP
    const n = v ? Number(v) : NaN
    return Number.isFinite(n) && n > 0 ? n : 6000
  }
  return Infinity
}

function getProviderMaxInput(providerName: string): number {
  if (providerName.startsWith('aerorisq')) return 60000
  if (providerName.startsWith('groq_fallback')) return 60000
  if (providerName.startsWith('groq')) return 60000
  if (providerName.startsWith('cloudflare')) return 20000
  if (providerName.startsWith('mistral')) return 30000
  if (providerName.startsWith('huggingface_fallback')) return 16000
  if (providerName.startsWith('huggingface')) return 30000
  if (providerName.startsWith('ollama')) return 100000
  return 60000
}

// Budgets de temps SÉPARÉS de la chaîne de fallback : un pour la phase cloud,
// un pour la phase locale (Ollama / AERORISQ local). Deux phases indépendantes
// et PLAFONNÉES chacune, plutôt qu'un budget global unique qui plafonnait
// l'inférence locale par ce qu'avait déjà consommé la phase cloud.
//
// P0 performance :
//  - cloud plafonné à 20 s (les 429 ne bloquent plus sur Retry-After) ;
//  - local plafonné à 120 s maximum (au lieu de 240 s) et adaptatif :
//    extraction/compression <= 70 s, réponse moyenne <= 90 s, synthèse <= 120 s.
//    Les étapes copilote passent par /api/ia/analyze (maxDuration 300 s).
//  - pire cas total ≈ 140 s, très inférieur au maxDuration des routes.
// Surcharges conservées : NEXT_PUBLIC_CLOUD_BUDGET_MS,
// NEXT_PUBLIC_LOCAL_BUDGET_MS (si défini, il s'applique à toutes les requêtes),
// IA_LOCAL_BUDGET_EXTRACTION_MS, IA_LOCAL_BUDGET_SYNTHESE_MS.
function envBudgetOpt(key: string): number | undefined {
  const v = process.env[key]
  const n = v ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}
export const CLOUD_BUDGET_MS = envBudgetOpt('NEXT_PUBLIC_CLOUD_BUDGET_MS') ?? 20000
const LOCAL_BUDGET_ENV = envBudgetOpt('NEXT_PUBLIC_LOCAL_BUDGET_MS')
export const LOCAL_BUDGET_MS = LOCAL_BUDGET_ENV ?? 120000
export const LOCAL_BUDGET_MAX_MS = LOCAL_BUDGET_MS
export const LOCAL_BUDGET_EXTRACTION_MS = envBudgetOpt('IA_LOCAL_BUDGET_EXTRACTION_MS') ?? 60000
export const LOCAL_BUDGET_SYNTHESE_MS = envBudgetOpt('IA_LOCAL_BUDGET_SYNTHESE_MS') ?? 120000

/** Budget local adaptatif selon la nature de la requête (sortie attendue). */
export function budgetLocalPourRequete(request: LLMRequest, overrideMs?: number): number {
  const plafond = LOCAL_BUDGET_MAX_MS
  if (overrideMs && overrideMs > 0) return Math.min(overrideMs, plafond)
  if (LOCAL_BUDGET_ENV) return plafond
  const maxTokens = typeof request.max_tokens === 'number' ? request.max_tokens : 0
  if (maxTokens > 0 && maxTokens <= 700) return Math.min(LOCAL_BUDGET_EXTRACTION_MS, plafond)
  if (maxTokens > 0 && maxTokens <= 2048) return Math.min(90000, plafond)
  return Math.min(LOCAL_BUDGET_SYNTHESE_MS, plafond)
}

/**
 * Routage des modèles locaux selon la complexité de la requête : les
 * extractions / classements courts (<= 700 tokens de sortie) peuvent utiliser
 * un modèle léger dédié (AERORISQ_MODEL_EXTRACTION / OLLAMA_MODEL_EXTRACTION),
 * tandis que les analyses, synthèses et rédactions gardent le modèle puissant.
 * Désactivé par défaut : sans variable dédiée, le modèle principal est conservé.
 * (Évaluation faite : qwen3:4b n'est PAS retenu — sortie de raisonnement
 * anglaise non coupée dans les 400 tokens et seuils manqués ; ne l'activer
 * qu'après un nouveau benchmark qualité concluant.)
 */
export function modeleLocalSelonComplexite(
  request: LLMRequest,
  modelePrincipal: string,
  service: 'AERORISQ' | 'OLLAMA',
): string {
  const maxTokens = typeof request.max_tokens === 'number' ? request.max_tokens : 0
  if (maxTokens > 0 && maxTokens <= 700) {
    const leger = process.env[`${service}_MODEL_EXTRACTION`]?.trim()
    if (leger) return leger
  }
  return modelePrincipal
}

// Heuristique « provider local = lent » : un serveur local doit être dépriorisé
// (mis en fin de chaîne) car son inférence CPU est lente. Détecte localhost,
// les IP privées LAN (192.168.x, 10.x, 172.16-31.x, Tailscale 100.x) et les
// hôtes .local — au lieu de ne reconnaître que localhost/127.0.0.1.
export function isLocalUrl(url: string | undefined): boolean {
  if (!url) return false
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\.)/.test(url) || /\.local(\/|$)/.test(url)
}

// Détecte si deux URLs pointent vers le même serveur (même origin).
// Utile quand AERORISQ_API_URL = Ollama : éviter de tenter 2x la même machine
// sous des noms différents au sein d'une même chaîne de fallback.
function sameOrigin(a: string | undefined, b: string): boolean {
  if (!a) return false
  try { return new URL(a).origin === new URL(b).origin } catch { return false }
}

export async function callWithFallback(
  request: LLMRequest,
  options: LLMFallbackOptions = {},
): Promise<LLMResult> {
  const debutRoutage = Date.now()
  const errors: string[] = []
  const diagnostic: DiagnosticFallback = {
    routageMs: 0,
    tentatives: [],
    providersCandidats: 0,
    providersFiltres: 0,
    budgetCloudMs: options.cloudBudgetMs ?? CLOUD_BUDGET_MS,
    budgetLocalMs: budgetLocalPourRequete(request, options.localBudgetMs),
  }
  const creerErreurAnnulation = (): AnnulationRequeteIAError => {
    const e = new AnnulationRequeteIAError()
    e.diagnostic = diagnostic
    return e
  }
  if (options.signal?.aborted) throw creerErreurAnnulation()

  // Charger en PARALLÈLE les clés des providers ACTIVÉS uniquement
  const [groqKeys, openrouterKeys, googleKeys, deepseekKeys, mistralKeys, hfKeys, cloudflareKeys, aerorisqKeys] = await Promise.all([
    isProviderEnabled('groq') ? getServiceKeys('groq') : Promise.resolve([]),
    isProviderEnabled('openrouter') ? getServiceKeys('openrouter') : Promise.resolve([]),
    isProviderEnabled('google_ai') ? getServiceKeys('google_ai') : Promise.resolve([]),
    isProviderEnabled('deepseek') ? getServiceKeys('deepseek') : Promise.resolve([]),
    isProviderEnabled('mistral') ? getServiceKeys('mistral') : Promise.resolve([]),
    isProviderEnabled('huggingface') ? getServiceKeys('huggingface') : Promise.resolve([]),
    isProviderEnabled('cloudflare') ? getServiceKeys('cloudflare') : Promise.resolve([]),
    (AERORISQ_URL && isProviderEnabled('aerorisq')) ? getServiceKeys('aerorisq') : Promise.resolve([]),
  ])

  const allProviders: { name: string; key: string; call: ProviderCall; model: string }[] = []

  // Ordre local vs cloud : local-first PAR DÉFAUT (souveraineté). Le cloud ne
  // sert qu'en secours quand un provider cloud est explicitement activé et que
  // la politique de la tâche l'autorise. SGDA_LOCAL_FIRST=false pour inverser.
  const envLocalFirst = process.env.SGDA_LOCAL_FIRST
  const localFirst = options.localFirst
    ?? (envLocalFirst === undefined
      ? true
      : !['false', '0', 'non', 'no', 'off'].includes(envLocalFirst.trim().toLowerCase()))
  // AERORISQ (IA maison) en PREMIER : prioritaire dès que son serveur est configuré.
  // SAUF s'il s'agit d'un Ollama local (localhost/127.0.0.1) : l'inférence locaux CPU est
  // très lente, on ne la met PAS en priorité — les providers cloud rapides passent d'abord.
  const aerorisqLocal = isLocalUrl(AERORISQ_URL)
  // AERORISQ_API_URL pointe-t-il vers le même serveur qu'Ollama ? (cas typique
  // chez l'utilisateur : les deux sur localhost:11434). Si oui, on ne tentera
  // pas 3x la même machine (aerorisq_0 + ollama + ollama_fallback) — aerorisq_0
  // suffit comme unique tentative vers le serveur local, pour laisser du budget
  // à un éventuel vrai provider différent si le local échoue.
  const aerorisqIsOllama = sameOrigin(AERORISQ_URL, OLLAMA_URL)
  const aerorisqActif = !!AERORISQ_URL && isProviderEnabled('aerorisq')
  const aerorisqEntries: typeof allProviders = []
  const modeleAerorisqLocal = aerorisqLocal
    ? modeleLocalSelonComplexite(request, AERORISQ_PRIMARY, 'AERORISQ')
    : AERORISQ_PRIMARY
  for (const k of aerorisqKeys.length > 0
    ? aerorisqKeys
    : (aerorisqActif ? [{ key_value: '', fallback_order: 0, is_active: true }] : [])) {
    if (!k.is_active) continue
    aerorisqEntries.push({ name: `aerorisq_${k.fallback_order}`, key: k.key_value, call: callAerorisq, model: modeleAerorisqLocal })
  }
  if (!aerorisqLocal) allProviders.push(...aerorisqEntries)

  for (const k of groqKeys) {
    if (!isProviderEnabled('groq')) break
    if (!k.is_active) continue
    allProviders.push({ name: `groq_${k.fallback_order}`, key: k.key_value, call: callGroq, model: GROQ_PRIMARY })
    allProviders.push({ name: `groq_fallback_${k.fallback_order}`, key: k.key_value, call: callGroq, model: GROQ_FALLBACK_MODEL })
  }
  for (const k of openrouterKeys) {
    if (!isProviderEnabled('openrouter')) break
    if (!k.is_active) continue
    allProviders.push({ name: `openrouter_${k.fallback_order}`, key: k.key_value, call: callOpenRouter, model: OPENROUTER_PRIMARY })
    allProviders.push({ name: `openrouter_fallback_${k.fallback_order}`, key: k.key_value, call: callOpenRouter, model: OPENROUTER_FALLBACK })
  }
  for (const k of googleKeys) {
    if (!isProviderEnabled('google_ai')) break
    if (!k.is_active) continue
    allProviders.push({ name: `google_ai_${k.fallback_order}`, key: k.key_value, call: callGoogle, model: GOOGLE_PRIMARY })
    allProviders.push({ name: `google_ai_fallback_${k.fallback_order}`, key: k.key_value, call: callGoogle, model: GOOGLE_FALLBACK })
  }
  for (const k of deepseekKeys) {
    if (!isProviderEnabled('deepseek')) break
    if (!k.is_active) continue
    allProviders.push({ name: `deepseek_${k.fallback_order}`, key: k.key_value, call: callDeepSeek, model: DEEPSEEK_PRIMARY })
    allProviders.push({ name: `deepseek_fallback_${k.fallback_order}`, key: k.key_value, call: callDeepSeek, model: DEEPSEEK_FALLBACK })
  }
  for (const k of mistralKeys) {
    if (!isProviderEnabled('mistral')) break
    if (!k.is_active) continue
    allProviders.push({ name: `mistral_${k.fallback_order}`, key: k.key_value, call: callMistral, model: MISTRAL_PRIMARY })
    allProviders.push({ name: `mistral_fallback_${k.fallback_order}`, key: k.key_value, call: callMistral, model: MISTRAL_FALLBACK })
  }
  for (const k of hfKeys) {
    if (!isProviderEnabled('huggingface')) break
    if (!k.is_active) continue
    allProviders.push({ name: `huggingface_${k.fallback_order}`, key: k.key_value, call: callHuggingFace, model: HF_PRIMARY })
    allProviders.push({ name: `huggingface_fallback_${k.fallback_order}`, key: k.key_value, call: callHuggingFace, model: HF_FALLBACK })
  }
  for (const k of cloudflareKeys) {
    if (!isProviderEnabled('cloudflare')) break
    if (!k.is_active) continue
    allProviders.push({ name: `cloudflare_${k.fallback_order}`, key: k.key_value, call: callCloudflare, model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' })
  }

  // AERORISQ local (Ollama) : on le remet en fin de liste (fallback) — lent.
  if (aerorisqLocal) allProviders.push(...aerorisqEntries)

  // Ollama (local) en DERNIER recours : zéro clé API mais lent (inférence locale).
  // Les providers cloud (Groq, OpenRouter, Google…) sont priorisés pour la rapidité.
  // Si AERORISQ_API_URL pointe déjà vers ce même serveur Ollama, on le saute :
  // `aerorisq_0` couvre déjà cette machine (évite 3 tentatives redondantes).
  if (isProviderEnabled('ollama') && !(aerorisqIsOllama && aerorisqActif)) {
    const modeleOllama = modeleLocalSelonComplexite(request, OLLAMA_PRIMARY, 'OLLAMA')
    allProviders.push({ name: 'ollama', key: '', call: callOllama, model: modeleOllama })
    allProviders.push({ name: 'ollama_fallback', key: '', call: callOllama, model: OLLAMA_FALLBACK })
  }

  // Local-first par défaut : le local (Ollama/AERORISQ local) passe devant, le
  // cloud ne sert qu'en secours. Partition stable : l'ordre relatif est conservé.
  if (localFirst) {
    const ordonnes = ordonnerProvidersLocalFirst(allProviders, aerorisqLocal)
    allProviders.length = 0
    allProviders.push(...ordonnes)
  }

  // Politique AI Gateway : filtrage local-only / cloud interdit / liste blanche.
  const candidatsPolitique = filtrerProvidersSelonPolitique(allProviders, {
    aerorisqEstLocal: aerorisqLocal,
    localOnly: options.localOnly,
    autoriserCloud: options.autoriserCloud,
    providersAutorises: options.providersAutorises,
  })
  if (candidatsPolitique.length === 0) {
    const raison = options.localOnly || options.autoriserCloud === false
      ? 'cloud non autorisé pour cette tâche et aucun moteur local disponible'
      : 'aucun provider ne correspond à la liste blanche'
    throw new Error(`Politique IA : aucun provider autorisé (${raison}).`)
  }

  // Context-aware routing : sauter les providers dont la fenêtre de contexte est trop petite
  // OU dont le tier gratuit refuserait (413) — on ne brûle ni quota ni secondes.
  const inputTokens = estimateInputTokens(request.messages)
  const filtered = candidatsPolitique.filter(p => {
    const maxInput = getProviderMaxInput(p.name)
    if (inputTokens > maxInput) {
      errors.push(`${p.name}: trop long (${inputTokens} > ${maxInput} tokens)`)
      return false
    }
    const tierCap = getProviderTierInputCap(p.name)
    if (inputTokens > tierCap) {
      errors.push(`${p.name}: prompt trop volumineux pour le tier gratuit (${inputTokens} > ${tierCap} tokens) — repli local`)
      return false
    }
    return true
  })
  diagnostic.routageMs = Date.now() - debutRoutage
  diagnostic.providersCandidats = allProviders.length
  diagnostic.providersFiltres = filtered.length

  if (filtered.length === 0) {
    const erreur = new Error(`Aucun provider ne peut traiter cette requête (${inputTokens} tokens estimés, max disponoble: ${Math.max(...allProviders.map(p => getProviderMaxInput(p.name)))}). Essaie de réduire le contenu ou active Ollama.`) as Error & { diagnostic?: DiagnosticFallback }
    erreur.diagnostic = diagnostic
    throw erreur
  }

  console.log(`[providers] Context-aware routing: ${inputTokens} tokens estimés, ${filtered.length}/${allProviders.length} providers disponibles`)
  for (const p of allProviders.filter(p => !filtered.includes(p))) {
    if (!p.name.startsWith('ollama')) console.warn(`[providers] Sauté: ${p.name} (contexte insuffisant)`)
  }

  // Budgets par phase DÉMARRÉS PARESSEUSEMENT : chaque phase dispose de son
  // budget à partir de SA première tentative (et non du début de boucle).
  let cloudPhaseStart: number | null = null
  let localPhaseStart: number | null = null
  const budgetCloud = diagnostic.budgetCloudMs
  const budgetLocal = diagnostic.budgetLocalMs
  const ajouterTentative = (t: TentativeProviderDiagnostic) => {
    diagnostic.tentatives.push(t)
  }

  for (const provider of filtered) {
    if (options.signal?.aborted) throw creerErreurAnnulation()
    const isLocal = estProviderLocalNom(provider.name, aerorisqLocal)
    const mode: 'local' | 'cloud' = isLocal ? 'local' : 'cloud'

    // Pause auto : quota/clés morts sautés sans brûler de budget.
    if (quotaEnPause(provider.name)) {
      errors.push(`${provider.name}: en pause auto (quota épuisé — reprise du service bientôt)`)
      ajouterTentative({ provider: provider.name, modele: provider.model, mode, statut: 'ignore', raison: 'pause quota' })
      continue
    }
    // Circuit breaker : un moteur qui vient de timeouter / tomber est sauté
    // immédiatement pendant son TTL court (half-open ensuite).
    const circuit = etatCircuit(provider.name, provider.model)
    if (circuit.ouvert) {
      const resteS = Math.max(1, Math.ceil(circuit.resteMs / 1000))
      errors.push(`${provider.name}: circuit ouvert temporaire (nouvel essai dans ${resteS}s)`)
      ajouterTentative({ provider: provider.name, modele: provider.model, mode, statut: 'ignore', raison: `circuit ouvert ${resteS}s` })
      continue
    }

    // Budgets par phase (cloud / local) indépendants et plafonnés.
    let providerTimeoutMs: number
    if (isLocal) {
      if (localPhaseStart === null) localPhaseStart = Date.now()
      const remaining = budgetLocal - (Date.now() - localPhaseStart)
      if (remaining <= 1000) {
        errors.push(`${provider.name}: ignoré — budget local épuisé`)
        ajouterTentative({ provider: provider.name, modele: provider.model, mode, statut: 'ignore', raison: 'budget local épuisé' })
        continue
      }
      providerTimeoutMs = Math.max(1000, Math.min(budgetLocal, remaining))
    } else {
      if (cloudPhaseStart === null) cloudPhaseStart = Date.now()
      const remaining = budgetCloud - (Date.now() - cloudPhaseStart)
      if (remaining <= 1000) {
        errors.push(`${provider.name}: ignoré — budget cloud épuisé`)
        ajouterTentative({ provider: provider.name, modele: provider.model, mode, statut: 'ignore', raison: 'budget cloud épuisé' })
        continue
      }
      providerTimeoutMs = Math.max(1000, Math.min(budgetCloud, remaining))
    }

    const controller = new AbortController()
    let timeoutDeclenche = false
    const surAnnulationExterne = () => controller.abort()
    if (options.signal) {
      if (options.signal.aborted) throw creerErreurAnnulation()
      options.signal.addEventListener('abort', surAnnulationExterne, { once: true })
    }
    const timer = setTimeout(() => {
      timeoutDeclenche = true
      controller.abort()
    }, providerTimeoutMs)
    const debutTentative = Date.now()
    // Mode flux : le provider est appelé avec stream:true et chaque fragment
    // est retransmis immédiatement. `premiereEmission` mémorise le 1er token
    // pour : (1) calculer la latence TTFT, (2) interdire un basculement de
    // provider après émission (sinon le texte serait dupliqué/mélangé).
    const modeFlux = typeof options.onToken === 'function'
    let premiereEmission: number | null = null
    const surTokenTentative = modeFlux
      ? (texte: string) => {
          if (!texte) return
          if (premiereEmission === null) premiereEmission = Date.now() - debutTentative
          options.onToken!(texte)
        }
      : undefined
    try {
      let res: Response
      try {
        const requeteProvider = modeFlux ? { ...request, stream: true } : request
        res = await provider.call(provider.key, provider.model, requeteProvider, controller.signal)
      } catch (err) {
        const externe = options.signal?.aborted === true
        if (externe) {
          ajouterTentative({
            provider: provider.name, modele: provider.model, mode, statut: 'annule',
            dureeMs: Date.now() - debutTentative, raison: 'annulation utilisateur',
          })
          throw creerErreurAnnulation()
        }
        const dureeMs = Date.now() - debutTentative
        if (timeoutDeclenche) {
          const ttl = marquerCircuitEchec(provider.name, provider.model, 'timeout')
          errors.push(`${provider.name}: délai dépassé (${providerTimeoutMs} ms)`)
          ajouterTentative({
            provider: provider.name, modele: provider.model, mode, statut: 'echec',
            dureeMs, raison: `timeout ${providerTimeoutMs}ms (circuit ${Math.ceil(ttl / 1000)}s)`,
          })
        } else {
          const message = err instanceof Error ? err.message : String(err)
          const ttl = marquerCircuitEchec(provider.name, provider.model, message)
          errors.push(`${provider.name}: ${message}`)
          ajouterTentative({
            provider: provider.name, modele: provider.model, mode, statut: 'echec',
            dureeMs, raison: `erreur réseau (circuit ${Math.ceil(ttl / 1000)}s)`,
          })
        }
        continue
      }
      const codeHttp = res.status
      // Quota (429) : plus d'attente bloquante Retry-After (jusqu'à 60 s) suivie
      // d'un second essai long. On met le provider en pause puis on passe au
      // suivant immédiatement — les autres providers (ou le local) prennent le relais.
      if (res.status === 429) {
        await res.text().catch(() => '')
        const retryApres = Number(res.headers?.get?.('retry-after')) || 0
        const pauseMs = Number.isFinite(retryApres) && retryApres > 0
          ? Math.min(DUREE_PAUSE_QUOTA_MS, Math.max(1000, Math.round(retryApres * 1000)))
          : 0
        marquerQuotaEpuise(provider.name, pauseMs)
        errors.push(`${provider.name}: quota dépassé (429 — pause auto, provider suivant)`)
        ajouterTentative({
          provider: provider.name, modele: provider.model, mode, statut: 'echec',
          dureeMs: Date.now() - debutTentative, codeHttp, raison: '429 quota (pause auto)',
        })
        continue
      }
      if (!res.ok) {
        const t = await res.text().catch(() => '')
        // 401 (clé invalide) / 402 (crédits épuisés) / 404 (modèle retiré) :
        // état du compte ou du catalogue, pas de la requête — pause auto.
        if (res.status === 401 || res.status === 402 || res.status === 404) marquerQuotaEpuise(provider.name)
        // 5xx : panne serveur probable — circuit breaker court.
        if (res.status >= 500) marquerCircuitEchec(provider.name, provider.model, `HTTP ${res.status}`)
        errors.push(`${provider.name}: ${res.status} ${t.slice(0, 200)}`)
        ajouterTentative({
          provider: provider.name, modele: provider.model, mode, statut: 'echec',
          dureeMs: Date.now() - debutTentative, codeHttp, raison: `HTTP ${res.status}`,
        })
        continue
      }
      // Le timer couvre aussi la lecture du corps (json() ou flux) : un serveur
      // qui envoie les en-têtes puis reste bloqué ne fige plus la requête.
      let content = ''
      let modeleReponse: string | undefined
      let usage: LLMResponse['usage'] | undefined
      if (modeFlux && surTokenTentative) {
        const flux = await consommerFluxLLM(res, surTokenTentative, controller.signal)
        content = flux.content
        modeleReponse = flux.model
        usage = flux.usage
      } else {
        const data = await res.json()
        content = data.choices?.[0]?.message?.content ?? ''
        modeleReponse = data.model
        usage = data.usage
      }
      // 200 avec contenu vide (filtrage, troncature, refus) : pas un succès exploitable.
      if (!content || content.trim().length === 0) {
        errors.push(`${provider.name}: contenu vide (200)`)
        ajouterTentative({
          provider: provider.name, modele: provider.model, mode, statut: 'echec',
          dureeMs: Date.now() - debutTentative, codeHttp, raison: 'contenu vide',
        })
        continue
      }
      fermerCircuit(provider.name, provider.model)
      const dureeSucces = Date.now() - debutTentative
      const tokensCompletion = usage?.completion_tokens
      ajouterTentative({
        provider: provider.name, modele: provider.model, mode, statut: 'succes',
        dureeMs: dureeSucces, codeHttp,
        ...(premiereEmission !== null ? { premierTokenMs: premiereEmission } : {}),
        ...(tokensCompletion && dureeSucces > 0
          ? { tokensParSeconde: Number(((tokensCompletion * 1000) / dureeSucces).toFixed(2)) }
          : {}),
      })
      return {
        content,
        provider: provider.name as any,
        model: modeleReponse || provider.model,
        usage,
        diagnostic,
      }
    } catch (err) {
      if (err instanceof AnnulationRequeteIAError || options.signal?.aborted === true) {
        if (!(err instanceof AnnulationRequeteIAError)) {
          ajouterTentative({
            provider: provider.name, modele: provider.model, mode, statut: 'annule',
            dureeMs: Date.now() - debutTentative, raison: 'annulation utilisateur',
          })
          throw creerErreurAnnulation()
        }
        throw err
      }
      const message = err instanceof Error ? err.message : String(err)
      if (timeoutDeclenche) {
        const ttl = marquerCircuitEchec(provider.name, provider.model, 'timeout')
        errors.push(`${provider.name}: délai dépassé (${providerTimeoutMs} ms)`)
        ajouterTentative({
          provider: provider.name, modele: provider.model, mode, statut: 'echec',
          dureeMs: Date.now() - debutTentative,
          raison: `timeout ${providerTimeoutMs}ms (circuit ${Math.ceil(ttl / 1000)}s)`,
        })
      } else {
        errors.push(`${provider.name}: ${message}`)
        ajouterTentative({
          provider: provider.name, modele: provider.model, mode, statut: 'echec',
          dureeMs: Date.now() - debutTentative, raison: message.slice(0, 120),
        })
      }
      // Flux déjà commencé côté client : impossible de basculer sur un autre
      // provider sans dupliquer/mélanger le texte → erreur explicite remontée.
      if (premiereEmission !== null) {
        const erreurFlux = new Error(
          timeoutDeclenche
            ? `${provider.name}: flux interrompu — délai dépassé (${providerTimeoutMs} ms)`
            : `${provider.name}: flux interrompu — ${message}`,
        ) as Error & { diagnostic?: DiagnosticFallback }
        erreurFlux.diagnostic = diagnostic
        throw erreurFlux
      }
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', surAnnulationExterne)
    }
  }
  const erreur = new Error(`Tous les providers LLM ont échoué:\n${errors.join('\n')}`) as Error & { diagnostic?: DiagnosticFallback }
  erreur.diagnostic = diagnostic
  throw erreur
}

export type ProviderName = string

export interface LLMResult {
  content: string
  provider: ProviderName
  model: string
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
  /** Diagnostic interne (phases/tentatives), jamais renvoyé brut au client. */
  diagnostic?: DiagnosticFallback
}

/** Vrai si le provider gagnant est local (Ollama ou AERORISQ servi en local). */
export function estProviderLocal(nom: string): boolean {
  return estProviderLocalNom(nom, isLocalUrl(AERORISQ_URL))
}

export function isLLMConfigured(): boolean {
  // Ollama local est le socle souverain : toujours tentable sans aucune clé
  // cloud (IA_ENABLE_OLLAMA=false pour le désactiver explicitement).
  if (isProviderEnabled('ollama')) return true
  if (AERORISQ_URL && isProviderEnabled('aerorisq')) return true
  return (
    (isProviderEnabled('groq') && !!process.env.GROQ_API_KEY) ||
    (isProviderEnabled('openrouter') && !!process.env.OPENROUTER_API_KEY) ||
    (isProviderEnabled('google_ai') && !!process.env.GOOGLE_AI_API_KEY) ||
    (isProviderEnabled('deepseek') && !!process.env.DEEPSEEK_API_KEY) ||
    (isProviderEnabled('mistral') && !!process.env.MISTRAL_API_KEY) ||
    (isProviderEnabled('huggingface') && !!process.env.HF_API_KEY) ||
    (isProviderEnabled('cloudflare') && !!process.env.CLOUDFLARE_AI_KEY)
  )
}

export function getAvailableProviders(): string[] {
  const list: string[] = []
  const push = (enabled: boolean, label: string) => { if (enabled) list.push(label) }
  push(!!AERORISQ_URL && isProviderEnabled('aerorisq'), `aerorisq (IA maison)`)
  push(isProviderEnabled('groq') && !!process.env.GROQ_API_KEY, `groq (env)`)
  push(isProviderEnabled('openrouter') && !!process.env.OPENROUTER_API_KEY, `openrouter (env)`)
  push(isProviderEnabled('google_ai') && !!process.env.GOOGLE_AI_API_KEY, `google_ai (env)`)
  push(isProviderEnabled('deepseek') && !!process.env.DEEPSEEK_API_KEY, `deepseek (env)`)
  push(isProviderEnabled('mistral') && !!process.env.MISTRAL_API_KEY, `mistral (env)`)
  push(isProviderEnabled('huggingface') && !!process.env.HF_API_KEY, `huggingface (env)`)
  if (isProviderEnabled('cloudflare') && !!process.env.CLOUDFLARE_AI_KEY) {
    if (process.env.CLOUDFLARE_ACCOUNT_ID) list.push(`cloudflare (env)`)
    else list.push(`cloudflare (env — manque CLOUDFLARE_ACCOUNT_ID)`)
  }
  if (isProviderEnabled('ollama')) list.push(`ollama (local — prioritaire)`)
  else list.push(`ollama (local — désactivé par IA_ENABLE_OLLAMA=false)`)
  return list
}

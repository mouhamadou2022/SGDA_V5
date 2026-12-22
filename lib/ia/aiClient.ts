// lib/ia/aiClient.ts
// Client IA partagé — utilisé par tous les agents SGDA
// Gère les appels à /api/ia/analyze avec retry, fallback et cache persistant
// Inclut un layer de déduplication pour éviter les appels simultanés identiques

'use client'

import { authFetch } from '@/lib/api/authFetch'
import { makeStorageKey, getCached, setCached } from './cache'
import type { ProgressionIA, TacheIA } from './gateway/types'

function extractBalancedJSON(text: string): string | null {
  let depth = 0
  let start = -1
  let inString = false
  let escape = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (escape) { escape = false; continue }
    if (ch === '\\') { escape = true; continue }
    if (ch === '"') { inString = !inString; continue }
    if (inString) continue
    if (ch === '{') {
      if (start === -1) start = i
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0 && start !== -1) return text.slice(start, i + 1)
    }
  }
  return null
}

export interface AICallOptions {
  systemPrompt: string
  userMessage: string
  history?: Array<{ role: 'user' | 'assistant'; content: string }>
  temperature?: number
  maxTokens?: number
  responseFormat?: 'text' | 'json_object'
  /**
   * Réflexion qwen3 (défaut false = direct et rapide). true uniquement pour
   * les tâches dures (évaluations, synthèses, générations structurées).
   */
  think?: boolean
  /**
   * Timeout navigateur (ms) pour CET appel précis. Surcharge le défaut dérivé
   * de maxTokens. Utilisé par callJSON pour borner les tentatives de retry
   * (2ᵉ/3ᵉ palier) qui n'ont pas besoin de la fenêtre pleine du 1ᵉʳ appel.
   */
  timeoutMs?: number
  /** Tâche AI Gateway (routage + politique de confidentialité + journal). */
  tache?: TacheIA
  /** Agent émetteur (permet IA_GATEWAY_DISABLED_AGENTS et la traçabilité). */
  agentId?: string
  /** Module applicatif émetteur (mémoire des corrections ciblée par module). */
  module?: string
  /** Signal d'annulation propagé jusqu'à la requête HTTP serveur. */
  signal?: AbortSignal
  /**
   * Mode flux opt-in (nécessite `onToken`) : `/api/ia/analyze` répond en
   * NDJSON et chaque fragment est transmis au fil de l'eau. Sans `onToken`,
   * l'appel reste strictement non-streaming (aucun changement pour les agents).
   */
  stream?: boolean
  /** Fragment de texte reçu (mode flux). */
  onToken?: (texte: string) => void
  /** Progression lisible émise par le serveur (mode flux). */
  onProgression?: (progression: ProgressionIA) => void
}

export interface AICallResult {
  content: string
  ok: boolean
  error?: string
  /** Vrai si l'appel a été interrompu par l'utilisateur (pas une panne IA). */
  annule?: boolean
  /** Compteurs renvoyés par /api/ia/analyze (si le provider les expose). */
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  /** Métadonnées de réponse (mode flux : événement `done`). */
  modele?: string
  fournisseur?: string
  dureeMs?: number
}

// Clé de déduplication basée sur le hash du prompt + message
/**
 * Réponse probablement coupée au plafond ? Deux signaux (soit suffit) :
 * compteurs du provider au taquet, ou texte qui finit en plein milieu
 * (virgule, deux-points, accolade/crochet ouvrant). Pur et testé.
 */
export function sembleTronque(contenu: string, maxTokens: number, completionTokens?: number): boolean {
  const texte = (contenu || '').trim()
  if (!texte) return false
  if ((completionTokens ?? 0) >= Math.floor(maxTokens * 0.9)) return true
  return /[,:{\[]\s*$/.test(texte)
}

/**
 * Traduit une erreur IA technique en français actionnable pour l'inspecteur.
 * Le message d'origine est conservé quand aucun cas connu ne matche (jamais
 * de perte d'information). Pur et testé.
 */
export function erreurIaEnClair(message: string | undefined | null): string {
  const m = message || ''
  if (/ALL_PROVIDERS_FAILED|Tous les providers LLM ont échoué/i.test(m)) {
    return `L'IA est momentanément indisponible (tous les moteurs ont échoué). Réessayez dans un instant ; si ça persiste, vérifiez qu'Ollama tourne et que vos quotas cloud sont actifs. Détail : ${m.slice(0, 300)}`
  }
  if (/quota|429|402|crédits|credits|insufficient/i.test(m)) {
    return `Quotas cloud épuisés — le mode local prend le relais (plus lent). Rechargez vos crédits ou désactivez le provider concerné (IA_ENABLE_*=false). Détail : ${m.slice(0, 300)}`
  }
  if (/Délai dépassé|timed out|timeout|aborted|abort/i.test(m)) {
    return `L'IA locale met trop longtemps (gros document ou machine chargée). Reformulez en plus petites étapes, ou réessayez. Détail : ${m.slice(0, 300)}`
  }
  if (/404|model.*retir|not found|does not exist|indisponible/i.test(m)) {
    return `Modèle IA indisponible ou retiré par son fournisseur. Le système a basculé sur les moteurs restants ; si ça persiste, mettez à jour l'identifiant du modèle. Détail : ${m.slice(0, 300)}`
  }
  return m || 'Réponse indisponible.'
}

function creerErreurAnnulationClient(): Error {
  const err = new Error('Requête annulée')
  err.name = 'AbortError'
  return err
}

export interface ResultatFluxAnalyse {
  content: string
  ok: boolean
  error?: string
  annule?: boolean
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  modele?: string
  fournisseur?: string
  dureeMs?: number
}

/**
 * Consomme la réponse NDJSON opt-in de `/api/ia/analyze` :
 * `progress` → progression, `token` → fragments, `done` → contenu complet,
 * `error` → échec (code ANNULE = abandon utilisateur). Un serveur qui
 * répondrait finalement en JSON classique est accepté tel quel.
 */
export async function consommerFluxAnalyse(
  res: Response,
  callbacks: { onToken?: (texte: string) => void; onProgression?: (progression: ProgressionIA) => void },
  signal?: AbortSignal,
): Promise<ResultatFluxAnalyse> {
  if (signal?.aborted) throw creerErreurAnnulationClient()
  const typeContenu = (res.headers?.get?.('content-type') || '').toLowerCase()
  const lecteurDispo = !!res.body && typeof res.body.getReader === 'function'
  if (!lecteurDispo || typeContenu.includes('application/json')) {
    const data = await res.json().catch(() => ({}))
    if (data?.error) {
      return {
        content: '',
        ok: false,
        error: String(data.error),
        ...(data.code === 'ANNULE' ? { annule: true } : {}),
      }
    }
    const content = typeof data?.content === 'string' ? data.content : ''
    if (content) callbacks.onToken?.(content)
    return {
      content,
      ok: true,
      ...(data?.usage ? { usage: data.usage } : {}),
      ...(data?.model ? { modele: data.model } : {}),
      ...(data?.provider ? { fournisseur: data.provider } : {}),
    }
  }

  const lecteur = res.body!.getReader()
  const decodeur = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null
  const decoderValeur = (valeur: unknown): string => {
    if (typeof valeur === 'string') return valeur
    if (!decodeur) return String(valeur ?? '')
    return decodeur.decode(valeur as Uint8Array, { stream: true })
  }
  let tampon = ''
  let contenu = ''
  let payloadFinal: any = null
  let erreurFlux: string | null = null
  let codeErreur = ''

  const traiterLigne = (ligneBrute: string) => {
    let t = ligneBrute.trim()
    if (!t) return
    if (t.startsWith('data:')) t = t.slice(5).trim()
    if (!t || t === '[DONE]') return
    let ev: any
    try {
      ev = JSON.parse(t)
    } catch {
      return
    }
    if (ev?.type === 'progress') {
      const phase = typeof ev.phase === 'string' && ev.phase ? ev.phase : 'generation'
      callbacks.onProgression?.({
        phase,
        ...(typeof ev.label === 'string' && ev.label ? { label: ev.label } : {}),
      })
    } else if (ev?.type === 'token') {
      const delta = typeof ev.delta === 'string'
        ? ev.delta
        : (typeof ev.token === 'string' ? ev.token : '')
      if (delta) {
        contenu += delta
        callbacks.onToken?.(delta)
      }
    } else if (ev?.type === 'done') {
      payloadFinal = ev
    } else if (ev?.type === 'error') {
      erreurFlux = String(ev.error || 'Erreur IA')
      codeErreur = String(ev.code || '')
    }
  }

  const annulerLecture = () => {
    try { lecteur.cancel?.().catch(() => undefined) } catch { /* silencieux */ }
  }
  if (signal) {
    if (signal.aborted) {
      annulerLecture()
      throw creerErreurAnnulationClient()
    }
    signal.addEventListener('abort', annulerLecture, { once: true })
  }
  try {
    for (;;) {
      if (signal?.aborted) throw creerErreurAnnulationClient()
      const { done, value } = await lecteur.read()
      if (done) break
      if (signal?.aborted) throw creerErreurAnnulationClient()
      if (value !== undefined) {
        tampon += decoderValeur(value)
        const lignes = tampon.split(/\r?\n/)
        tampon = lignes.pop() ?? ''
        for (const ligne of lignes) traiterLigne(ligne)
      }
    }
    if (decodeur) tampon += decodeur.decode()
    if (tampon.trim()) traiterLigne(tampon)
    if (signal?.aborted) throw creerErreurAnnulationClient()
  } finally {
    signal?.removeEventListener('abort', annulerLecture)
    try { lecteur.releaseLock?.() } catch { /* déjà libéré */ }
  }

  if (erreurFlux) {
    return {
      content: '',
      ok: false,
      error: erreurFlux,
      ...(codeErreur === 'ANNULE' ? { annule: true } : {}),
    }
  }
  if (payloadFinal) {
    const final = typeof payloadFinal.content === 'string' && payloadFinal.content
      ? payloadFinal.content
      : contenu
    if (!contenu && final) callbacks.onToken?.(final)
    return {
      content: final,
      ok: true,
      ...(payloadFinal.usage ? { usage: payloadFinal.usage } : {}),
      ...(payloadFinal.model ? { modele: payloadFinal.model } : {}),
      ...(payloadFinal.provider ? { fournisseur: payloadFinal.provider } : {}),
      ...(typeof payloadFinal.dureeMs === 'number' ? { dureeMs: payloadFinal.dureeMs } : {}),
    }
  }
  return {
    content: '',
    ok: false,
    error: 'Flux de réponse interrompu avant la fin.',
  }
}

function hashOptions(opts: AICallOptions): string {
  const histStr = opts.history ? opts.history.map(h => `${h.role}:${h.content}`).join('|') : ''
  return `${opts.systemPrompt}|${opts.userMessage}|${histStr}|${opts.responseFormat ?? 'text'}|${opts.tache ?? ''}|${opts.agentId ?? ''}`
}

class AIClientClass {
  private available: boolean | null = null
  private dedupCache = new Map<string, Promise<AICallResult>>()
  private dedupTTL = 30000 // 30s — couvre les appels simultanés décalés (ex. 3 cartes LangageClair)

  async call(options: AICallOptions): Promise<AICallResult> {
    // Un appel annulable ou en flux n'est jamais partagé via la déduplication :
    // son AbortSignal et ses fragments (onToken) sont propres à l'appelant.
    if (options.signal || options.stream || options.onToken) return this._call(options)
    // Déduplication : si un appel identique est en cours, on réutilise sa promesse
    const key = hashOptions(options)
    const existing = this.dedupCache.get(key)
    if (existing) return existing

    const promise = this._call(options)

    // Nettoyer après résolution
    const cleanup = () => {
      setTimeout(() => this.dedupCache.delete(key), this.dedupTTL)
    }
    promise.then(cleanup, cleanup)

    this.dedupCache.set(key, promise)
    return promise
  }

  private async _call(options: AICallOptions): Promise<AICallResult> {
    try {
      const messages: Array<{ role: string; content: string }> = [
        ...(options.history ?? []),
        { role: 'user', content: options.userMessage },
      ]
      // Garde-fou taille CENTRAL (tous les agents, voie texte) : au-delà du
      // plafond on coupe l'historique ancien — jamais le message courant — en
      // le signalant au modèle. Plafond = tier gratuit Groq (6000, le plus
      // strict) : en dessous, Groq retente (rapide) au lieu de sauter, et le
      // local CPU reste dans son budget. Mesuré : 6096 tokens → 503 partout.
      // Exclu de callJSON (responseFormat json_object) : les paliers JSON ont
      // besoin de leur contexte complet pour rester valides.
      let systemPrompt = options.systemPrompt
      if (options.responseFormat !== 'json_object') {
        const limite = Number(process.env.NEXT_PUBLIC_IA_MAX_INPUT_TOKENS) || 6000
        const jetons = (t: string) => Math.ceil(((t || '').length + 10) / 3)
        let total = messages.reduce((s, m) => s + jetons(m.content), 0) + jetons(options.systemPrompt)
        let tronqueHisto = false
        // Ne tronque QUE l'historique — jamais le message courant (il contient la consigne)
        while (total > limite && messages.length > 1) {
          const retire = messages.shift()!
          total -= jetons(retire.content)
          tronqueHisto = true
        }
        if (tronqueHisto) {
          // Marqueur clair pour que le LLM comprenne la structure
          systemPrompt = `${options.systemPrompt}\n[Note : historique de conversation volumineux — seuls les messages récents sont conservés. La consigne utilisateur est complète et prioritaire.]`
        }
      }

      // Délai navigateur aligné sur le pire cas SERVEUR de callWithFallback :
      // CLOUD_BUDGET_MS (20 s) + LOCAL_BUDGET_MS (120 s) = 140 s + marge.
      // Surchargable via NEXT_PUBLIC_IA_TIMEOUT_MS ; jamais au-delà du
      // maxDuration 300 s de /api/ia/analyze.
      const baseTimeout = Number(process.env.NEXT_PUBLIC_IA_TIMEOUT_MS) || 165000
      const timeout = options.timeoutMs
        ?? Math.min(options.maxTokens && options.maxTokens > 12000 ? baseTimeout * 2 : baseTimeout, 295000)

      // Combiner le timeout interne et l'annulation utilisateur dans UN
      // AbortController, avec nettoyage systématique du timer et du listener.
      const controller = new AbortController()
      let timeoutAtteint = false
      const timer = setTimeout(() => {
        timeoutAtteint = true
        controller.abort()
      }, timeout)
      const surAnnulation = () => controller.abort()
      if (options.signal) {
        if (options.signal.aborted) controller.abort()
        else options.signal.addEventListener('abort', surAnnulation, { once: true })
      }
      const modeFlux = options.stream === true && typeof options.onToken === 'function'
      try {
        const res = await authFetch('/api/ia/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemPrompt,
            messages,
            temperature: options.temperature ?? 0.3,
            maxTokens: options.maxTokens ?? 2048,
            responseFormat: options.responseFormat,
            think: options.think ?? false,
            ...(options.tache ? { tache: options.tache } : {}),
            ...(options.agentId ? { agentId: options.agentId } : {}),
            ...(options.module ? { module: options.module } : {}),
            ...(modeFlux ? { stream: true } : {}),
          }),
          signal: controller.signal,
        })

        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: res.statusText }))
          // Annulation : pas une panne de l'IA.
          if (options.signal?.aborted) {
            return { content: '', ok: false, error: 'Requête annulée', annule: true }
          }
          this.available = false
          const errMsg = err.code ? `${err.error ?? 'Erreur API'} [${err.code}]` : (err.error ?? res.statusText)
          console.error(`[aiClient] API ${res.status}:`, errMsg)
          return { content: '', ok: false, error: errMsg }
        }

        if (modeFlux) {
          const flux = await consommerFluxAnalyse(
            res,
            { onToken: options.onToken, onProgression: options.onProgression },
            controller.signal,
          )
          if (flux.annule) {
            return { content: '', ok: false, error: 'Requête annulée', annule: true }
          }
          if (!flux.ok) {
            this.available = false
            console.error('[aiClient] Flux IA en échec:', flux.error)
            return { content: '', ok: false, error: flux.error }
          }
          this.available = true
          return {
            content: flux.content,
            ok: true,
            usage: flux.usage,
            ...(flux.modele ? { modele: flux.modele } : {}),
            ...(flux.fournisseur ? { fournisseur: flux.fournisseur } : {}),
            ...(flux.dureeMs !== undefined ? { dureeMs: flux.dureeMs } : {}),
          }
        }

        const data = await res.json()
        this.available = true
        if (!data.content) {
          console.error('[aiClient] Réponse API vide — données brutes:', JSON.stringify(data).slice(0, 300))
        }
        return { content: data.content ?? '', ok: true, usage: data.usage ?? undefined }
      } finally {
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', surAnnulation)
      }
    } catch (err: any) {
      // Annulation explicite de l'utilisateur : jamais marquer l'IA en panne.
      if (options.signal?.aborted) {
        return { content: '', ok: false, error: 'Requête annulée', annule: true }
      }
      // Un timeout expiré rejette avec TimeoutError/AbortError. Ce n'est PAS
      // une panne : on ne marque pas l'IA indisponible pour la session.
      const isTimeout =
        err?.name === 'TimeoutError' ||
        err?.name === 'AbortError' ||
        /abort|tim(e|ed)[ -]?out/i.test(String(err?.message ?? ''))
      if (!isTimeout) this.available = false
      if (isTimeout) {
        console.warn('[aiClient] Appel abandonné (délai dépassé):', err?.message)
        return { content: '', ok: false, error: 'Délai dépassé — IA lente, réessayez' }
      }
      console.error('[aiClient] Exception appel API:', err?.message)
      return { content: '', ok: false, error: err?.message }
    }
  }

  // Retourne du JSON parsé ; en cas d'erreur retourne fallback
  async callJSON<T>(options: AICallOptions, fallback: T): Promise<T> {
    const cacheKey = await makeStorageKey({
      systemPrompt: options.systemPrompt,
      userMessage: options.userMessage,
      history: options.history,
      responseFormat: 'json_object',
      tache: options.tache ?? '',
      agentId: options.agentId ?? '',
      module: options.module ?? '',
    })

    const cached = await getCached<T>(cacheKey)
    if (cached !== null) {
      console.log(`[aiClient] Cache HIT (${cacheKey.slice(0, 16)}...)`)
      return cached
    }

    // Déduplication : deux appels callJSON identiques en parallèle (même prompt,
    // même message, même format) partagent un seul déroulé complet de paliers,
    // au lieu de lancer deux fois la boucle de retry / deux requêtes réseau.
    const key = hashOptions({ ...options, responseFormat: 'json_object' })
    const existing = this.dedupCache.get(key)
    if (existing) return existing as Promise<T>

    const promise = this._callJSONWithRetry<T>(options, fallback, cacheKey)

    const cleanup = () => {
      setTimeout(() => this.dedupCache.delete(key), this.dedupTTL)
    }
    promise.then(
      () => cleanup(),
      () => cleanup()
    )
    this.dedupCache.set(key, promise as Promise<AICallResult>)

    return promise
  }

  private async _callJSONWithRetry<T>(options: AICallOptions, fallback: T, cacheKey: string): Promise<T> {
    // Plancher JSON : sous ~1024 tokens, un JSON (même {"texte":"2 phrases"})
    // + response_format json_object est quasi garanti tronqué — constaté en
    // prod : paliers [256/128/64], [512/256/128] → 3 échecs + contenu vide.
    // On remonte donc toute demande < 1024 à 1024 avant de construire les
    // paliers. Pur coût marginal (quelques centaines de tokens).
    const MIN_JSON_TOKENS = 1024
    const demande = options.maxTokens ?? 32768
    const premier = Math.max(demande, MIN_JSON_TOKENS)
    // Paliers : 1er retry à TAILLE IDENTIQUE (un JSON invalide non tronqué
    // vient du sampling, pas de la taille — réduire aggrave la troncature),
    // puis un palier réduit (comportement historique) floaré au plancher.
    const tokenTiers = options.maxTokens
      ? [premier, premier, Math.max(MIN_JSON_TOKENS, Math.floor(premier / 2))]
      : [32768, 16000, 8000]

    // Marqueurs renvoyés par /api/ia/analyze (status 503) :
    //  - ALL_PROVIDERS_FAILED : tous les providers LLM ont échoué ;
    //  - IA_DESACTIVEE / IA_CONFIDENTIALITE : refus de politique du AI Gateway.
    // C'est une panne déterministe : retenter des paliers inférieurs rejouerait la même
    // panne à l'identique (et consumerait du quota/timeout) — on renvoie le fallback.
    const ALL_PROVIDERS_FAILED = 'ALL_PROVIDERS_FAILED'
    const estRefusDeterministe = (message: string | undefined) =>
      !!message && (
        message.includes(ALL_PROVIDERS_FAILED)
        || message.includes('IA_DESACTIVEE')
        || message.includes('IA_CONFIDENTIALITE')
        // Rôle hors périmètre IA (ex. exploitant) : inutile de retenter.
        || message.includes('ROLE_NON_AUTORISE')
      )

    // Le 1er palier garde le timeout standard (la génération complète a besoin
    // de la fenêtre entière pour aboutir). Les paliers de retry, eux, ne servent
    // qu'à re-tester si un JSON mal formé redevient parseable : ils n'ont pas
    // besoin de la fenêtre pleine — un timeout réduit borne le pire cas cumulé
    // sans jamais raccourcir un appel qui réussit.
    // MAIS 20 s → 60 s : l'inférence locale (Ollama CPU, budget serveur 240 s)
    // met 30-60 s après warm-up — à 20 s chaque retry client avortait avant la
    // réponse serveur (contenu vide sur tous les paliers, constaté en prod).
    // Pire cas : 180 + 60 + 60 ≈ 5 min = maxDuration de /api/ia/analyze (300).
    // Exception : tronqué au plafond → UN retry PLUS GRAND (fenêtre pleine),
    // car des paliers plus petits rejoueraient la même troncature en pire.
    const retryTimeoutMs = 60000
    let dernierContenu = ''
    const erreursPaliers: string[] = []
    let bonusTente = false

    for (let i = 0; i < tokenTiers.length; i++) {
      const isFirst = i === 0
      const maxTokens = tokenTiers[i]
      const result = await this._call({
        ...options,
        maxTokens,
        responseFormat: 'json_object',
        timeoutMs: isFirst ? options.timeoutMs : retryTimeoutMs,
      })
      if (result.annule || options.signal?.aborted) return fallback
      if (!result.ok || !result.content) {
        if (result.error) erreursPaliers.push(`palier ${maxTokens}: ${result.error.slice(0, 160)}`)
        // Panne / refus déterministe : quel que soit le palier, retenter rejoue
        // la même panne — on renvoie le fallback direct.
        if (estRefusDeterministe(result.error)) {
          console.error('[aiClient] IA indisponible/refusée par politique — skip des paliers de retry:', result.error)
          return fallback
        }
        continue
      }

      const parsed = this._tryParseJSON(result.content)
      if (parsed !== null && !parsed.repaired) {
        setCached(cacheKey, parsed.parsed).catch(() => {})
        return parsed.parsed as T
      }

      dernierContenu = result.content
      const complete = result.usage?.completion_tokens ?? 0
      // Un JSON qui n'a pu être lu qu'après fermeture des accolades/guillemets
      // est un JSON tronqué : le renvoyer tel quel coupait les réponses IA
      // (message et/ou checklist partiels). On retente avec une fenêtre plus
      // grande avant d'accepter un repli.
      const tronque = parsed?.repaired === true || sembleTronque(result.content, maxTokens, complete)
      if (!bonusTente && tronque) {
        bonusTente = true
        const plusGrand = Math.min(32768, Math.ceil(maxTokens * 1.5))
        if (plusGrand > maxTokens) {
          tokenTiers.splice(i + 1, 0, plusGrand)
          console.warn(`[aiClient] JSON tronqué au plafond (${complete}/${maxTokens}) — retry à ${plusGrand} (fenêtre pleine)`)
          const gros = await this._call({
            ...options,
            maxTokens: plusGrand,
            responseFormat: 'json_object',
            timeoutMs: options.timeoutMs,
          })
          i++
          if (gros.ok && gros.content) {
            const reparsed = this._tryParseJSON(gros.content)
            if (reparsed !== null && !reparsed.repaired) {
              setCached(cacheKey, reparsed.parsed).catch(() => {})
              return reparsed.parsed as T
            }
            dernierContenu = gros.content
          }
          continue
        }
      }

      console.warn(`[aiClient] JSON ${parsed?.repaired ? 'réparé (probablement tronqué)' : 'invalide'} avec maxTokens=${maxTokens}, retry...`)
    }

    console.error(`[aiClient] Échec après tous les paliers maxTokens [${tokenTiers.join('/')}] — prompt : ${(options.systemPrompt || '').slice(0, 80)} — dernier contenu : ${(dernierContenu || '').slice(0, 200)} — erreurs : ${erreursPaliers.join(' | ').slice(0, 500)}`)
    return fallback
  }

  private _tryParseJSON<T>(content: string): { parsed: T; repaired: boolean } | null {
    // Prétraitement : apostrophes échappées (courant en sortie LLM française) — `\'` est invalide en JSON.
    const cleaned = content.replace(/\\'/g, "'")
    const tryParse = (s: string): T => JSON.parse(s) as T
    const tentatives: Array<{ run: () => T | null; repaired: boolean }> = [
      { repaired: false, run: () => tryParse(cleaned) },
      // Bloc markdown ```json ... ```
      { repaired: false, run: () => {
        const m = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/)
        return m ? tryParse(m[1]) : null
      } },
      // Premier objet JSON { ... } — extraction par comptage d'accolades (supporte l'imbrication)
      { repaired: false, run: () => {
        const json = extractBalancedJSON(cleaned)
        return json ? tryParse(json) : null
      } },
      // Réparation JSON tronqué : ferme les guillemets/accolades/crochets manquants
      { repaired: true, run: () => {
        let fixed = cleaned.trim()
        const stack: string[] = []
        let inString = false
        let escape = false
        for (const ch of fixed) {
          if (escape) { escape = false; continue }
          if (ch === '\\') { escape = true; continue }
          if (ch === '"') { inString = !inString; continue }
          if (inString) continue
          if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']')
          if (ch === '}' || ch === ']') {
            if (stack.length > 0 && stack[stack.length - 1] === ch) stack.pop()
          }
        }
        if (inString) fixed += '"'
        for (let i = stack.length - 1; i >= 0; i--) fixed += stack[i]
        return tryParse(fixed)
      } },
      // Très robuste : supprime les caractères non-JSON hors des chaînes, puis retente
      { repaired: true, run: () => {
        let fixed = cleaned.trim()
        if (fixed.startsWith('{') && !fixed.endsWith('}')) {
          fixed = fixed.slice(0, fixed.lastIndexOf('}') + 1)
        }
        return tryParse(fixed)
      } },
    ]

    for (const t of tentatives) {
      try {
        const parsed = t.run()
        if (parsed !== null) return { parsed, repaired: t.repaired }
      } catch {
        continue
      }
    }

    console.error('[aiClient] Échec parsing JSON — réponse brute:', content.slice(0, 500))
    return null
  }

  /** Vide le cache de déduplication (utile après changement significatif de données) */
  clearDedupCache(): void {
    this.dedupCache.clear()
  }

  isAvailable(): boolean | null {
    return this.available
  }
}

export const aiClient = new AIClientClass()

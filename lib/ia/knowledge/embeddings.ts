// lib/ia/knowledge/embeddings.ts
// Embeddings locaux optionnels (Ollama) pour le RAG hybride.
// Souveraineté : aucune API cloud d'embeddings n'est utilisée. Si Ollama ou le
// modèle d'embedding est indisponible, le RAG retombe silencieusement sur le
// moteur hybride local BM25 + trigrammes.

export interface ConfigEmbeddings {
  actif: boolean
  modele: string
  timeoutMs: number
  bases: string[]
}

const RETRY_MS_DEFAUT = 120_000
let indisponibleJusqua = 0

function normaliserBase(brut: string): string {
  return (brut || '')
    .replace(/\/v1\/chat\/completions\/?$/, '')
    .replace(/\/api\/(?:embed|embeddings|tags|generate)\/?$/, '')
    .replace(/\/+$/, '')
}

function basesOllama(env: Record<string, string | undefined>): string[] {
  const brut = env.OLLAMA_URL || env.NEXT_PUBLIC_OLLAMA_URL || env.AERORISQ_API_URL || 'http://localhost:11434'
  const base = normaliserBase(brut)
  const bases = [base]
  if (base.includes('localhost')) bases.push(base.replace('localhost', '127.0.0.1'))
  else if (base.includes('127.0.0.1')) bases.push(base.replace('127.0.0.1', 'localhost'))
  return [...new Set(bases)]
}

export function configurerEmbeddings(
  env: Record<string, string | undefined> = process.env,
): ConfigEmbeddings {
  const drapeau = (env.RAG_EMBEDDINGS_ENABLED || '').trim().toLowerCase()
  const actif = !['false', '0', 'non', 'no', 'off'].includes(drapeau)
  const modele = (env.RAG_EMBEDDINGS_MODEL || 'nomic-embed-text').trim()
  const timeoutBrut = Number(env.RAG_EMBEDDINGS_TIMEOUT_MS)
  const timeoutMs = Number.isFinite(timeoutBrut) && timeoutBrut > 0 ? timeoutBrut : 3000
  return { actif, modele, timeoutMs, bases: basesOllama(env) }
}

export function reinitialiserCacheIndisponibiliteEmbeddings(): void {
  indisponibleJusqua = 0
}

/** Similarité cosinus entre deux vecteurs (0 si dimensions invalides). */
export function cosinusSimilarite(a: number[] | null | undefined, b: number[] | null | undefined): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    const x = Number(a[i]) || 0
    const y = Number(b[i]) || 0
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

function extraireEmbeddings(data: unknown, attendu: number): number[][] | null {
  if (!data || typeof data !== 'object') return null
  const d = data as { embeddings?: unknown; embedding?: unknown }
  if (Array.isArray(d.embeddings)) {
    const ok = d.embeddings.every(v => Array.isArray(v) && v.every(n => typeof n === 'number'))
    if (ok && d.embeddings.length === attendu) return d.embeddings as number[][]
  }
  if (attendu === 1 && Array.isArray(d.embedding) && d.embedding.every(n => typeof n === 'number')) {
    return [d.embedding as number[]]
  }
  return null
}

async function posterJson(url: string, body: unknown, timeoutMs: number): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
}

export interface OptionsEmbeddings {
  timeoutMs?: number
  ignorerCacheIndisponibilite?: boolean
  config?: ConfigEmbeddings
}

/**
 * Génère les embeddings d'un lot de textes via Ollama local.
 * Retourne null (jamais d'exception) si le service/modèle est indisponible.
 */
export async function genererEmbeddings(
  textes: string[],
  options: OptionsEmbeddings = {},
): Promise<number[][] | null> {
  if (!Array.isArray(textes) || textes.length === 0) return []
  const config = options.config ?? configurerEmbeddings()
  if (!config.actif) return null
  const maintenant = Date.now()
  if (!options.ignorerCacheIndisponibilite && maintenant < indisponibleJusqua) return null
  const timeoutMs = options.timeoutMs ?? config.timeoutMs

  let reponseRecue = false
  for (const base of config.bases) {
    try {
      // Endpoint récent Ollama : /api/embed (batch).
      const res = await posterJson(`${base}/api/embed`, { model: config.modele, input: textes }, timeoutMs)
      reponseRecue = true
      if (res.ok) {
        const data = await res.json().catch(() => null)
        const embeddings = extraireEmbeddings(data, textes.length)
        if (embeddings) {
          indisponibleJusqua = 0
          return embeddings
        }
      }
    } catch {
      // essayer la base suivante / l'ancien endpoint
    }
  }

  // Aucun serveur Ollama joignable : inutile de retenter l'ancien endpoint.
  if (!reponseRecue) {
    indisponibleJusqua = Date.now() + RETRY_MS_DEFAUT
    return null
  }

  // Fallback ancien endpoint /api/embeddings (un texte à la fois).
  for (const base of config.bases) {
    try {
      const resultats: number[][] = []
      for (const texte of textes) {
        const res = await posterJson(`${base}/api/embeddings`, { model: config.modele, prompt: texte }, timeoutMs)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        const vecteur = extraireEmbeddings(data, 1)?.[0]
        if (!vecteur) throw new Error('réponse sans embedding')
        resultats.push(vecteur)
      }
      if (resultats.length === textes.length) {
        indisponibleJusqua = 0
        return resultats
      }
    } catch {
      // essayer la base suivante
    }
  }

  indisponibleJusqua = Date.now() + RETRY_MS_DEFAUT
  return null
}

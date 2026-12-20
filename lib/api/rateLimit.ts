// lib/api/rateLimit.ts
// Limiteur de débit simple en mémoire (best-effort, par instance serveur).
// Protège les routes publiques contre les rafales/abus basiques. En production
// multi-instances, compléter par un limiteur partagé (Upstash/Redis) en Phase 2.

import { NextResponse } from 'next/server'

interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

function ipClient(request: Request): string {
  const h = request.headers
  return (h.get('x-forwarded-for') || '').split(',')[0].trim()
    || h.get('x-real-ip')
    || 'unknown'
}

/** Retourne une réponse 429 si la limite est dépassée, sinon null. */
export function limiterRequete(
  request: Request,
  cle: string,
  max: number = 60,
  fenetreMs: number = 60_000,
): NextResponse | null {
  const now = Date.now()
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
  }
  const key = `${cle}:${ipClient(request)}`
  const existant = buckets.get(key)
  if (!existant || existant.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + fenetreMs })
    return null
  }
  existant.count += 1
  if (existant.count <= max) return null
  const retry = Math.max(1, Math.ceil((existant.resetAt - now) / 1000))
  return NextResponse.json(
    { error: 'Trop de requêtes. Veuillez réessayer dans quelques instants.' },
    { status: 429, headers: { 'Retry-After': String(retry) } },
  )
}

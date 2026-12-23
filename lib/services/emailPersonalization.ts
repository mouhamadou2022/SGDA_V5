// lib/services/emailPersonalization.ts
// Personnalisation contextualisée des emails par AERORISQ (AI Gateway).
// Toujours best-effort : si l'IA est indisponible/lente/désactivée, le message
// déterministe est conservé tel quel.

import { executerTacheIA } from '@/lib/ia/gateway'
import { isLLMConfigured } from '@/lib/ia/providers'
import {
  construirePromptPersonnalisationEmail,
  extraireCorpsEmail,
  nettoyerMessageEmail,
} from './emailTemplate'

export interface PersonnalisationEmailArgs {
  sujet: string
  message: string
  prenom?: string | null
  role?: string | null
  contexte?: Record<string, unknown>
}

export interface ResultatPersonnalisationEmail {
  texte: string
  source: 'ia' | 'deterministe'
  fournisseur?: string
}

const cachePersonnalisation = new Map<string, { ts: number; texte: string; fournisseur?: string }>()
const TTL_CACHE_MS = 10 * 60 * 1000
const MAX_CACHE = 100

export function personnalisationEmailActive(env: Record<string, string | undefined> = process.env): boolean {
  const valeur = env.EMAIL_AI_PERSONALIZATION
  if (valeur === undefined || valeur.trim() === '') return true
  return !['false', '0', 'non', 'no', 'off'].includes(valeur.trim().toLowerCase())
}

function delaiDepuisEnv(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.EMAIL_AI_TIMEOUT_MS)
  return Number.isFinite(n) && n >= 1000 ? Math.min(n, 15000) : 7000
}

function nettoyerSortieIA(contenu: string): string {
  let t = String(contenu ?? '').trim()
  t = t.replace(/^```(?:text|markdown)?\s*/i, '').replace(/```$/i, '').trim()
  t = t.replace(/\*\*/g, '').replace(/^#{1,6}\s*/gm, '')
  t = extraireCorpsEmail(t)
  t = t.replace(/\n*\s*(Cordialement|Bien cordialement)[\s\S]*$/i, '').trim()
  return nettoyerMessageEmail(t)
}

export async function personnaliserMessageEmail(
  args: PersonnalisationEmailArgs,
  options?: {
    timeoutMs?: number
    userId?: string | null
    userRole?: string | null
    aerodromeId?: string | null
    signal?: AbortSignal
  },
): Promise<ResultatPersonnalisationEmail> {
  const base = nettoyerMessageEmail(args.message)
  if (!personnalisationEmailActive() || !isLLMConfigured() || !base) {
    return { texte: base, source: 'deterministe' }
  }

  const cle = JSON.stringify([args.sujet, base, args.prenom || '', args.role || '', args.contexte || {}])
  const enCache = cachePersonnalisation.get(cle)
  if (enCache && Date.now() - enCache.ts < TTL_CACHE_MS) {
    return { texte: enCache.texte, source: 'ia', fournisseur: enCache.fournisseur }
  }

  const prompt = construirePromptPersonnalisationEmail({
    sujet: args.sujet,
    message: base,
    prenom: args.prenom,
    role: args.role,
    contexte: args.contexte,
  })
  const timeoutMs = options?.timeoutMs ?? delaiDepuisEnv()
  const controller = new AbortController()
  const minuteur = setTimeout(() => controller.abort(), timeoutMs)
  const surAnnulation = () => controller.abort()
  options?.signal?.addEventListener('abort', surAnnulation, { once: true })

  try {
    const resultat = await executerTacheIA(
      'generation_contenu',
      {
        messages: [
          {
            role: 'system',
            content: "Tu es AERORISQ, assistant institutionnel de l'ANACIM/SGDA. Tu rédiges des notifications claires, sobres et strictement fidèles aux faits fournis. Tu n'inventes jamais de donnée.",
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0.35,
        max_tokens: 260,
        top_p: 0.9,
      },
      {
        userId: options?.userId ?? null,
        userRole: options?.userRole ?? null,
        aerodromeId: options?.aerodromeId ?? null,
        signal: controller.signal,
        metadata: { source: 'email_notification' },
      },
    )
    const texteIa = nettoyerSortieIA(resultat.content)
    const valide = texteIa.length >= 20 && texteIa.length <= 1200
      && !/je suis d[ée]sol[ée]/i.test(texteIa)
    if (!valide) return { texte: base, source: 'deterministe' }

    if (cachePersonnalisation.size >= MAX_CACHE) {
      const premier = cachePersonnalisation.keys().next().value
      if (premier) cachePersonnalisation.delete(premier)
    }
    cachePersonnalisation.set(cle, { ts: Date.now(), texte: texteIa, fournisseur: resultat.provider })
    return { texte: texteIa, source: 'ia', fournisseur: resultat.provider }
  } catch {
    return { texte: base, source: 'deterministe' }
  } finally {
    clearTimeout(minuteur)
    options?.signal?.removeEventListener('abort', surAnnulation)
  }
}

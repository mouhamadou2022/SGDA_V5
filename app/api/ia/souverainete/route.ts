// app/api/ia/souverainete/route.ts
// Manifeste de souveraineté ANACIM (admin uniquement) : configuration IA
// active (sans secret), garanties, observations récentes et procédures de
// rollback. Exportable pour audit / packaging.

import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api/serverAuth'
import { construireManifesteSouverainete } from '@/lib/ia/souverainete/manifeste'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const auth = await requireAuth(request, ['admin'])
    if (!auth.ok) return auth.response

    // Observations des 30 derniers jours (métadonnées seulement).
    let appelsRecents = 0
    let appelsLocaux = 0
    let appelsCloud = 0
    try {
      const debut = new Date(Date.now() - 30 * 86400000).toISOString()
      const { data } = await auth.admin
        .from('ia_gateway_logs')
        .select('mode')
        .gte('created_at', debut)
        .limit(5000)
      for (const l of Array.isArray(data) ? data as Array<{ mode?: string | null }> : []) {
        appelsRecents++
        if (l.mode === 'local') appelsLocaux++
        else if (l.mode === 'cloud') appelsCloud++
      }
    } catch { /* logs absents : zéro */ }

    const env: Record<string, string | undefined> = {
      IA_GATEWAY_ENABLED: process.env.IA_GATEWAY_ENABLED,
      IA_GATEWAY_DISABLED: process.env.IA_GATEWAY_DISABLED,
      IA_AGENTS_ENABLED: process.env.IA_AGENTS_ENABLED,
      IA_MCP_ENABLED: process.env.IA_MCP_ENABLED,
      IA_SKILLS_ENABLED: process.env.IA_SKILLS_ENABLED,
      SGDA_LOCAL_FIRST: process.env.SGDA_LOCAL_FIRST,
      IA_TACHE_DEFAUT: process.env.IA_TACHE_DEFAUT,
      IA_ENABLE_OLLAMA: process.env.IA_ENABLE_OLLAMA,
      IA_ENABLE_GROQ: process.env.IA_ENABLE_GROQ,
      IA_ENABLE_OPENROUTER: process.env.IA_ENABLE_OPENROUTER,
      IA_ENABLE_DEEPSEEK: process.env.IA_ENABLE_DEEPSEEK,
      IA_ENABLE_MISTRAL: process.env.IA_ENABLE_MISTRAL,
      IA_ENABLE_GOOGLE_AI: process.env.IA_ENABLE_GOOGLE_AI,
      IA_ENABLE_CLOUDFLARE: process.env.IA_ENABLE_CLOUDFLARE,
      IA_ENABLE_HUGGINGFACE: process.env.IA_ENABLE_HUGGINGFACE,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
      MISTRAL_API_KEY: process.env.MISTRAL_API_KEY,
      GOOGLE_AI_API_KEY: process.env.GOOGLE_AI_API_KEY,
      CLOUDFLARE_AI_KEY: process.env.CLOUDFLARE_AI_KEY,
      HF_API_KEY: process.env.HF_API_KEY,
      NEXT_PUBLIC_APP_VERSION: process.env.NEXT_PUBLIC_APP_VERSION,
    }

    const manifeste = construireManifesteSouverainete({
      env,
      observations: { appelsRecents, appelsLocaux, appelsCloud },
    })
    return NextResponse.json({ manifeste, disponible: true })
  } catch (e) {
    console.error('[ia/souverainete]', e instanceof Error ? e.message.slice(0, 160) : 'erreur')
    return NextResponse.json({ error: 'Manifeste de souveraineté indisponible.' }, { status: 500 })
  }
}

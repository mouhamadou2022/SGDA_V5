// lib/api/serverAuth.ts
// Authentification serveur centralisée pour les routes API.
// Vérifie le JWT Supabase (Authorization: Bearer ...) puis le rôle applicatif
// dans `utilisateurs`. À utiliser avant toute route utilisant service_role.

import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface AuthContext {
  authId: string
  userId: string | null
  email: string
  role: string | null
  aerodromeId: string | null
}

export type AuthResult =
  | { ok: true; ctx: AuthContext; admin: SupabaseClient }
  | { ok: false; response: NextResponse }

export interface SessionContext {
  authId: string
  email: string
}

export type SessionResult =
  | { ok: true; session: SessionContext; admin: SupabaseClient }
  | { ok: false; response: NextResponse }

export function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

export function getBearerToken(request: Request): string {
  const authHeader = request.headers.get('authorization') || ''
  return authHeader.replace(/^Bearer\s+/i, '').trim()
}

/**
 * Vérifie uniquement le JWT Supabase (sans exiger de ligne `utilisateurs`).
 * Utile pour les routes de rattachement où le profil n'est pas encore lié.
 */
export async function requireSession(request: Request): Promise<SessionResult> {
  const admin = getAdminClient()
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Configuration serveur manquante' }, { status: 500 }),
    }
  }

  const token = getBearerToken(request)
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentification requise' }, { status: 401 }),
    }
  }

  const { data: auth, error: authError } = await admin.auth.getUser(token)
  if (authError || !auth?.user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Session invalide ou expirée' }, { status: 401 }),
    }
  }

  return {
    ok: true,
    admin,
    session: { authId: auth.user.id, email: auth.user.email || '' },
  }
}

export async function requireAuth(
  request: Request,
  rolesAutorises?: readonly string[],
): Promise<AuthResult> {
  const sessionResult = await requireSession(request)
  if (!sessionResult.ok) return sessionResult
  const { admin, session } = sessionResult

  const { data: profil } = await admin
    .from('utilisateurs')
    .select('id, role, aerodrome_id')
    .eq('auth_id', session.authId)
    .maybeSingle()

  const ctx: AuthContext = {
    authId: session.authId,
    userId: profil?.id ?? null,
    email: session.email,
    role: profil?.role ?? null,
    aerodromeId: profil?.aerodrome_id ?? null,
  }

  if (rolesAutorises && rolesAutorises.length > 0) {
    if (!ctx.role || !rolesAutorises.includes(ctx.role)) {
      return {
        ok: false,
        response: NextResponse.json({ error: 'Rôle non autorisé', code: 'ROLE_NON_AUTORISE' }, { status: 403 }),
      }
    }
  }

  if (!ctx.role) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Compte applicatif introuvable' }, { status: 403 }),
    }
  }

  return { ok: true, ctx, admin }
}

/** Vérifie le secret de cron (Authorization: Bearer CRON_SECRET ou ?secret=). */
export function requireCron(request: Request): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return null
  const authHeader = request.headers.get('authorization')
  let urlSecret: string | null = null
  try {
    urlSecret = new URL(request.url).searchParams.get('secret')
  } catch { /* URL relative */ }
  if (authHeader === `Bearer ${cronSecret}` || urlSecret === cronSecret) return null
  return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
}

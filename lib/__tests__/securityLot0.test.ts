// lib/__tests__/securityLot0.test.ts
// NON-RÉGRESSION LOT 0 SÉCURITÉ :
// - plus aucun mot de passe partagé codé en dur ;
// - routes API sensibles protégées par authentification serveur ;
// - helpers mot de passe temporaire / rate limiting / requireAuth ;
// - policies RLS des tables IA restreintes aux authentifiés.

import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'
import { genererMotDePasseTemporaire } from '../api/tempPassword'
import { limiterRequete } from '../api/rateLimit'
import { requireAuth, getBearerToken } from '../api/serverAuth'

jest.mock('next/server', () => ({
  NextResponse: {
    json: (
      body: unknown,
      init?: { status?: number; headers?: Record<string, string> },
    ) => ({
      body,
      status: init?.status ?? 200,
      headers: init?.headers ?? {},
    }),
  },
}))

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(),
}))

const createClientMock = createClient as unknown as jest.Mock
const RACINE = path.resolve(__dirname, '..', '..')

function fakeRequest(headers: Record<string, string> = {}): Request {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  )
  return {
    headers: {
      get: (nom: string) => lower[nom.toLowerCase()] ?? null,
    },
    url: 'http://localhost/api/test',
  } as unknown as Request
}

function clientAdmin(profil: { id?: string; role?: string | null; aerodrome_id?: string | null } | null) {
  return {
    auth: {
      getUser: jest.fn(async (token: string) => {
        if (token === 'jeton-valide') {
          return { data: { user: { id: 'auth-1', email: 'agent@anacim.sn' } }, error: null }
        }
        return { data: { user: null }, error: { message: 'invalid' } }
      }),
    },
    from: jest.fn(() => ({
      select: jest.fn(() => ({
        eq: jest.fn(() => ({
          maybeSingle: jest.fn(async () => ({ data: profil, error: null })),
        })),
      })),
    })),
  }
}

describe('Lot 0 — helpers de sécurité', () => {
  const envInitial = { ...process.env }

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://exemple.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-test'
    createClientMock.mockReset()
  })

  afterAll(() => {
    process.env = envInitial
  })

  test('mot de passe temporaire fort, aléatoire et conforme', () => {
    const vus = new Set<string>()
    for (let i = 0; i < 80; i++) {
      const pwd = genererMotDePasseTemporaire()
      expect(pwd.length).toBe(14)
      expect(pwd).toMatch(/[a-z]/)
      expect(pwd).toMatch(/[A-Z]/)
      expect(pwd).toMatch(/[0-9]/)
      expect(pwd).toMatch(/[!@#$%*\-_=+]/)
      vus.add(pwd)
    }
    expect(vus.size).toBeGreaterThanOrEqual(78)
    expect(genererMotDePasseTemporaire(2).length).toBe(12)
  })

  test('limiteur de débit : bloque après le quota, par IP', () => {
    const cle = `test-${Date.now()}-${Math.random()}`
    const ip1 = fakeRequest({ 'x-forwarded-for': '10.0.0.1' })
    const ip2 = fakeRequest({ 'x-forwarded-for': '10.0.0.2' })
    expect(limiterRequete(ip1, cle, 2)).toBeNull()
    expect(limiterRequete(ip1, cle, 2)).toBeNull()
    const bloque = limiterRequete(ip1, cle, 2) as unknown as { status: number }
    expect(bloque.status).toBe(429)
    expect(limiterRequete(ip2, cle, 2)).toBeNull()
  })

  test('getBearerToken extrait le jeton sans tenir compte de la casse', () => {
    expect(getBearerToken(fakeRequest({ Authorization: 'bearer abc' }))).toBe('abc')
    expect(getBearerToken(fakeRequest())).toBe('')
  })

  test('requireAuth : 401 sans jeton', async () => {
    createClientMock.mockReturnValue(clientAdmin(null))
    const result = await requireAuth(fakeRequest())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(401)
  })

  test('requireAuth : 401 avec jeton invalide', async () => {
    createClientMock.mockReturnValue(clientAdmin(null))
    const result = await requireAuth(fakeRequest({ Authorization: 'Bearer invalide' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(401)
  })

  test('requireAuth : 403 si profil applicatif introuvable', async () => {
    createClientMock.mockReturnValue(clientAdmin(null))
    const result = await requireAuth(fakeRequest({ Authorization: 'Bearer jeton-valide' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(403)
  })

  test('requireAuth : 403 si rôle non autorisé', async () => {
    createClientMock.mockReturnValue(clientAdmin({ id: 'u1', role: 'guest', aerodrome_id: null }))
    const result = await requireAuth(
      fakeRequest({ Authorization: 'Bearer jeton-valide' }),
      ['admin'],
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(403)
  })

  test('requireAuth : contexte renseigné pour un rôle autorisé', async () => {
    createClientMock.mockReturnValue(
      clientAdmin({ id: 'u1', role: 'admin', aerodrome_id: 'aero-1' }),
    )
    const result = await requireAuth(
      fakeRequest({ Authorization: 'Bearer jeton-valide' }),
      ['admin'],
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.ctx).toMatchObject({
        authId: 'auth-1',
        userId: 'u1',
        email: 'agent@anacim.sn',
        role: 'admin',
        aerodromeId: 'aero-1',
      })
    }
  })
})

describe('Lot 0 — non-régression du code source', () => {
  function fichiersSources(dir: string): string[] {
    const out: string[] = []
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (['node_modules', '.next', '__tests__', 'coverage'].includes(ent.name)) continue
        out.push(...fichiersSources(p))
      } else if (/\.(ts|tsx)$/.test(ent.name)) {
        out.push(p)
      }
    }
    return out
  }

  test('aucun mot de passe partagé codé en dur dans le code applicatif', () => {
    const sources = ['app', 'lib', 'components'].flatMap(d =>
      fichiersSources(path.join(RACINE, d)),
    )
    const fautifs = sources.filter(f =>
      fs.readFileSync(f, 'utf8').includes('AnacimDNS@2026'),
    )
    expect(fautifs).toEqual([])
  })

  test('toutes les routes API sont protégées ou explicitement publiques et limitées', () => {
    const routesApi = fichiersSources(path.join(RACINE, 'app', 'api'))
      .filter(f => f.replace(/\\/g, '/').endsWith('/route.ts'))
    const publiques = new Set([
      'app/api/auth/login-code/route.ts',
      'app/api/auth/demande-acces/route.ts',
      'app/api/auth/recovery/route.ts',
      'app/api/aerorisq/assistant/route.ts',
      'app/api/aerorisq/supervision-publique/route.ts',
    ])
    // authentifierConnecteur : authentification par jeton Bearer hashé des
    // connecteurs d'interopérabilité encadrée (scopes + expiration + audit).
    // verifierJwt : routes ONLYOFFICE (désactivé par défaut) dont le Document
    // Server n'a pas de session Supabase ; elles exigent un JWT signé court
    // (secret serveur, expiration) et répondent 503 tant que non configurées.
    const protections = /requireAuth|requireSession|requireCron|CRON_SECRET|auth\.getUser|authentifierConnecteur|verifierJwt/
    const nonProtegees: string[] = []
    const publiquesNonLimitees: string[] = []
    for (const f of routesApi) {
      const rel = path.relative(RACINE, f).replace(/\\/g, '/')
      const contenu = fs.readFileSync(f, 'utf8')
      if (publiques.has(rel)) {
        if (!contenu.includes('limiterRequete')) publiquesNonLimitees.push(rel)
      } else if (!protections.test(contenu)) {
        nonProtegees.push(rel)
      }
    }
    expect(nonProtegees).toEqual([])
    expect(publiquesNonLimitees).toEqual([])
  })

  test('RLS : les tables IA ne sont plus lisibles en anon', () => {
    const dossierSql = path.join(RACINE, 'supabase', 'sql')
    const sql = fs.readdirSync(dossierSql)
      .filter(f => /^\d+_.*\.sql$/.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map(f => fs.readFileSync(path.join(dossierSql, f), 'utf8'))
      .join('\n')
    expect(sql).not.toMatch(/CREATE POLICY "ia_lecture_publique"/)
    expect(sql).not.toMatch(/CREATE POLICY "prediction_suivi_lecture_publique"/)
    for (const table of [
      'ia_langage_clair',
      'ia_training_dataset',
      'ia_training_logs',
      'ml_samples',
    ]) {
      expect(sql).toMatch(
        new RegExp(`CREATE POLICY "ia_lecture_authentifiee" ON ${table}[\\s\\S]{0,80}?TO authenticated`),
      )
    }
    expect(sql).toMatch(
      /CREATE POLICY "prediction_suivi_lecture_authentifiee" ON prediction_suivi[\s\S]{0,80}?TO authenticated/,
    )
  })
})

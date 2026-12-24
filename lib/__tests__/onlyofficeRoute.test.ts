// lib/__tests__/onlyofficeRoute.test.ts
// Tests ciblés des routes serveur ONLYOFFICE : configuration absente,
// callback non signé refusé, rapport signé non modifiable, sauvegarde valide.

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    }),
  },
}))

jest.mock('../api/serverAuth', () => ({
  getAdminClient: jest.fn(),
  requireAuth: jest.fn(),
}))

import { POST as preparePOST } from '../../app/api/rapports/onlyoffice/route'
import { POST as callbackPOST } from '../../app/api/rapports/onlyoffice/callback/route'
import { getAdminClient, requireAuth } from '../api/serverAuth'
import { creerJetonJwtInterne, signerJwt } from '../onlyoffice/jwt'

const SECRET = 'secret-route-onlyoffice'
const adminMock = getAdminClient as unknown as jest.Mock
const authMock = requireAuth as unknown as jest.Mock

function adminFake(options: { statut?: string; dernier?: unknown } = {}) {
  const upload = jest.fn(async () => ({ data: { path: 'ok' }, error: null }))
  const remove = jest.fn(async () => ({ data: null, error: null }))
  const insert = jest.fn(() => ({
    select: () => ({
      single: async () => ({ data: { id: 'doc-2', version: 2 }, error: null }),
    }),
  }))
  const from = jest.fn((table: string) => {
    if (table === 'surveillances') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: 's1', statut: options.statut ?? 'en_cours', chef_id: 'u1' },
              error: null,
            }),
          }),
        }),
      }
    }
    if (table === 'rapport_documents_word') {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: options.dernier ?? null, error: null }),
              }),
            }),
          }),
        }),
        insert,
      }
    }
    throw new Error(`Table inattendue : ${table}`)
  })
  return {
    from,
    insert,
    storage: {
      getBucket: jest.fn(async () => ({ error: null })),
      createBucket: jest.fn(async () => ({ error: null })),
      from: jest.fn(() => ({ upload, remove })),
      upload,
      remove,
    },
  }
}

function requeteCallback(url: string, body: unknown, enTetes: Record<string, string> = {}): Request {
  const minuscules: Record<string, string> = {}
  for (const [cle, valeur] of Object.entries(enTetes)) minuscules[cle.toLowerCase()] = valeur
  return {
    url,
    headers: { get: (nom: string) => minuscules[String(nom).toLowerCase()] ?? null },
    text: async () => JSON.stringify(body),
  } as unknown as Request
}

describe('routes ONLYOFFICE', () => {
  const envAvant = { ...process.env }
  const fetchAvant = global.fetch

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.ONLYOFFICE_DOCUMENT_SERVER_URL = 'https://onlyoffice.test'
    process.env.ONLYOFFICE_JWT_SECRET = SECRET
    process.env.ONLYOFFICE_APP_URL = 'https://sgda.test'
  })

  afterAll(() => {
    process.env = envAvant
    global.fetch = fetchAvant
  })

  test('prepare : 503 si ONLYOFFICE n’est pas configuré', async () => {
    authMock.mockResolvedValue({
      ok: true,
      ctx: { authId: 'auth-1', userId: 'u1', email: 'u1@anacim.sn', role: 'inspector', aerodromeId: null },
      admin: adminFake(),
    })
    delete process.env.ONLYOFFICE_DOCUMENT_SERVER_URL
    const res: any = await preparePOST({} as Request)
    expect(res.status).toBe(503)
    expect(res.body.code).toBe('ONLYOFFICE_NON_CONFIGURE')
    expect(authMock).toHaveBeenCalledWith(expect.anything(), ['admin', 'inspector'])
  })

  test('callback : refuse un JWT ONLYOFFICE invalide', async () => {
    const sessionJeton = creerJetonJwtInterne(
      { typ: 'callback', sid: 's1', key: 'k1', userId: 'u1', userName: 'Inspecteur', nom: 'Rapport.docx' },
      SECRET,
      3600,
    )
    const res: any = await callbackPOST(requeteCallback(
      `https://sgda.test/api/rapports/onlyoffice/callback?session=${encodeURIComponent(sessionJeton)}`,
      { key: 'k1', status: 2, url: 'https://ds.test/cache/doc.docx', token: signerJwt({ key: 'k1', status: 2 }, 'mauvais-secret') },
    ))
    expect(res.status).toBe(403)
    expect(res.body.error).toBe(1)
    expect(adminMock).not.toHaveBeenCalled()
  })

  test('callback : refuse de modifier un rapport signé', async () => {
    const admin = adminFake({ statut: 'rapport_signe' })
    adminMock.mockReturnValue(admin)
    const sessionJeton = creerJetonJwtInterne(
      { typ: 'callback', sid: 's1', key: 'k1', userId: 'u1', userName: 'Inspecteur', nom: 'Rapport.docx' },
      SECRET,
      3600,
    )
    const dsJeton = signerJwt({ key: 'k1', status: 2, url: 'https://ds.test/cache/doc.docx' }, SECRET)
    const res: any = await callbackPOST(requeteCallback(
      `https://sgda.test/api/rapports/onlyoffice/callback?session=${encodeURIComponent(sessionJeton)}`,
      { token: dsJeton },
      { Authorization: `Bearer ${dsJeton}` },
    ))
    expect(res.status).toBe(409)
    expect(res.body.error).toBe(1)
    expect(admin.storage.upload).not.toHaveBeenCalled()
  })

  test('callback : sauvegarde une nouvelle version DOCX après vérification des deux JWT', async () => {
    const admin = adminFake({ statut: 'en_cours', dernier: null })
    adminMock.mockReturnValue(admin)
    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00])
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: async () => docx.buffer.slice(docx.byteOffset, docx.byteOffset + docx.byteLength),
    })) as unknown as typeof fetch

    const sessionJeton = creerJetonJwtInterne(
      { typ: 'callback', sid: 's1', key: 'k1', userId: 'u1', userName: 'Inspecteur Test', nom: 'Rapport GOTT.docx' },
      SECRET,
      3600,
    )
    const dsJeton = signerJwt({ key: 'k1', status: 6, url: 'https://ds.test/cache/doc.docx' }, SECRET)
    const res: any = await callbackPOST(requeteCallback(
      `https://sgda.test/api/rapports/onlyoffice/callback?session=${encodeURIComponent(sessionJeton)}`,
      { token: dsJeton },
    ))

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ error: 0 })
    expect(admin.storage.upload).toHaveBeenCalledTimes(1)
    expect(admin.insert).toHaveBeenCalledWith(expect.objectContaining({
      surveillance_id: 's1',
      version: 1,
      source: 'onlyoffice',
      statut: 'enregistre',
      auteur_id: 'u1',
      auteur_nom: 'Inspecteur Test',
      nom_fichier: 'Rapport GOTT.docx',
      cle_onlyoffice: 'k1',
    }))
  })

  test('callback : acknowledge sans créer de version si le contenu est inchangé', async () => {
    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])
    const { sha256Buffer } = await import('../onlyoffice/service')
    const admin = adminFake({
      statut: 'en_cours',
      dernier: { sha256: sha256Buffer(docx), version: 1, source: 'onlyoffice' },
    })
    adminMock.mockReturnValue(admin)
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      arrayBuffer: async () => docx.buffer.slice(docx.byteOffset, docx.byteOffset + docx.byteLength),
    })) as unknown as typeof fetch

    const sessionJeton = creerJetonJwtInterne(
      { typ: 'callback', sid: 's1', key: 'k1', userId: 'u1', userName: 'Inspecteur', nom: 'Rapport.docx' },
      SECRET,
      3600,
    )
    const dsJeton = signerJwt({ key: 'k1', status: 2, url: 'https://ds.test/cache/doc.docx' }, SECRET)
    const res: any = await callbackPOST(requeteCallback(
      `https://sgda.test/api/rapports/onlyoffice/callback?session=${encodeURIComponent(sessionJeton)}`,
      { token: dsJeton },
    ))
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ error: 0 })
    expect(admin.storage.upload).not.toHaveBeenCalled()
    expect(admin.insert).not.toHaveBeenCalled()
  })
})

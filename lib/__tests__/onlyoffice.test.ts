// lib/__tests__/onlyoffice.test.ts
// Vérifie la brique ONLYOFFICE : JWT HS256, configuration signée, callback
// vérifié, tokens internes et utilitaires documents Word.

import {
  creerJetonJwtInterne,
  extraireTokenAuthorization,
  signerJwt,
  verifierJwt,
} from '../onlyoffice/jwt'
import {
  construireConfigurationEditeur,
  estRapportSigne,
  lireConfigOnlyOffice,
  resoudreUrlApp,
} from '../onlyoffice/config'
import {
  extraireCallbackOnlyOfficeVerifie,
  reecrireUrlInterneDocumentServer,
} from '../onlyoffice/callback'
import {
  estDocxValide,
  normaliserNomFichierWord,
  sha256Buffer,
} from '../onlyoffice/service'

const SECRET = 'secret-test-onlyoffice'

// Environnement Jest jsdom : Request/Headers ne sont pas toujours exposés.
function requeteFactice(url: string, enTetes: Record<string, string> = {}): Request {
  const minuscules: Record<string, string> = {}
  for (const [cle, valeur] of Object.entries(enTetes)) minuscules[cle.toLowerCase()] = valeur
  return {
    url,
    headers: {
      get: (nom: string) => minuscules[String(nom).toLowerCase()] ?? null,
    },
  } as unknown as Request
}

describe('onlyoffice - JWT HS256', () => {
  test('signe et vérifie un payload arbitraire', () => {
    const config = {
      document: { key: 'cle-1', url: 'https://app.test/fichier' },
      editorConfig: { callbackUrl: 'https://app.test/callback' },
    }
    const token = signerJwt(config, SECRET)
    expect(token.split('.')).toHaveLength(3)
    const decode = verifierJwt(token, SECRET)
    expect(decode).toMatchObject(config)
    expect(verifierJwt(token, 'mauvais-secret')).toBeNull()
    expect(verifierJwt(`${token.slice(0, -2)}xx`, SECRET)).toBeNull()
  })

  test('refuse un jeton expiré et gère les jetons internes', () => {
    const expire = signerJwt({ exp: Math.floor(Date.now() / 1000) - 10, status: 2 }, SECRET)
    expect(verifierJwt(expire, SECRET)).toBeNull()

    const interne = creerJetonJwtInterne({ typ: 'file', sid: 's1' }, SECRET, 60)
    const payload = verifierJwt(interne, SECRET, { exigerExpiration: true })
    expect(payload).toMatchObject({ typ: 'file', sid: 's1' })
    expect(typeof payload?.exp).toBe('number')

    // Un jeton sans exp est accepté pour ONLYOFFICE mais refusé pour l'interne.
    const sansExp = signerJwt({ status: 2, key: 'k' }, SECRET)
    expect(verifierJwt(sansExp, SECRET)).not.toBeNull()
    expect(verifierJwt(sansExp, SECRET, { exigerExpiration: true })).toBeNull()
  })

  test('extrait un jeton des en-têtes Bearer/JWT ou brut', () => {
    expect(extraireTokenAuthorization('Bearer abc.def.ghi')).toBe('abc.def.ghi')
    expect(extraireTokenAuthorization('JWT abc')).toBe('abc')
    expect(extraireTokenAuthorization('abc')).toBe('abc')
    expect(extraireTokenAuthorization(null)).toBe('')
  })
})

describe('onlyoffice - configuration éditeur', () => {
  test('construit une configuration Word signée et complète', () => {
    const { config } = construireConfigurationEditeur({
      secretJwt: SECRET,
      cleDocument: 'oo_s1_v1_abc',
      titreDocument: 'Rapport_GOTT.docx',
      urlDocument: 'https://app.test/api/rapports/onlyoffice/fichier?token=file',
      urlCallback: 'https://app.test/api/rapports/onlyoffice/callback?session=cb',
      utilisateur: { id: 'u1', name: 'Inspecteur Test' },
    })
    expect(config.documentType).toBe('word')
    expect(config.document).toMatchObject({
      fileType: 'docx',
      key: 'oo_s1_v1_abc',
      title: 'Rapport_GOTT.docx',
      permissions: { edit: true, review: true, comment: true, download: true, print: true },
    })
    expect(config.editorConfig).toMatchObject({
      mode: 'edit',
      lang: 'fr',
      callbackUrl: 'https://app.test/api/rapports/onlyoffice/callback?session=cb',
      user: { id: 'u1', name: 'Inspecteur Test' },
      customization: { autosave: true, forcesave: true },
    })
    const decode = verifierJwt(String(config.token), SECRET)
    expect(decode).not.toBeNull()
    expect((decode as any).document.key).toBe('oo_s1_v1_abc')
    expect((decode as any).editorConfig.callbackUrl).toContain('/callback?session=cb')
  })

  test('détecte les rapports signés', () => {
    expect(estRapportSigne('rapport_signe')).toBe(true)
    expect(estRapportSigne('transmise')).toBe(true)
    expect(estRapportSigne('archivee')).toBe(true)
    expect(estRapportSigne('en_cours')).toBe(false)
    expect(estRapportSigne(null)).toBe(false)
  })

  test('lit la configuration env et résout l’URL app', () => {
    const avant = { ...process.env }
    try {
      process.env.ONLYOFFICE_DOCUMENT_SERVER_URL = 'https://onlyoffice.test/'
      process.env.ONLYOFFICE_JWT_SECRET = SECRET
      process.env.ONLYOFFICE_APP_URL = 'https://sgda.test/'
      const config = lireConfigOnlyOffice()
      expect(config.configuree).toBe(true)
      expect(config.documentServerUrl).toBe('https://onlyoffice.test')
      expect(resoudreUrlApp(requeteFactice('http://localhost:3000/api'), config)).toBe('https://sgda.test')

      delete process.env.ONLYOFFICE_APP_URL
      const configSansApp = lireConfigOnlyOffice()
      process.env.NEXT_PUBLIC_SITE_URL = 'https://sgda.anacim.sn'
      expect(resoudreUrlApp(requeteFactice('http://localhost:3000/api'), configSansApp)).toBe('https://sgda.anacim.sn')
    } finally {
      process.env = avant
    }
  })
})

describe('onlyoffice - callback', () => {
  test('vérifie le JWT du Document Server fourni dans l’en-tête ou le corps', () => {
    const payload = { key: 'cle-1', status: 2, url: 'https://ds.test/cache/file.docx' }
    const requeteHeader = requeteFactice('https://app.test/api/rapports/onlyoffice/callback', {
      Authorization: `Bearer ${signerJwt(payload, SECRET)}`,
    })
    expect(extraireCallbackOnlyOfficeVerifie(requeteHeader, {}, SECRET)).toMatchObject(payload)

    const requeteCorps = requeteFactice('https://app.test/api/rapports/onlyoffice/callback')
    expect(extraireCallbackOnlyOfficeVerifie(requeteCorps, { token: signerJwt(payload, SECRET) }, SECRET))
      .toMatchObject(payload)

    const requeteInvalide = requeteFactice('https://app.test/api/rapports/onlyoffice/callback', {
      Authorization: `Bearer ${signerJwt(payload, 'autre-secret')}`,
    })
    expect(extraireCallbackOnlyOfficeVerifie(requeteInvalide, {}, SECRET)).toBeNull()
  })

  test('réécrit l’URL de callback vers l’URL interne du Document Server', () => {
    expect(reecrireUrlInterneDocumentServer(
      'https://docs.anacim.sn/cache/files/abc/output.docx?t=1',
      'http://onlyoffice-documentserver',
    )).toBe('http://onlyoffice-documentserver/cache/files/abc/output.docx?t=1')
    expect(reecrireUrlInterneDocumentServer('https://docs.anacim.sn/cache/a.docx')).toBe('https://docs.anacim.sn/cache/a.docx')
  })
})

describe('onlyoffice - utilitaires documents', () => {
  test('normalise les noms de fichier et détecte un DOCX', () => {
    expect(normaliserNomFichierWord('Rapport GOTT 2026.docx')).toBe('Rapport GOTT 2026.docx')
    expect(normaliserNomFichierWord('chemin/../Rapport')).toBe('Rapport.docx')
    expect(normaliserNomFichierWord('')).toBe('Rapport_surveillance.docx')
    expect(normaliserNomFichierWord('a'.repeat(200))).toMatch(/\.docx$/)
    expect(estDocxValide(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]))).toBe(true)
    expect(estDocxValide(Buffer.from('pas-un-docx'))).toBe(false)
  })

  test('calcule une empreinte SHA-256 stable', () => {
    const a = sha256Buffer(Buffer.from('contenu'))
    const b = sha256Buffer(Buffer.from('contenu'))
    expect(a).toBe(b)
    expect(a).toHaveLength(64)
    expect(a).not.toBe(sha256Buffer(Buffer.from('autre')))
  })
})

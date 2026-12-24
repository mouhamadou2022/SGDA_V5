// lib/onlyoffice/config.ts
// Configuration serveur ONLYOFFICE Docs + construction de la configuration
// éditeur signée. Le secret JWT ne quitte jamais le serveur.

import { signerJwt } from './jwt'

export const BUCKET_RAPPORTS_WORD = 'rapport-documents'

/** Statuts pour lesquels le rapport est figé (mêmes statuts que l'UI rapport). */
export const STATUTS_RAPPORT_SIGNES = ['rapport_signe', 'lettre_signee', 'transmise', 'archivee'] as const

export function estRapportSigne(statut?: string | null): boolean {
  return !!statut && (STATUTS_RAPPORT_SIGNES as readonly string[]).includes(statut)
}

function nettoyerUrl(url: string | undefined | null): string {
  return String(url || '').trim().replace(/\/+$/, '')
}

export interface ConfigOnlyOffice {
  configuree: boolean
  documentServerUrl: string
  jwtSecret: string
  /** URL interne du Document Server pour télécharger les fichiers de callback. */
  internalUrl: string
  /** URL publique de l'application telle que le Document Server la voit. */
  appUrl: string
}

export function lireConfigOnlyOffice(): ConfigOnlyOffice {
  const documentServerUrl = nettoyerUrl(process.env.ONLYOFFICE_DOCUMENT_SERVER_URL)
  const jwtSecret = String(process.env.ONLYOFFICE_JWT_SECRET || '').trim()
  return {
    configuree: Boolean(documentServerUrl && jwtSecret),
    documentServerUrl,
    jwtSecret,
    internalUrl: nettoyerUrl(process.env.ONLYOFFICE_INTERNAL_URL),
    appUrl: nettoyerUrl(process.env.ONLYOFFICE_APP_URL),
  }
}

/**
 * Base URL que le Document Server doit utiliser pour télécharger le fichier et
 * appeler le callback. En production, l'origine de la requête est fiable ;
 * en développement derrière Docker, définir ONLYOFFICE_APP_URL.
 */
export function resoudreUrlApp(request: Request, config: ConfigOnlyOffice): string {
  if (config.appUrl) return config.appUrl
  let origine = ''
  try {
    origine = new URL(request.url).origin
  } catch { /* requête non absolue */ }
  if (origine && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(origine)) {
    return nettoyerUrl(origine)
  }
  const configuree = nettoyerUrl(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL)
  return configuree || nettoyerUrl(origine)
}

export interface ParametresConfigurationEditeur {
  secretJwt: string
  cleDocument: string
  titreDocument: string
  urlDocument: string
  urlCallback: string
  utilisateur: { id: string; name: string }
  personnalisation?: Record<string, unknown>
}

/** Construit et signe la configuration DocsAPI.DocEditor. */
export function construireConfigurationEditeur(
  params: ParametresConfigurationEditeur,
): { config: Record<string, unknown> & { token: string } } {
  const configuration = {
    documentType: 'word' as const,
    document: {
      fileType: 'docx' as const,
      key: params.cleDocument,
      title: params.titreDocument,
      url: params.urlDocument,
      permissions: {
        edit: true,
        review: true,
        comment: true,
        fillForms: true,
        modifyContentControl: true,
        modifyFilter: true,
        download: true,
        print: true,
        copy: true,
      },
    },
    editorConfig: {
      callbackUrl: params.urlCallback,
      mode: 'edit' as const,
      lang: 'fr',
      user: params.utilisateur,
      customization: {
        autosave: true,
        forcesave: true,
        compactHeader: false,
        hideRightMenu: false,
        ...(params.personnalisation || {}),
      },
    },
    height: '100%',
    width: '100%',
  }
  return {
    config: {
      ...configuration,
      token: signerJwt(configuration, params.secretJwt),
    },
  }
}

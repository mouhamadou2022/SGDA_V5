// lib/onlyoffice/callback.ts
// Vérification du callback ONLYOFFICE : le jeton JWT du Document Server est la
// source de vérité (le corps JSON brut n'est jamais utilisé sans signature).

import { extraireTokenAuthorization, verifierJwt } from './jwt'

export interface CallbackOnlyOffice {
  key?: string
  status?: number
  url?: string
  users?: string[]
  [cle: string]: unknown
}

/**
 * Vérifie le JWT ONLYOFFICE (corps `token` ou en-têtes Authorization /
 * AuthorizationJwt) et retourne le payload signé contenant `status` et `key`.
 */
export function extraireCallbackOnlyOfficeVerifie(
  request: Request,
  corps: Record<string, unknown>,
  secretJwt: string,
): CallbackOnlyOffice | null {
  const candidats: string[] = []
  if (typeof corps?.token === 'string' && corps.token.trim()) candidats.push(corps.token.trim())
  for (const nom of ['authorization', 'authorizationjwt', 'x-onlyoffice-jwt', 'x-jwt']) {
    const jeton = extraireTokenAuthorization(request.headers.get(nom))
    if (jeton) candidats.push(jeton)
  }
  for (const candidat of candidats) {
    const payload = verifierJwt(candidat, secretJwt)
    if (payload && typeof payload.status === 'number' && typeof payload.key === 'string') {
      return payload as CallbackOnlyOffice
    }
  }
  return null
}

/** Remplace l'origine de l'URL de callback par l'URL interne du Document Server si définie. */
export function reecrireUrlInterneDocumentServer(url: string, internalUrl?: string): string {
  if (!internalUrl) return url
  try {
    const source = new URL(url)
    const interne = new URL(internalUrl)
    source.protocol = interne.protocol
    source.host = interne.host
    return source.toString()
  } catch {
    return url
  }
}

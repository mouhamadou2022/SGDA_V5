// lib/onlyoffice/jwt.ts
// Signature / vérification JWT HS256 sans dépendance externe.
// - Les jetons de configuration/callback ONLYOFFICE sont signés tels quels
//   (pas de claims supplémentaires) pour rester strictement conformes au contrat
//   ONLYOFFICE (le payload doit correspondre à la configuration).
// - Les jetons internes SGDA (URL fichier, session callback) portent iat/exp.

import { createHmac, timingSafeEqual } from 'node:crypto'

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function decoderBase64Url(part: string): Buffer {
  return Buffer.from(part, 'base64url')
}

export interface OptionsVerificationJwt {
  /** Refuse un jeton sans claim exp valide (jetons internes uniquement). */
  exigerExpiration?: boolean
}

export function signerJwt(payload: Record<string, unknown>, secret: string): string {
  if (!secret) throw new Error('Secret JWT manquant.')
  const entete = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const corps = base64Url(JSON.stringify(payload))
  const signature = createHmac('sha256', secret).update(`${entete}.${corps}`).digest()
  return `${entete}.${corps}.${base64Url(signature)}`
}

export function verifierJwt(
  token: string | null | undefined,
  secret: string,
  options: OptionsVerificationJwt = {},
): Record<string, unknown> | null {
  if (!token || !secret) return null
  const parties = token.trim().split('.')
  if (parties.length !== 3) return null
  const [entetePart, corpsPart, signaturePart] = parties
  if (!entetePart || !corpsPart || !signaturePart) return null

  let signature: Buffer
  try {
    signature = decoderBase64Url(signaturePart)
  } catch {
    return null
  }
  const attendue = createHmac('sha256', secret).update(`${entetePart}.${corpsPart}`).digest()
  if (signature.length !== attendue.length || !timingSafeEqual(signature, attendue)) return null

  try {
    const entete = JSON.parse(decoderBase64Url(entetePart).toString('utf8')) as { alg?: string; typ?: string }
    if (entete?.alg !== 'HS256') return null
    const corps = JSON.parse(decoderBase64Url(corpsPart).toString('utf8')) as unknown
    if (!corps || typeof corps !== 'object' || Array.isArray(corps)) return null
    const payload = corps as Record<string, unknown>
    const maintenant = Math.floor(Date.now() / 1000)
    if (typeof payload.exp === 'number' && payload.exp <= maintenant) return null
    if (options.exigerExpiration && typeof payload.exp !== 'number') return null
    return payload
  } catch {
    return null
  }
}

export function creerJetonJwtInterne(
  payload: Record<string, unknown>,
  secret: string,
  dureeSecondes: number,
): string {
  const maintenant = Math.floor(Date.now() / 1000)
  return signerJwt({
    ...payload,
    iat: maintenant,
    exp: maintenant + Math.max(1, Math.floor(dureeSecondes)),
  }, secret)
}

/** Extrait un JWT d'un en-tête HTTP (`Bearer xxx`, `JWT xxx` ou valeur brute). */
export function extraireTokenAuthorization(valeur: string | null | undefined): string {
  if (!valeur) return ''
  const brut = valeur.trim()
  if (!brut) return ''
  const match = brut.match(/^(?:Bearer|JWT)\s+(.+)$/i)
  return (match ? match[1] : brut).trim()
}

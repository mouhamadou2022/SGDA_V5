// lib/api/tempPassword.ts
// Génération de mots de passe temporaires aléatoires (serveur uniquement).
// Remplace le mot de passe partagé qui était codé en dur dans le client.

import { randomBytes, randomInt } from 'crypto'

const MINUSCULES = 'abcdefghijkmnopqrstuvwxyz'
const MAJUSCULES = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CHIFFRES = '23456789'
const SYMBOLES = '!@#$%*-_=+'
const TOUS = MINUSCULES + MAJUSCULES + CHIFFRES + SYMBOLES

/** Mot de passe temporaire fort aléatoire (≥ 1 minuscule, majuscule, chiffre, symbole). */
export function genererMotDePasseTemporaire(longueur = 14): string {
  const n = Math.max(12, Math.min(64, longueur))
  const obligatoires = [
    MINUSCULES[randomInt(MINUSCULES.length)],
    MAJUSCULES[randomInt(MAJUSCULES.length)],
    CHIFFRES[randomInt(CHIFFRES.length)],
    SYMBOLES[randomInt(SYMBOLES.length)],
  ]
  const bytes = randomBytes(n - obligatoires.length)
  const reste = Array.from(bytes, b => TOUS[b % TOUS.length])
  const chars = [...obligatoires, ...reste]
  // Mélange de Fisher-Yates avec crypto
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

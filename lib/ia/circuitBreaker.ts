// lib/ia/circuitBreaker.ts
// Circuit breaker mémoire par couple (provider, modèle).
// Objectif : après un timeout / une panne réseau / un 5xx, ne plus rejouer
// immédiatement le même moteur défaillant à chaque requête (évite de cumuler
// des attentes de plusieurs minutes). Réouverture progressive (half-open) après
// un TTL court, avec backoff exponentiel plafonné.
//
// Purement en mémoire du processus serveur (repart à zéro au redémarrage).
// Ne remplace pas la pause quota (`pausesQuota`) qui gère 401/402/404/429.

export interface EtatCircuit {
  echecs: number
  ouvertJusquA: number
  derniereErreur?: string
}

export interface VerdictCircuit {
  ouvert: boolean
  resteMs: number
  echecs: number
  derniereErreur?: string
}

const etats = new Map<string, EtatCircuit>()

function envMs(cle: string, defaut: number): number {
  const brut = process.env[cle]
  const n = brut ? Number(brut) : NaN
  return Number.isFinite(n) && n > 0 ? n : defaut
}

export const CIRCUIT_BREAKER_BASE_MS = 30_000
export const CIRCUIT_BREAKER_MAX_MS = 5 * 60 * 1000

/** Clé stable (provider + modèle) : un modèle de repli n'est pas bloqué par un autre. */
export function cleCircuit(nomProvider: string, modele: string): string {
  return `${nomProvider}|${modele || 'defaut'}`
}

/** Indique si le circuit est ouvert à l'instant `maintenant`, avec le temps restant. */
export function etatCircuit(
  nomProvider: string,
  modele: string,
  maintenant: number = Date.now(),
): VerdictCircuit {
  const cle = cleCircuit(nomProvider, modele)
  const etat = etats.get(cle)
  if (!etat) return { ouvert: false, resteMs: 0, echecs: 0 }
  if (etat.ouvertJusquA <= maintenant) {
    // Fenêtre écoulée : on autorise une nouvelle tentative (half-open).
    return { ouvert: false, resteMs: 0, echecs: etat.echecs, derniereErreur: etat.derniereErreur }
  }
  return {
    ouvert: true,
    resteMs: etat.ouvertJusquA - maintenant,
    echecs: etat.echecs,
    derniereErreur: etat.derniereErreur,
  }
}

export function circuitEstOuvert(
  nomProvider: string,
  modele: string,
  maintenant: number = Date.now(),
): boolean {
  return etatCircuit(nomProvider, modele, maintenant).ouvert
}

/**
 * Enregistre un échec et ouvre le circuit. Retourne la durée d'ouverture (ms).
 * TTL = base * 2^(echecs-1), plafonné par CIRCUIT_BREAKER_MAX_MS.
 */
export function marquerCircuitEchec(
  nomProvider: string,
  modele: string,
  erreur?: string,
  maintenant: number = Date.now(),
): number {
  const cle = cleCircuit(nomProvider, modele)
  const precedent = etats.get(cle)
  const echecs = (precedent?.echecs ?? 0) + 1
  const base = envMs('IA_CIRCUIT_BREAKER_BASE_MS', CIRCUIT_BREAKER_BASE_MS)
  const max = envMs('IA_CIRCUIT_BREAKER_MAX_MS', CIRCUIT_BREAKER_MAX_MS)
  const duree = Math.min(max, base * Math.pow(2, Math.min(echecs - 1, 4)))
  etats.set(cle, {
    echecs,
    ouvertJusquA: maintenant + duree,
    derniereErreur: erreur?.slice(0, 200),
  })
  return duree
}

/** Succès : referme le circuit et remet le compteur d'échecs à zéro. */
export function fermerCircuit(nomProvider: string, modele: string): void {
  etats.delete(cleCircuit(nomProvider, modele))
}

/** Remise à zéro complète (tests / administration). */
export function reinitialiserCircuits(): void {
  etats.clear()
}

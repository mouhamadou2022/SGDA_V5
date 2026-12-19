// lib/parametres/referentiel.ts — Référentiel aérodromes administrable (régions).
// Les types d'aérodrome, domaines OACI et catégories SSLIA restent des
// référentiels techniques utilisés par les scores/checklists : seules les
// régions (liste de saisie/filtre) sont rendues administrables sans risque.

import { REGIONS } from '../config'

export interface Referentiel {
  regions: string[]
}

export const REFERENTIEL_SETTING_KEY = 'referentiel'
export const REFERENTIEL_STORAGE_KEY = 'sgda-referentiel'

export const DEFAULT_REFERENTIEL: Referentiel = {
  regions: [...REGIONS],
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* défauts */ }
  }
  return {}
}

export function normaliserRegions(raw: unknown): string[] {
  const source = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' && Array.isArray((raw as { regions?: unknown[] }).regions))
      ? (raw as { regions: unknown[] }).regions
      : null
  if (!source) return [...DEFAULT_REFERENTIEL.regions]
  const vues = new Set<string>()
  const resultat: string[] = []
  for (const item of source) {
    if (typeof item !== 'string') continue
    const r = item.trim().replace(/\s+/g, ' ').slice(0, 80)
    if (!r) continue
    const cle = r.toLowerCase()
    if (vues.has(cle)) continue
    vues.add(cle)
    resultat.push(r)
    if (resultat.length >= 40) break
  }
  return resultat.length > 0 ? resultat : [...DEFAULT_REFERENTIEL.regions]
}

export function normaliserReferentiel(raw: unknown): Referentiel {
  const r = asRecord(raw)
  return { regions: normaliserRegions(r.regions) }
}

export function validerReferentiel(referentiel: Referentiel): string[] {
  const erreurs: string[] = []
  if (!Array.isArray(referentiel.regions) || referentiel.regions.length === 0) {
    erreurs.push('Au moins une région est requise.')
  }
  if (referentiel.regions.length > 40) {
    erreurs.push('Le référentiel est limité à 40 régions.')
  }
  if (referentiel.regions.some(r => typeof r !== 'string' || !r.trim())) {
    erreurs.push('Chaque région doit avoir un libellé non vide.')
  }
  if (referentiel.regions.some(r => r.length > 80)) {
    erreurs.push('Un libellé de région dépasse 80 caractères.')
  }
  return erreurs
}

function copieDefauts(): Referentiel {
  return { regions: [...DEFAULT_REFERENTIEL.regions] }
}

export function lireReferentielCache(): Referentiel {
  if (typeof window === 'undefined') return copieDefauts()
  try {
    const raw = window.localStorage.getItem(REFERENTIEL_STORAGE_KEY)
    if (!raw) return copieDefauts()
    return normaliserReferentiel(JSON.parse(raw))
  } catch { return copieDefauts() }
}

let courantRegions: string[] = lireReferentielCache().regions

export function ecrireReferentielCache(referentiel: Referentiel): Referentiel {
  const next = normaliserReferentiel(referentiel)
  courantRegions = [...next.regions]
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(REFERENTIEL_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  return { regions: [...courantRegions] }
}

export function appliquerReferentiel(raw: unknown): Referentiel {
  const next = normaliserReferentiel(raw)
  courantRegions = [...next.regions]
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(REFERENTIEL_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  return { regions: [...courantRegions] }
}

export function lireRegions(): string[] {
  return [...courantRegions]
}

// lib/modulesSettings.ts — Modules désactivés (globalement ou par utilisateur).
// - global : modules optionnels désactivés par l'admin dans app_settings (`modules`).
// - utilisateur : restriction propre à un compte dans user_modules (RLS admin).
// Les workflows verrouillés et les modules protégés (dashboard, paramètres)
// ne sont jamais désactivables.
// Cache localStorage pour un rendu immédiat, synchronisé par PreferencesSync.

'use client'

import { useSyncExternalStore } from 'react'
import { MODULE_IDS, MODULES_PROTEGES } from './moduleCatalog'

export const MODULES_OPTIONNELS = [
  { id: 'formation', label: 'Formation', description: 'Suivi des formations et compétences des inspecteurs.' },
  { id: 'enquetes', label: 'Enquêtes', description: 'Enquêtes et questionnaires de sécurité.' },
  { id: 'messagerie', label: 'Messagerie', description: 'Messagerie interne ANACIM / exploitants.' },
  { id: 'charge', label: 'Charge de travail', description: 'Répartition de la charge des inspecteurs.' },
  { id: 'ml-monitoring', label: 'ML Monitoring', description: 'Supervision technique des modèles IA (admin / inspecteur).' },
  { id: 'agents', label: 'AERORISQ WORKPLACE', description: 'Espace AERORISQ : copilote, entraînement, apprentissage et gouvernance IA.' },
] as const

export type OptionalModuleId = typeof MODULES_OPTIONNELS[number]['id']
const IDS_OPTIONNELS: string[] = MODULES_OPTIONNELS.map(m => m.id)
const INTERDITS = new Set<string>(MODULES_PROTEGES as readonly string[])

export const MODULES_SETTING_KEY = 'modules'
export const MODULES_STORAGE_KEY = 'sgda-modules-config'
export const MODULES_UTILISATEUR_STORAGE_KEY = 'sgda-user-modules-disabled'

const EMPTY: string[] = []

function listeDepuis(raw: unknown): unknown[] {
  let valeur = raw
  if (typeof valeur === 'string') {
    try { valeur = JSON.parse(valeur) } catch { valeur = [] }
  }
  if (Array.isArray(valeur)) return valeur
  if (valeur && typeof valeur === 'object') {
    const obj = valeur as { disabled?: unknown; modules_desactives?: unknown }
    if (Array.isArray(obj.disabled)) return obj.disabled
    if (Array.isArray(obj.modules_desactives)) return obj.modules_desactives
  }
  return []
}

function normaliserGlobal(raw: unknown): string[] {
  return Array.from(new Set(
    listeDepuis(raw).filter((id): id is string => typeof id === 'string' && IDS_OPTIONNELS.includes(id)),
  ))
}

function normaliserUtilisateur(raw: unknown): string[] {
  return Array.from(new Set(
    listeDepuis(raw).filter((id): id is string => typeof id === 'string' && MODULE_IDS.includes(id) && !INTERDITS.has(id)),
  ))
}

function lireCache(key: string): string[] {
  if (typeof window === 'undefined') return EMPTY
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return EMPTY
    return key === MODULES_UTILISATEUR_STORAGE_KEY ? normaliserUtilisateur(raw) : normaliserGlobal(raw)
  } catch { return EMPTY }
}

function ecrireCache(key: string, value: string[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify({ disabled: value }))
  } catch { /* stockage indisponible */ }
}

let disabledGlobal: string[] = lireCache(MODULES_STORAGE_KEY)
let disabledUser: string[] = lireCache(MODULES_UTILISATEUR_STORAGE_KEY)
let combined: string[] = Array.from(new Set([...disabledGlobal, ...disabledUser]))
const listeners = new Set<() => void>()

function recompute() {
  combined = Array.from(new Set([...disabledGlobal, ...disabledUser]))
}

function emit() { listeners.forEach(l => l()) }

export function souscrireModulesDesactives(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getModulesDesactivesSnapshot(): string[] {
  return combined
}

export function getModulesDesactivesServerSnapshot(): string[] {
  return EMPTY
}

/** Liste combinée (global + utilisateur) pour masquer les modules dans l'UI. */
export function useModulesDesactives(): string[] {
  return useSyncExternalStore(souscrireModulesDesactives, getModulesDesactivesSnapshot, getModulesDesactivesServerSnapshot)
}

/** Modules optionnels désactivés globalement (paramétrage admin). */
export function setModulesDesactives(raw: unknown): string[] {
  disabledGlobal = normaliserGlobal(raw)
  ecrireCache(MODULES_STORAGE_KEY, disabledGlobal)
  recompute()
  emit()
  return disabledGlobal
}

/** Modules désactivés pour l'utilisateur connecté (restriction personnelle). */
export function setModulesUtilisateurDesactives(raw: unknown): string[] {
  disabledUser = normaliserUtilisateur(raw)
  ecrireCache(MODULES_UTILISATEUR_STORAGE_KEY, disabledUser)
  recompute()
  emit()
  return disabledUser
}

export function listerModulesDesactives(): string[] {
  return [...disabledGlobal]
}

export function listerModulesUtilisateurDesactives(): string[] {
  return [...disabledUser]
}

export function estModuleDesactive(id: string): boolean {
  return combined.includes(id)
}

/** Normalise une liste de modules désactivés pour un utilisateur (API admin). */
export function normaliserModulesUtilisateur(raw: unknown): string[] {
  return normaliserUtilisateur(raw)
}

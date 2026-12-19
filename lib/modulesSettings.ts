// lib/modulesSettings.ts — Modules optionnels activables/désactivables.
// Volontairement limité à des modules hors workflows verrouillés
// (planning → surveillance → écart → portail exploitant restent toujours actifs).
// Stocké dans app_settings (clé `modules`), cache localStorage pour un rendu immédiat.

'use client'

import { useSyncExternalStore } from 'react'

export const MODULES_OPTIONNELS = [
  { id: 'formation', label: 'Formation', description: 'Suivi des formations et compétences des inspecteurs.' },
  { id: 'enquetes', label: 'Enquêtes', description: 'Enquêtes et questionnaires de sécurité.' },
  { id: 'messagerie', label: 'Messagerie', description: 'Messagerie interne ANACIM / exploitants.' },
  { id: 'charge', label: 'Charge de travail', description: 'Répartition de la charge des inspecteurs.' },
  { id: 'ml-monitoring', label: 'ML Monitoring', description: 'Supervision technique des modèles IA (admin / inspecteur).' },
  { id: 'agents', label: 'Agents IA', description: 'Pilotage des agents IA et de leur apprentissage.' },
] as const

export type OptionalModuleId = typeof MODULES_OPTIONNELS[number]['id']
const IDS_OPTIONNELS: string[] = MODULES_OPTIONNELS.map(m => m.id)

export const MODULES_SETTING_KEY = 'modules'
export const MODULES_STORAGE_KEY = 'sgda-modules-config'

const EMPTY: string[] = []

function normaliserListe(raw: unknown): string[] {
  let valeur = raw
  if (typeof valeur === 'string') {
    try { valeur = JSON.parse(valeur) } catch { valeur = [] }
  }
  const arr = Array.isArray(valeur)
    ? valeur
    : (valeur && typeof valeur === 'object' && Array.isArray((valeur as { disabled?: unknown }).disabled))
      ? (valeur as { disabled: unknown[] }).disabled
      : []
  return Array.from(new Set(arr.filter((id): id is string => typeof id === 'string' && IDS_OPTIONNELS.includes(id))))
}

function lireCache(): string[] {
  if (typeof window === 'undefined') return EMPTY
  try {
    const raw = window.localStorage.getItem(MODULES_STORAGE_KEY)
    if (!raw) return EMPTY
    return normaliserListe(raw)
  } catch { return EMPTY }
}

let disabled: string[] = lireCache()
const listeners = new Set<() => void>()

function emit() { listeners.forEach(l => l()) }

export function souscrireModulesDesactives(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getModulesDesactivesSnapshot(): string[] {
  return disabled
}

export function getModulesDesactivesServerSnapshot(): string[] {
  return EMPTY
}

export function useModulesDesactives(): string[] {
  return useSyncExternalStore(souscrireModulesDesactives, getModulesDesactivesSnapshot, getModulesDesactivesServerSnapshot)
}

export function setModulesDesactives(raw: unknown): string[] {
  disabled = normaliserListe(raw)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MODULES_STORAGE_KEY, JSON.stringify({ disabled }))
    } catch { /* stockage indisponible */ }
  }
  emit()
  return disabled
}

export function estModuleDesactive(id: string): boolean {
  return disabled.includes(id)
}

export function listerModulesDesactives(): string[] {
  return [...disabled]
}

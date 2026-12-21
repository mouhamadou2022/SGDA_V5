'use client'

import localforage from 'localforage'
import type { PersistStorage, StorageValue } from 'zustand/middleware'

const forage = localforage.createInstance({
  name: 'sgda-store',
  storeName: 'app_state',
  description: 'Zustand persist backend — IndexedDB (asynchrone, sans limite de taille)',
})

// Verrouillage d'écriture séquentiel — évite les conflits de concurrence d'écriture
let pendingWrite: Promise<void> = Promise.resolve()
const pendingValue = new Map<string, StorageValue<unknown>>()

// Garde de réhydratation : tant que la lecture IndexedDB initiale n'a pas
// abouti, on refuse toute écriture. Sans cela, un setState précoce (restauration
// du user par SessionBootstrap, thème, data-role…) déclenche la persistance de
// l'état initial encore vide, qui écrase le snapshot métier. Conséquence
// observée : ouverture directe de /surveillance/[id] → « Surveillance non
// trouvée » et perte des données locales à chaque rechargement.
let lectureInitialeTerminee = false

/**
 * Sérialisation à l'épreuve des objets circulaires / non-sérialisables.
 * Un événement DOM (PointerEvent, Event…) ou un objet contenant `window`
 * stocké accidentellement dans le store rendait `JSON.stringify` impossible
 * (Error: Converting circular structure to JSON → Window). On neutralise ces
 * nœuds au lieu de laisser échouer toute la persistance du store.
 */
function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>()
  return JSON.stringify(value, (_key, val) => {
    if (val && typeof val === 'object') {
      // Objets de l'environnement navigateur non sérialisables (Window, Event…)
      if (val === globalThis) return undefined
      if (typeof Window !== 'undefined' && val instanceof Window) return undefined
      if (typeof Event !== 'undefined' && val instanceof Event) return undefined
      if (typeof Node !== 'undefined' && val instanceof Node) return undefined
      if (seen.has(val)) {
        // Référence circulaire → on mentionne la clôture plutôt que de crasher.
        return '[Circular]'
      }
      seen.add(val)
    }
    return val
  })
}

// Coalescence des écritures : plusieurs set() synchrones (ex. création d'un
// planning + retrait d'une suggestion + notifications) ne doivent produire
// qu'UNE sérialisation/écriture IndexedDB du dernier état, pas autant
// d'écritures que de set() (cause de latence UI sur un store volumineux).
let flushPlanifiee = false
function planifierFlush(): void {
  if (flushPlanifiee) return
  flushPlanifiee = true
  Promise.resolve().then(() => {
    flushPlanifiee = false
    if (pendingValue.size === 0) return
    const entries = Array.from(pendingValue.entries())
    pendingValue.clear()
    // Chaîne les écritures pour éviter les conflits IndexedDB, et absorbe
    // les erreurs pour ne jamais bloquer les écritures suivantes.
    pendingWrite = pendingWrite
      .then(async () => {
        for (const [name, value] of entries) {
          try {
            await forage.setItem(name, safeJsonStringify(value))
          } catch { /* persistance best-effort */ }
        }
      })
      .catch(() => {})
  })
}

// Sauvegarde synchrone dans localStorage pour les cas de fermeture inopinée
// Désactivé par défaut pour améliorer les performances - activer seulement si nécessaire
function syncToLocalStorage(name: string, value: StorageValue<unknown>): void {
  // Commenté pour améliorer les performances - localStorage sync cause des ralentissements significatifs
  /*
  try {
    const serialized = safeJsonStringify(value)
    // localStorage limit ~5MB — tronque si trop gros, suffit pour le fallback
    if (serialized.length < 4_000_000) {
      localStorage.setItem(`backup_${name}`, serialized)
    }
  } catch {
    // ignore si localStorage plein
  }
  */
}

export const zustandIDBStorage: PersistStorage<unknown> = {
  getItem: async (name: string) => {
    try {
      const value = await forage.getItem<string>(name)
      if (value !== null) return JSON.parse(value) as StorageValue<unknown>
      // Fallback localStorage si IndexedDB était vide (ex: fermeture avant flush)
      const backup = localStorage.getItem(`backup_${name}`)
      if (backup) {
        try { return JSON.parse(backup) as StorageValue<unknown> } catch { /* ignore */ }
        localStorage.removeItem(`backup_${name}`)
      }
      return null
    } finally {
      // La lecture initiale est terminée : les écritures redeviennent permises.
      lectureInitialeTerminee = true
    }
  },
  setItem: async (name: string, value: StorageValue<unknown>) => {
    // Ignorer les écritures émises avant la fin de la réhydratation.
    if (!lectureInitialeTerminee) return
    pendingValue.set(name, value)
    // Backup synchrone pour survie à la fermeture
    syncToLocalStorage(name, value)
    planifierFlush()
  },
  removeItem: async (name: string) => {
    pendingValue.delete(name)
    localStorage.removeItem(`backup_${name}`)
    await forage.removeItem(name)
  },
}

// Flush sur beforeunload et visibilité cachée
if (typeof window !== 'undefined') {
  const beforeUnloadHandler = () => {
    const promises: Promise<void>[] = []
    for (const [name] of pendingValue) {
      const value = pendingValue.get(name)
      if (value) {
        syncToLocalStorage(name, value)
      }
    }
  }
  window.addEventListener('beforeunload', beforeUnloadHandler)
}

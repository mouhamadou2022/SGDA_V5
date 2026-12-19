// lib/confirmDialog.ts — confirmation accessible partagée (remplace window.confirm)
// Le composant hôte <ConfirmDialogHost /> est monté une seule fois dans le layout.

export type ConfirmVariant = 'danger' | 'warning' | 'primary'

export interface ConfirmDialogOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: ConfirmVariant
}

export interface ConfirmDialogState extends ConfirmDialogOptions {
  id: number
  resolve: (value: boolean) => void
}

let current: ConfirmDialogState | null = null
let counter = 0
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function subscribeConfirmDialog(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getConfirmDialogState(): ConfirmDialogState | null {
  return current
}

/**
 * Ouvre la modale de confirmation partagée et résout `true` si l'utilisateur
 * confirme, `false` s'il annule (bouton, Échap ou clic sur le fond).
 * Repli sur window.confirm si aucun hôte n'est monté (tests isolés).
 */
export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)

  if (listeners.size === 0) {
    try {
      const text = options.title ? `${options.title}\n\n${options.message}` : options.message
      return Promise.resolve(window.confirm(text))
    } catch {
      return Promise.resolve(false)
    }
  }

  if (current) {
    const previous = current
    current = null
    previous.resolve(false)
  }

  return new Promise<boolean>((resolve) => {
    current = {
      id: ++counter,
      title: options.title,
      message: options.message,
      confirmLabel: options.confirmLabel,
      cancelLabel: options.cancelLabel,
      variant: options.variant ?? 'danger',
      resolve,
    }
    emit()
  })
}

export function resolveConfirmDialog(value: boolean) {
  if (!current) return
  const { resolve } = current
  current = null
  emit()
  resolve(value)
}

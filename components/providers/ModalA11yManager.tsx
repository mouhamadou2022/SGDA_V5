'use client'

import { useEffect } from 'react'

/**
 * Gestion globale de l'accessibilité des modales manuelles.
 *
 * Les modales basées sur Radix Dialog et sur FormShell gèrent déjà le focus
 * elles-mêmes (elles portent `data-modal-a11y`). Ce gestionnaire complète les
 * panneaux `role="dialog" aria-modal="true"` construits à la main : nom
 * accessible depuis le titre, focus initial, piège de tabulation, fermeture
 * par Échap et restitution du focus à la fermeture.
 */

const DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]:not([data-modal-a11y])'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

interface ModalRecord {
  dialog: HTMLElement
  overlay: HTMLElement | null
  previousFocus: HTMLElement | null
}

let titleCounter = 0

function isVisible(el: HTMLElement): boolean {
  if (el.hidden) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[hidden]')) return false
  const style = window.getComputedStyle(el)
  return style.display !== 'none' && style.visibility !== 'hidden'
}

function getFocusables(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible)
}

/** Nomme la modale à partir de son titre réel plutôt qu'un libellé générique. */
export function ensureDialogAccessibleName(dialog: HTMLElement): void {
  if (dialog.hasAttribute('aria-labelledby')) return
  const currentLabel = dialog.getAttribute('aria-label')
  if (currentLabel && currentLabel !== 'Fenêtre de dialogue') return

  const title = dialog.querySelector<HTMLElement>(
    '.modal-title, .form-shell-title-text, [role="heading"], h1, h2, h3, h4'
  )
  const text = title?.textContent?.replace(/\s+/g, ' ').trim()
  if (!title || !text) return

  if (!title.id) title.id = `modal-a11y-title-${++titleCounter}`
  dialog.setAttribute('aria-labelledby', title.id)
  if (currentLabel === 'Fenêtre de dialogue') dialog.removeAttribute('aria-label')
}

function findCloseControl(dialog: HTMLElement, overlay: HTMLElement | null): HTMLElement | null {
  const preferred = dialog.querySelectorAll<HTMLElement>(
    '.modal-close, .modal-close-btn, button[aria-label="Fermer la fenêtre"], button[aria-label="Fermer"]'
  )
  for (const el of preferred) {
    if (!(el as HTMLButtonElement).disabled && isVisible(el)) return el
  }

  const labelled = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(
    (btn) =>
      !btn.disabled &&
      isVisible(btn) &&
      /^fermer/i.test((btn.getAttribute('aria-label') || btn.textContent || '').trim())
  )
  if (labelled) return labelled

  // Repli : clic sur le fond, qui déclenche généralement onClose.
  return overlay && overlay !== dialog && isVisible(overlay) ? overlay : null
}

export function ModalA11yManager() {
  useEffect(() => {
    if (typeof document === 'undefined') return

    const stack: ModalRecord[] = []
    let previousBodyOverflow: string | null = null

    const focusInitial = (dialog: HTMLElement) => {
      if (dialog.contains(document.activeElement)) return
      const focusables = getFocusables(dialog)
      const firstField = focusables.find((el) =>
        el.matches('input:not([type="hidden"]), select, textarea')
      )
      const target = firstField ?? focusables[0] ?? dialog
      target.focus({ preventScroll: true })
    }

    const openDialog = (dialog: HTMLElement) => {
      if (stack.some((rec) => rec.dialog === dialog)) return
      const overlay =
        (dialog.closest('.modal-overlay, .modal-backdrop') as HTMLElement | null) ??
        dialog.parentElement
      const previousFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : null

      ensureDialogAccessibleName(dialog)
      if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1')

      stack.push({ dialog, overlay, previousFocus })
      if (previousBodyOverflow === null) {
        previousBodyOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
      }
      focusInitial(dialog)
    }

    const sync = () => {
      // Fermeture des modales retirées du DOM.
      for (let i = stack.length - 1; i >= 0; i--) {
        const rec = stack[i]
        if (rec.dialog.isConnected) continue
        stack.splice(i, 1)
        if (
          rec.previousFocus &&
          rec.previousFocus.isConnected &&
          rec.previousFocus !== document.body
        ) {
          rec.previousFocus.focus({ preventScroll: true })
        }
      }

      if (stack.length === 0 && previousBodyOverflow !== null) {
        document.body.style.overflow = previousBodyOverflow
        previousBodyOverflow = null
      }

      // Ouverture des nouvelles modales.
      document.querySelectorAll<HTMLElement>(DIALOG_SELECTOR).forEach((dialog) => {
        if (!stack.some((rec) => rec.dialog === dialog)) openDialog(dialog)
      })
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const top = stack[stack.length - 1]
      if (!top) return
      const { dialog, overlay } = top

      if (e.key === 'Escape') {
        const target = findCloseControl(dialog, overlay)
        if (!target) return
        e.preventDefault()
        e.stopPropagation()
        target.click()
        return
      }

      if (e.key !== 'Tab') return
      const items = getFocusables(dialog)
      if (items.length === 0) {
        e.preventDefault()
        dialog.focus({ preventScroll: true })
        return
      }

      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null

      if (e.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          e.preventDefault()
          last.focus({ preventScroll: true })
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        e.preventDefault()
        first.focus({ preventScroll: true })
      }
    }

    const observer = new MutationObserver(() => sync())
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'aria-modal'],
    })
    document.addEventListener('keydown', handleKeyDown)
    sync()

    return () => {
      observer.disconnect()
      document.removeEventListener('keydown', handleKeyDown)
      if (previousBodyOverflow !== null) {
        document.body.style.overflow = previousBodyOverflow
      }
    }
  }, [])

  return null
}

export default ModalA11yManager

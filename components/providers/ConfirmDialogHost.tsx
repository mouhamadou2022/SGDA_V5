'use client'

import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Info, X } from 'lucide-react'
import {
  getConfirmDialogState,
  resolveConfirmDialog,
  subscribeConfirmDialog,
} from '@/lib/confirmDialog'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function ConfirmDialogHost() {
  const state = useSyncExternalStore(
    subscribeConfirmDialog,
    getConfirmDialogState,
    () => null,
  )
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const cancelRef = useRef<HTMLButtonElement | null>(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    if (!state) return
    const dialog = dialogRef.current
    if (!dialog) return

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null

    // Focus sûr par défaut sur « Annuler » pour une action destructrice.
    const focusTimer = window.setTimeout(() => {
      cancelRef.current?.focus({ preventScroll: true })
    }, 0)

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        resolveConfirmDialog(false)
        return
      }
      if (e.key !== 'Tab') return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((el) => !el.hasAttribute('disabled') && !el.hidden)
      if (items.length === 0) {
        e.preventDefault()
        dialog.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement as HTMLElement | null
      if (e.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          e.preventDefault()
          last.focus()
        }
      } else if (active === last || !dialog.contains(active)) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true })
      }
    }
  }, [state])

  if (!state || typeof document === 'undefined') return null

  const variant = state.variant ?? 'danger'
  const Icon = variant === 'primary' ? Info : AlertTriangle
  const confirmClass = variant === 'danger'
    ? 'btn btn-danger'
    : variant === 'warning'
      ? 'btn btn-warning'
      : 'btn btn-primary'

  return createPortal(
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) resolveConfirmDialog(false)
      }}
    >
      <div
        ref={dialogRef}
        className="modal-content confirm-dialog max-w-md"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-modal-a11y="managed"
        tabIndex={-1}
      >
        <div className="modal-header confirm-dialog-header">
          <div className="confirm-dialog-title-wrap">
            <span className={`confirm-dialog-icon ${variant}`} aria-hidden="true">
              <Icon className="w-5 h-5" />
            </span>
            <h2 id={titleId} className="modal-title">{state.title}</h2>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={() => resolveConfirmDialog(false)}
            aria-label="Fermer la confirmation"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <p id={descId} className="confirm-dialog-message">{state.message}</p>
        </div>

        <div className="modal-footer">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-secondary"
            onClick={() => resolveConfirmDialog(false)}
          >
            {state.cancelLabel || 'Annuler'}
          </button>
          <button
            type="button"
            className={confirmClass}
            onClick={() => resolveConfirmDialog(true)}
          >
            {state.confirmLabel || 'Confirmer'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default ConfirmDialogHost

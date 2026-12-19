'use client'

import React, { useEffect, useId, useRef, useState, memo } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

const SIZE_MAP: Record<string, string> = {
  sm:  'max-w-sm', md:  'max-w-md', lg:  'max-w-lg',
  xl:  'max-w-xl', '2xl': 'max-w-2xl', '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl', '5xl': 'max-w-5xl', '6xl': 'max-w-6xl', '7xl': 'max-w-7xl',
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export interface FormTab {
  id: string
  label: string
  icon?: React.ComponentType<{ className?: string }>
  badge?: string | number
}

export const FormProgressContext = React.createContext<(n: number) => void>(() => {})

export interface FormShellProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  icon: React.ComponentType<{ className?: string }>
  size?: keyof typeof SIZE_MAP
  tabs?: FormTab[]
  activeTab?: string
  onTabChange?: (id: string) => void
  footer?: React.ReactNode
  children: React.ReactNode
  dataRole?: string
  /** Progression contrôlée par le parent (prioritaire sur la progression interne). */
  progress?: number
}

export const FormShell = memo(function FormShell({
  open, onClose, title, subtitle, icon: Icon, size = '3xl',
  tabs, activeTab, onTabChange, footer, children, dataRole, progress,
}: FormShellProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [internalProgress, setInternalProgress] = useState(0)
  const titleId = useId()
  const subtitleId = useId()

  // Accessibilité de la modale : rôle dialog, focus piégé, focus rendu au
  // déclencheur à la fermeture, verrou du défilement de la page.
  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (!dialog) return

    const previouslyFocused = document.activeElement as HTMLElement | null
    const getFocusables = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => !el.hidden && !el.closest('[hidden]')
      )

    // Priorité au premier champ de saisie ; sinon premier contrôle focusable.
    if (!dialog.contains(document.activeElement)) {
      const firstField = dialog.querySelector<HTMLElement>(
        '.form-shell-body input:not([disabled]):not([type="hidden"]), ' +
        '.form-shell-body select:not([disabled]), ' +
        '.form-shell-body textarea:not([disabled])'
      )
      const target = firstField ?? getFocusables()[0] ?? dialog
      target.focus({ preventScroll: true })
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = getFocusables()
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
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true })
      }
    }
  }, [open])

  useEffect(() => { if (open) setInternalProgress(0) }, [open])

  if (!open) return null

  const maxW = SIZE_MAP[size] ?? SIZE_MAP['3xl']
  const hasTabs = tabs && tabs.length > 0
  const shownProgress = Math.min(100, Math.max(0, progress === undefined ? internalProgress : progress))
  const progressText = shownProgress < 100 ? `Complétion ${shownProgress}%` : 'Formulaire complet'

  const modal = (
    <div ref={overlayRef} className="modal-overlay" data-role={dataRole}>
      <div
        ref={dialogRef}
        className={`form-shell-content ${maxW}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        data-modal-a11y="managed"
        tabIndex={-1}
      >
        <div className="form-shell-inner">
          <div className="form-shell-header">
            <div className="form-shell-title">
              <span className="form-shell-icon-wrap" aria-hidden="true"><Icon className="w-5 h-5 text-white" /></span>
              <div>
                <span id={titleId} className="form-shell-title-text">{title}</span>
                {subtitle && <span id={subtitleId} className="form-shell-subtitle">{subtitle}</span>}
              </div>
            </div>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Fermer la fenêtre"><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>

          <div
            className="form-shell-progress-track"
            role="progressbar"
            aria-label="Progression du formulaire"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={shownProgress}
            aria-valuetext={progressText}
          >
            <div className="form-shell-progress-fill" style={{ width: `${shownProgress}%` }} />
            <span className="form-shell-progress-label" aria-hidden="true">
              {shownProgress < 100 ? `Complétion ${shownProgress}%` : '✓ Formulaire complet'}
            </span>
          </div>

          {hasTabs && (
            <div className="tabs form-shell-tabs">
              {tabs!.map(tab => {
                const TabIcon = tab.icon
                const isActive = activeTab === tab.id
                return (
                  <button key={tab.id} type="button" className={`tab ${isActive ? 'active' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => onTabChange?.(tab.id)}>
                    {TabIcon && <TabIcon className="tab-icon" />}{tab.label}
                    {tab.badge !== undefined && <span className="badge neutral ml-1 text-xs">{tab.badge}</span>}
                  </button>
                )
              })}
            </div>
          )}

          <div className="form-shell-body">
            <FormProgressContext.Provider value={setInternalProgress}>
              {children}
            </FormProgressContext.Provider>
          </div>

          {footer && <div className="form-shell-footer">{footer}</div>}
        </div>
      </div>
    </div>
  )

  return createPortal(modal, document.body)
})

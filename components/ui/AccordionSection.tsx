// components/ui/AccordionSection.tsx
'use client'

import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

const STORAGE_PREFIX = 'sgda:accordion:'

interface AccordionSectionProps {
  icon?: ReactNode
  /** Render `icon` as-is (no brand tile) — e.g. an avatar. */
  iconBare?: boolean
  title: ReactNode
  subtitle?: ReactNode
  badges?: ReactNode
  /** Extra buttons / controls in the header (right side, separated from the trigger). */
  actions?: ReactNode
  defaultOpen?: boolean
  onToggle?: (open: boolean) => void
  /** Memorise l'état ouvert/fermé dans la session du navigateur. */
  persistKey?: string
  density?: 'default' | 'dense'
  children: ReactNode
  className?: string
  headerClassName?: string
  contentClassName?: string
}

interface GroupControl {
  signal: number
  open: boolean
}

const AccordionGroupContext = createContext<GroupControl | null>(null)

export function AccordionSection({
  icon,
  iconBare = false,
  title,
  subtitle,
  badges,
  actions,
  defaultOpen = false,
  onToggle,
  persistKey,
  density = 'default',
  children,
  className = '',
  headerClassName = '',
  contentClassName = '',
}: AccordionSectionProps) {
  const reactId = useId()
  const buttonId = `accordion-trigger-${reactId}`
  const panelId = `accordion-panel-${reactId}`
  const dense = density === 'dense'
  const [isOpen, setIsOpen] = useState(defaultOpen)
  const group = useContext(AccordionGroupContext)

  const applyOpen = (next: boolean, persist = true) => {
    setIsOpen(next)
    onToggle?.(next)
    if (persist && persistKey) {
      try {
        window.sessionStorage.setItem(STORAGE_PREFIX + persistKey, next ? '1' : '0')
      } catch {
        // Stockage indisponible (navigation privée, quota) : l'état reste local.
      }
    }
  }

  // Restaure l'état mémorisé après le montage (évite tout écart d'hydratation).
  useEffect(() => {
    if (!persistKey) return
    try {
      const stored = window.sessionStorage.getItem(STORAGE_PREFIX + persistKey)
      if (stored === '0') setIsOpen(false)
      if (stored === '1') setIsOpen(true)
    } catch {
      // Stockage indisponible : on garde defaultOpen.
    }
  }, [persistKey])

  // « Tout développer / Tout replier » piloté par AccordionGroup.
  const groupSignal = group?.signal ?? 0
  const groupOpen = group?.open ?? false
  const lastSignal = useRef(0)
  useEffect(() => {
    if (!groupSignal || groupSignal === lastSignal.current) return
    lastSignal.current = groupSignal
    applyOpen(groupOpen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupSignal])

  const toggle = () => applyOpen(!isOpen)

  return (
    <div className={cn('card accordion-section overflow-hidden shadow-sm', className)}>
      <div className={cn('flex items-center gap-2', dense ? 'px-3 py-1.5' : 'px-4 py-2.5', headerClassName)}>
        <h3 className="flex-1 min-w-0 m-0">
          <button aria-label="Déplier"
            id={buttonId}
            type="button"
            aria-expanded={isOpen}
            aria-controls={panelId}
            onClick={toggle}
            className="accordion-trigger flex items-center gap-3 w-full min-w-0 text-left cursor-pointer rounded-lg"
          >
            {icon && (iconBare ? (
              <span className="shrink-0">{icon}</span>
            ) : (
              <span
                className={cn(
                  'bg-brand flex items-center justify-center shrink-0',
                  dense ? 'w-7 h-7 rounded-md' : 'w-8 h-8 rounded-lg'
                )}
              >
                {icon}
              </span>
            ))}
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-2 flex-wrap">
                <span className={cn('min-w-0 font-semibold text-foreground', dense ? 'text-[13px]' : 'text-sm')}>
                  {title}
                </span>
                {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
                {badges}
              </span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200',
                isOpen && 'rotate-180'
              )}
            />
          </button>
        </h3>

        {actions && (
          <div
            className="flex items-center gap-1.5 shrink-0 pl-3 border-l border-border"
            onClick={(e) => e.stopPropagation()}
          >
            {actions}
          </div>
        )}
      </div>

      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        hidden={!isOpen}
        className={cn(
          'border-t border-border bg-background/40',
          dense ? 'p-3 space-y-3' : 'p-4 space-y-4',
          contentClassName
        )}
      >
        {children}
      </div>
    </div>
  )
}

// ──────────────────────────────────────────
// AccordionGroup — espacement + « Tout développer / Tout replier »

interface AccordionGroupProps {
  spacing?: 'sm' | 'md' | 'lg' | 'none'
  /** Affiche les boutons d'expansion globale. Par défaut dès 4 sections. */
  showExpandAll?: boolean
  children: ReactNode
  className?: string
}

export function AccordionGroup({
  spacing = 'md',
  showExpandAll,
  children,
  className = '',
}: AccordionGroupProps) {
  const [control, setControl] = useState<GroupControl>({ signal: 0, open: true })
  const itemCount = Children.toArray(children).filter(isValidElement).length
  const controls = showExpandAll ?? itemCount > 3

  const spacingClass =
    spacing === 'none' ? '' :
    spacing === 'sm' ? 'space-y-2' :
    spacing === 'lg' ? 'space-y-4' :
    'space-y-3'

  const setAll = (open: boolean) =>
    setControl((prev) => ({ signal: prev.signal + 1, open }))

  return (
    <AccordionGroupContext.Provider value={control}>
      <div className={cn(spacingClass, className)}>
        {controls && (
          <div className="flex items-center justify-end gap-1">
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setAll(true)}>
              Tout développer
            </button>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setAll(false)}>
              Tout replier
            </button>
          </div>
        )}
        {children}
      </div>
    </AccordionGroupContext.Provider>
  )
}

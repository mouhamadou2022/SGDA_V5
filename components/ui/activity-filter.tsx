'use client'

// components/ui/activity-filter.tsx
// Filtre de visibilité partagé (Actifs / En retard / Terminés / Tous) pour les
// modules Planning, Surveillance et Écarts & PAC. Contrôle segmenté accessible :
// aria-pressed, compteurs visibles, focus clavier, cibles confortables.

import React from 'react'
import { AlertTriangle, CheckCircle2, List, PlayCircle } from 'lucide-react'

export type ActiviteVisibilite = 'actifs' | 'retards' | 'termines' | 'tous'

export interface ActiviteOption {
  id: ActiviteVisibilite
  label: string
  count: number
  icon?: React.ElementType
}

const ICONES: Record<ActiviteVisibilite, React.ElementType> = {
  actifs: PlayCircle,
  retards: AlertTriangle,
  termines: CheckCircle2,
  tous: List,
}

export function ActivityFilter({
  value,
  onChange,
  options,
  ariaLabel = 'Filtrer par visibilité',
}: {
  value: ActiviteVisibilite
  onChange: (value: ActiviteVisibilite) => void
  options: ActiviteOption[]
  ariaLabel?: string
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1"
    >
      {options.map(option => {
        const Icone = option.icon || ICONES[option.id]
        const actif = value === option.id
        const ton = option.id === 'retards' && option.count > 0
          ? 'text-danger'
          : option.id === 'termines' && option.count > 0
            ? 'text-success'
            : 'text-foreground/70'
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={actif}
            onClick={() => onChange(option.id)}
            className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${
              actif
                ? 'bg-brand text-brand-foreground shadow-sm'
                : 'bg-transparent text-foreground hover:bg-muted/50'
            }`}
          >
            <Icone className={`h-3.5 w-3.5 shrink-0 ${actif ? 'text-brand-foreground' : ton}`} aria-hidden="true" />
            <span>{option.label}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                actif
                  ? 'bg-white/20 text-brand-foreground'
                  : option.id === 'retards' && option.count > 0
                    ? 'bg-danger/10 text-danger'
                    : 'bg-muted text-foreground/70'
              }`}
              aria-label={`${option.count} élément(s)`}
            >
              {option.count}
            </span>
          </button>
        )
      })}
    </div>
  )
}

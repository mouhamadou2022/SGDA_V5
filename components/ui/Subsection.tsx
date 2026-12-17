// components/ui/Subsection.tsx
'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface SubsectionProps {
  title: ReactNode
  subtitle?: ReactNode
  badges?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * Sous-groupe de contenu toujours visible (ex. aérodrome dans une année).
 * Remplace les sous-accordéons imbriqués : un seul niveau de divulgation par écran.
 */
export function Subsection({
  title,
  subtitle,
  badges,
  icon,
  actions,
  children,
  className = '',
}: SubsectionProps) {
  return (
    <section className={cn('border-l-2 border-l-brand/40 pl-3', className)}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        {icon}
        <h4 className="text-[13px] font-semibold text-foreground">{title}</h4>
        {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
        {badges}
        {actions && <div className="ml-auto flex items-center gap-1">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

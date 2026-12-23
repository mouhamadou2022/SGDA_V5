// components/layout/NotificationCenter.tsx
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, CheckCheck, ExternalLink, Info, CheckCircle2, AlertTriangle, AlertCircle } from 'lucide-react'
import { useAppStore, type Notification } from '@/lib/store'
import { Badge } from '@/components/ui/badge'

const TYPE_STYLES: Record<Notification['type'], string> = {
  info: 'border-l-4 border-l-brand bg-brand/5',
  success: 'border-l-4 border-l-success bg-success/5',
  warning: 'border-l-4 border-l-warning bg-warning/5',
  danger: 'border-l-4 border-l-danger bg-danger/5',
}

const TYPE_ICONS: Record<Notification['type'], React.ReactNode> = {
  info: <Info className="h-4 w-4 text-brand" />,
  success: <CheckCircle2 className="h-4 w-4 text-success" />,
  warning: <AlertTriangle className="h-4 w-4 text-warning" />,
  danger: <AlertCircle className="h-4 w-4 text-danger" />,
}

const CANAL_LABELS: Record<Notification['canal'], string> = {
  in_app: 'In-app',
  email: 'Email',
  sms: 'SMS',
  email_sms: 'Email + SMS',
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'à l\'instant'
  if (mins < 60) return `Il y a ${mins} min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `Il y a ${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `Il y a ${days}j`
  return new Date(dateStr).toLocaleDateString('fr-FR')
}

export function NotificationCenter() {
  const [open, setOpen] = useState(false)
  const [filtre, setFiltre] = useState<'toutes' | 'non_lues'>('toutes')
  const ref = useRef<HTMLDivElement>(null)
  const user = useAppStore(s => s.user)
  const notifications = useAppStore(s => s.notifications)
  const markAsRead = useAppStore(s => s.markAsRead)
  const markAllAsRead = useAppStore(s => s.markAllAsRead)
  const accuserReceptionNotification = useAppStore(s => s.accuserReceptionNotification)
  const setActiveModule = useAppStore(s => s.setActiveModule)

  // Ne jamais afficher dans la cloche les notifications destinées à un autre
  // utilisateur (ex. relance admin → inspecteur) ni les lignes d'un ancien compte.
  const mesNotifications = useMemo(
    () => (notifications || []).filter((n) => !user || !n.user_id || n.user_id === user.id),
    [notifications, user],
  )
  const nonLues = mesNotifications.filter(n => !n.read_at).length
  const affichees = filtre === 'non_lues' ? mesNotifications.filter(n => !n.read_at) : mesNotifications

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (!open) return
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [open])

  const handleNotifClick = (n: Notification) => {
    if (!n.read_at) markAsRead(n.id)
    const moduleCible = n.data && typeof n.data === 'object'
      ? (n.data as { module?: unknown }).module
      : undefined
    if (typeof moduleCible === 'string' && moduleCible) {
      setActiveModule(moduleCible)
      setOpen(false)
      return
    }
    if (n.link) {
      window.open(n.link, '_blank')
      setOpen(false)
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="action-button relative"
        onClick={() => setOpen(!open)}
        aria-label={nonLues > 0 ? `Notifications (${nonLues} non lue${nonLues > 1 ? 's' : ''})` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Bell className="h-4 w-4" />
        {nonLues > 0 && (
          <Badge
            variant="danger"
            className="badge danger pulse absolute -top-1 -right-1 h-4 min-w-[1rem] px-1 text-[11px] flex items-center justify-center"
          >
            {nonLues > 9 ? '9+' : nonLues}
          </Badge>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Centre de notifications"
          className="absolute top-full right-0 mt-2 w-80 sm:w-96 bg-card border border-border rounded-xl shadow-2xl z-50 overflow-hidden animate-scale origin-top-right"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <h3 className="text-sm font-semibold text-brand">
              Notifications {nonLues > 0 && <span className="text-muted-foreground font-normal">({nonLues} non lue{nonLues > 1 ? 's' : ''})</span>}
            </h3>
            {nonLues > 0 && (
              <button
                type="button"
                className="text-xs text-brand hover:text-brand-hover flex items-center gap-1 transition-colors"
                onClick={() => { markAllAsRead(); setOpen(false) }}
              >
                <CheckCheck className="w-3 h-3" />
                Tout marquer lu
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 px-3 py-2 border-b border-border bg-muted/20" role="group" aria-label="Filtrer les notifications">
            <button
              type="button"
              aria-pressed={filtre === 'toutes'}
              onClick={() => setFiltre('toutes')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${filtre === 'toutes' ? 'bg-brand text-brand-foreground' : 'text-foreground/70 hover:bg-muted/50'}`}
            >
              Toutes ({mesNotifications.length})
            </button>
            <button
              type="button"
              aria-pressed={filtre === 'non_lues'}
              onClick={() => setFiltre('non_lues')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${filtre === 'non_lues' ? 'bg-brand text-brand-foreground' : 'text-foreground/70 hover:bg-muted/50'}`}
            >
              Non lues ({nonLues})
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto">
            {affichees.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground text-sm">
                {filtre === 'non_lues' ? 'Aucune notification non lue' : 'Aucune notification'}
              </div>
            ) : (
              affichees.slice(0, 50).map((n) => (
                <div
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${n.title || 'Notification'}${n.read_at ? '' : ' (non lue)'}`}
                  className={`w-full text-left px-4 py-3 text-sm transition-colors hover:bg-brand/5 border-b border-border/50 last:border-b-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset ${n.read_at ? 'opacity-70' : ''} ${TYPE_STYLES[n.type]}`}
                  onClick={() => handleNotifClick(n)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleNotifClick(n)
                    }
                  }}
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0">{TYPE_ICONS[n.type]}</span>
                    <div className="flex-1 min-w-0">
                      {n.title && <p className="font-medium text-foreground truncate">{n.title}</p>}
                      <p className="text-muted-foreground text-xs line-clamp-2">{n.message}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-[11px] text-muted-foreground">{timeAgo(n.sent_at)}</span>
                        {n.canal !== 'in_app' && (
                          <span className="text-[10px] font-medium uppercase tracking-wide text-foreground/55">
                            {CANAL_LABELS[n.canal]}
                          </span>
                        )}
                        {n.link && <ExternalLink className="w-2.5 h-2.5 text-brand" />}
                        {n.exige_accuse && !n.accuse_reception && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); accuserReceptionNotification(n.id); }}
                            className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-warning text-warning-foreground hover:opacity-90"
                            title="Confirmer la prise en compte (vaut accusé de réception)"
                          >
                            Pris en compte
                          </button>
                        )}
                        {n.exige_accuse && n.accuse_reception && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-success/15 text-success">
                            Accusé le {new Date(n.accuse_reception.le).toLocaleDateString('fr-FR')}
                          </span>
                        )}
                      </div>
                    </div>
                    {!n.read_at && <span className="w-2 h-2 rounded-full bg-brand shrink-0 mt-1.5" />}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

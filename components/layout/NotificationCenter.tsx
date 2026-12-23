// components/layout/NotificationCenter.tsx
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, CheckCheck, ExternalLink, Info, CheckCircle2, AlertTriangle, AlertCircle, Search, X, Trash2 } from 'lucide-react'
import { useAppStore, type Notification } from '@/lib/store'
import { Badge } from '@/components/ui/badge'
import { libelleModule } from '@/lib/moduleCatalog'
import { confirmDialog } from '@/lib/confirmDialog'
import {
  compterNonLuesParNiveau,
  filtrerNotifications,
  grouperNotifications,
  moduleDeNotification,
  trierGroupesNotifications,
  type FiltreNiveauNotification,
  type GroupeNotification,
} from '@/lib/notificationsInbox'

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

const FILTRES_NIVEAU: { id: FiltreNiveauNotification; label: string }[] = [
  { id: 'tous', label: 'Tous niveaux' },
  { id: 'danger', label: 'Critiques' },
  { id: 'warning', label: 'Importantes' },
  { id: 'info', label: 'Informations' },
  { id: 'success', label: 'Succès' },
]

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
  const [visibilite, setVisibilite] = useState<'toutes' | 'non_lues'>('toutes')
  const [niveau, setNiveau] = useState<FiltreNiveauNotification>('tous')
  const [moduleFiltre, setModuleFiltre] = useState('tous')
  const [recherche, setRecherche] = useState('')
  const [limite, setLimite] = useState(50)
  const ref = useRef<HTMLDivElement>(null)

  const user = useAppStore(s => s.user)
  const notifications = useAppStore(s => s.notifications)
  const markAsRead = useAppStore(s => s.markAsRead)
  const markAsUnread = useAppStore(s => s.markAsUnread)
  const markAllAsRead = useAppStore(s => s.markAllAsRead)
  const deleteNotifications = useAppStore(s => s.deleteNotifications)
  const accuserReceptionNotification = useAppStore(s => s.accuserReceptionNotification)
  const setActiveModule = useAppStore(s => s.setActiveModule)

  // Ne jamais afficher dans la cloche les notifications destinées à un autre
  // utilisateur (ex. relance admin → inspecteur) ni les lignes d'un ancien compte.
  const mesNotifications = useMemo(
    () => (notifications || []).filter((n) => !user || !n.user_id || n.user_id === user.id),
    [notifications, user],
  )
  const nonLuesInfos = useMemo(() => compterNonLuesParNiveau(mesNotifications), [mesNotifications])
  const nonLues = nonLuesInfos.total
  // Notifications lues supprimables (on conserve les alertes R4 non acquittées).
  const notificationsLues = useMemo(
    () => mesNotifications.filter((n) => !!n.read_at && !(n.exige_accuse && !n.accuse_reception)),
    [mesNotifications],
  )

  const modulesDisponibles = useMemo(() => {
    const ids = new Set<string>()
    for (const n of mesNotifications) {
      const m = moduleDeNotification(n)
      if (m) ids.add(m)
    }
    return [...ids]
      .map((id) => ({ id, label: libelleModule(id) || id }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  }, [mesNotifications])

  const groupes = useMemo(() => {
    const filtrees = filtrerNotifications(mesNotifications, {
      recherche,
      visibilite,
      niveau,
      module: moduleFiltre,
    })
    return trierGroupesNotifications(grouperNotifications(filtrees))
  }, [mesNotifications, recherche, visibilite, niveau, moduleFiltre])

  const affiches = groupes.slice(0, limite)

  useEffect(() => {
    setLimite(50)
  }, [recherche, visibilite, niveau, moduleFiltre])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const handleOpen = () => setOpen(true)
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('sgda:open-notifications', handleOpen)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('sgda:open-notifications', handleOpen)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [open])

  const handleNotifClick = (g: GroupeNotification) => {
    // Un clic sur un groupe acquitte toutes ses occurrences non lues.
    for (const id of g.ids) {
      const notif = mesNotifications.find((n) => n.id === id)
      if (notif && !notif.read_at) markAsRead(id)
    }
    const n = g.derniere
    const moduleCible = moduleDeNotification(n)
    if (moduleCible) {
      setActiveModule(moduleCible)
      setOpen(false)
      return
    }
    if (n.link) {
      window.open(n.link, '_blank')
      setOpen(false)
    }
  }

  const handleMarquerNonLu = (e: React.MouseEvent, g: GroupeNotification) => {
    e.stopPropagation()
    markAsUnread(g.derniere.id)
  }

  const handleSupprimerGroupe = async (e: React.MouseEvent, g: GroupeNotification) => {
    e.stopPropagation()
    if (g.derniere.type === 'danger' && g.nonLues > 0) {
      const ok = await confirmDialog({
        title: 'Supprimer une alerte critique',
        message: `Cette notification critique non lue${g.occurrences > 1 ? ` (${g.occurrences} occurrences)` : ''} sera définitivement supprimée.`,
        confirmLabel: 'Supprimer',
        variant: 'danger',
      })
      if (!ok) return
    }
    deleteNotifications(g.ids)
  }

  const handleSupprimerLues = async () => {
    if (notificationsLues.length === 0) return
    const ok = await confirmDialog({
      title: 'Supprimer les notifications lues',
      message: `${notificationsLues.length} notification(s) lue(s) seront définitivement supprimées. Les alertes critiques non acquittées sont conservées.`,
      confirmLabel: 'Supprimer',
      variant: 'warning',
    })
    if (!ok) return
    deleteNotifications(notificationsLues.map((n) => n.id))
  }

  const reinitialiserFiltres = () => {
    setRecherche('')
    setVisibilite('toutes')
    setNiveau('tous')
    setModuleFiltre('tous')
  }

  const filtresActifs = Boolean(recherche.trim()) || visibilite !== 'toutes' || niveau !== 'tous' || moduleFiltre !== 'tous'
  const badgeTone = nonLuesInfos.danger > 0 ? 'danger pulse' : nonLuesInfos.warning > 0 ? 'warning' : 'primary'

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="action-button relative"
        onClick={() => setOpen(!open)}
        aria-label={
          nonLues > 0
            ? `Notifications : ${nonLues} non lue${nonLues > 1 ? 's' : ''}, dont ${nonLuesInfos.danger} critique${nonLuesInfos.danger > 1 ? 's' : ''} et ${nonLuesInfos.warning} importante${nonLuesInfos.warning > 1 ? 's' : ''}`
            : 'Notifications'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Bell className="h-4 w-4" />
        {nonLues > 0 && (
          <Badge
            variant={nonLuesInfos.danger > 0 ? 'danger' : nonLuesInfos.warning > 0 ? 'warning' : 'primary'}
            className={`badge ${badgeTone} absolute -top-1 -right-1 h-4 min-w-[1rem] px-1 text-[11px] flex items-center justify-center`}
          >
            {nonLues > 9 ? '9+' : nonLues}
          </Badge>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Centre de notifications"
          className="absolute top-full right-0 mt-2 w-80 sm:w-[26rem] bg-card border border-border rounded-xl shadow-2xl z-50 overflow-hidden animate-scale origin-top-right"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <h3 className="text-sm font-semibold text-brand">
              Notifications {nonLues > 0 && <span className="text-muted-foreground font-normal">({nonLues} non lue{nonLues > 1 ? 's' : ''})</span>}
            </h3>
            <div className="flex items-center gap-2.5">
              {notificationsLues.length > 0 && (
                <button
                  type="button"
                  className="text-xs text-foreground/70 hover:text-danger flex items-center gap-1 transition-colors"
                  onClick={() => { void handleSupprimerLues(); }}
                  title="Supprimer les notifications lues"
                  aria-label={`Supprimer les ${notificationsLues.length} notifications lues`}
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  Lues
                </button>
              )}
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
          </div>

          {nonLues > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-border bg-muted/20 text-[11px]">
              {nonLuesInfos.danger > 0 && (
                <span className="font-semibold text-danger">{nonLuesInfos.danger} critique{nonLuesInfos.danger > 1 ? 's' : ''}</span>
              )}
              {nonLuesInfos.warning > 0 && (
                <span className="font-semibold text-warning">{nonLuesInfos.warning} importante{nonLuesInfos.warning > 1 ? 's' : ''}</span>
              )}
              {(nonLuesInfos.info > 0 || nonLuesInfos.success > 0) && (
                <span className="text-muted-foreground">{nonLuesInfos.info + nonLuesInfos.success} autre{nonLuesInfos.info + nonLuesInfos.success > 1 ? 's' : ''}</span>
              )}
            </div>
          )}

          <div className="space-y-2 px-3 py-2 border-b border-border">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                aria-label="Rechercher dans les notifications"
                placeholder="Rechercher (titre, message…)"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                className="w-full h-8 pl-8 pr-2 rounded-lg border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Filtrer par importance"
                value={niveau}
                onChange={(e) => setNiveau(e.target.value as FiltreNiveauNotification)}
                className="h-8 rounded-lg border border-border bg-background text-xs text-foreground px-2 focus:outline-none focus:ring-2 focus:ring-brand"
              >
                {FILTRES_NIVEAU.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
              <select
                aria-label="Filtrer par module"
                value={moduleFiltre}
                onChange={(e) => setModuleFiltre(e.target.value)}
                className="h-8 rounded-lg border border-border bg-background text-xs text-foreground px-2 focus:outline-none focus:ring-2 focus:ring-brand"
              >
                <option value="tous">Tous les modules</option>
                {modulesDisponibles.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Filtrer les notifications">
              <button
                type="button"
                aria-pressed={visibilite === 'toutes'}
                onClick={() => setVisibilite('toutes')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${visibilite === 'toutes' ? 'bg-brand text-brand-foreground' : 'text-foreground/70 hover:bg-muted/50'}`}
              >
                Toutes ({mesNotifications.length})
              </button>
              <button
                type="button"
                aria-pressed={visibilite === 'non_lues'}
                onClick={() => setVisibilite('non_lues')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${visibilite === 'non_lues' ? 'bg-brand text-brand-foreground' : 'text-foreground/70 hover:bg-muted/50'}`}
              >
                Non lues ({nonLues})
              </button>
              {filtresActifs && (
                <button
                  type="button"
                  onClick={reinitialiserFiltres}
                  className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-foreground/70 hover:bg-muted/50"
                  aria-label="Réinitialiser les filtres de notifications"
                >
                  <X className="w-3 h-3" aria-hidden="true" /> Réinitialiser
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {affiches.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground text-sm">
                {filtresActifs ? 'Aucune notification pour ces filtres' : 'Aucune notification'}
              </div>
            ) : (
              affiches.map((g) => {
                const n = g.derniere
                const nonLue = g.nonLues > 0
                return (
                  <div
                    key={g.cle}
                    role="button"
                    tabIndex={0}
                    aria-label={`${n.title || 'Notification'}${nonLue ? ' (non lue)' : ''}${g.occurrences > 1 ? ` — ${g.occurrences} occurrences regroupées` : ''}`}
                    className={`w-full text-left px-4 py-3 text-sm transition-colors hover:bg-brand/5 border-b border-border/50 last:border-b-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset ${nonLue ? '' : 'opacity-70'} ${TYPE_STYLES[n.type]}`}
                    onClick={() => handleNotifClick(g)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleNotifClick(g)
                      }
                    }}
                  >
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 shrink-0">{TYPE_ICONS[n.type]}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-2">
                          {n.title && <p className="font-medium text-foreground truncate flex-1">{n.title}</p>}
                          {g.occurrences > 1 && (
                            <span
                              className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold text-foreground/70"
                              title={`${g.occurrences} notifications identiques regroupées`}
                            >
                              ×{g.occurrences}
                            </span>
                          )}
                        </div>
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
                          {!nonLue && (
                            <button
                              type="button"
                              onClick={(e) => handleMarquerNonLu(e, g)}
                              className="text-[11px] font-medium text-brand hover:underline"
                              title="Marquer comme non lue"
                            >
                              Marquer non lue
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => { void handleSupprimerGroupe(e, g); }}
                            className="inline-flex items-center justify-center rounded p-0.5 text-foreground/50 hover:text-danger hover:bg-danger/10 transition-colors"
                            title="Supprimer"
                            aria-label={`Supprimer ${g.occurrences > 1 ? `les ${g.occurrences} notifications identiques` : 'la notification'}`}
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {nonLue && <span className="w-2 h-2 rounded-full bg-brand shrink-0 mt-1.5" aria-hidden="true" />}
                    </div>
                  </div>
                )
              })
            )}
            {groupes.length > affiches.length && (
              <div className="p-2 border-t border-border/50">
                <button
                  type="button"
                  onClick={() => setLimite((l) => l + 50)}
                  className="w-full rounded-lg px-3 py-2 text-xs font-medium text-brand hover:bg-brand/10 transition-colors"
                >
                  Afficher plus ({groupes.length - affiches.length} restantes)
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// components/modules/profil-risque/ActionsTab.tsx
// Plan d'action inspecteur : checklist generee par IA (Groq) à partir des donnees brutes du profil
// Aucune regle hardcodee — chaque action est analysee et formulee par le LLM
// Thompson Sampling conserve (unique à cet onglet)

'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  authFetch } from '@/lib/api/authFetch'
import { useState,
  useEffect,
  useMemo,
  useCallback } from 'react'
import { ProfilRisque } from '@/lib/store'
import { useAppStore } from '@/lib/store'
import { Card } from '@/components/ui/card'
import type { ActionConcrete } from '@/lib/risque/recommendations'
import {
  CheckCircle2,
  RefreshCw,
  Download,
  Clock,
  Target,
  ListChecks,
  Circle,
  CheckCircle,
  BarChart3,
  AlertCircle,
} from 'lucide-react'
import { FeedbackSection } from './FeedbackSection'
import { CalibrationPanel } from './CalibrationPanel'
import { CollapseSection } from './CollapseSection'
import { useActionsIAStore } from '@/lib/state/actionsIAStore'

interface ActionsTabProps {
  profil: ProfilRisque
  aerodromeId: string
  aerodromeCode?: string
  userRole: string
  onRecalculate: () => void
}

type ActionStatus = 'a_faire' | 'en_cours' | 'traite' | 'verifie'
type FilterMode = 'all' | 'a_faire' | 'en_cours' | 'traite' | 'verifie'

const STATUT_LABEL: Record<ActionStatus, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  traite: 'Traité',
  verifie: 'Vérifié',
}

const PRIORITE_CONFIG: Record<string, {
  label: string
  badge: string
  levelColor: 'danger' | 'warning' | 'teal' | 'neutral'
  dot: string
}> = {
  immediate: { label: 'Immédiat', badge: 'badge danger', levelColor: 'danger', dot: 'bg-danger' },
  haute: { label: 'Haute', badge: 'badge warning', levelColor: 'warning', dot: 'bg-warning' },
  moyenne: { label: 'Moyenne', badge: 'badge teal', levelColor: 'teal', dot: 'bg-brand' },
  basse: { label: 'Basse', badge: 'badge neutral', levelColor: 'neutral', dot: 'bg-foreground/40' },
}

function nextStatus(s: ActionStatus): ActionStatus {
  const cycle: ActionStatus[] = ['a_faire', 'en_cours', 'traite', 'verifie']
  return cycle[(cycle.indexOf(s) + 1) % cycle.length]
}

export function ActionsTab({
  profil,
  aerodromeId,
  aerodromeCode,
  userRole,
  onRecalculate,
}: ActionsTabProps) {
  const [loading, setLoading] = useState(false)
  const [calibrationOpen, setCalibrationOpen] = useState(false)
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const statutSgsAerodrome = useAppStore(s => s.aerodromes).find(a => a.id === aerodromeId)?.statut_sgs

  const [actions, setActions] = useState<ActionConcrete[]>([])
  const [iaLoading, setIaLoading] = useState(true)
  const [iaError, setIaError] = useState(false)
  const tsMetrics = profil.ts_metrics
  const setActionsPartagees = useActionsIAStore((s) => s.setActions)

  // Statuts conservés localement par aérodrome et par version de profil :
  // un rechargement ou un changement d'onglet ne fait plus perdre l'avancement.
  const statusStorageKey = `sgda_risk_action_status_${aerodromeId}_${profil.computed_at ?? 'current'}`
  const [statusMap, setStatusMap] = useState<Record<number, ActionStatus>>(() => {
    if (typeof window === 'undefined') return {}
    try {
      const raw = window.localStorage.getItem(statusStorageKey)
      return raw ? JSON.parse(raw) as Record<number, ActionStatus> : {}
    } catch {
      return {}
    }
  })

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(statusStorageKey)
      setStatusMap(raw ? JSON.parse(raw) as Record<number, ActionStatus> : {})
    } catch {
      setStatusMap({})
    }
  }, [statusStorageKey])

  const fetchActions = useCallback(async () => {
    setIaLoading(true)
    setIaError(false)
    try {
      const res = await authFetch('/api/ai/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profil, statut_sgs: statutSgsAerodrome }),
      })
      const data = await res.json()
      if (data.actions && Array.isArray(data.actions)) {
        setActions(data.actions)
        setActionsPartagees(aerodromeId, data.actions)
      } else {
        setIaError(true)
      }
    } catch {
      setIaError(true)
    } finally {
      setIaLoading(false)
    }
  }, [profil, aerodromeId, setActionsPartagees])

  useEffect(() => { fetchActions() }, [fetchActions])

  const actionStatus = (i: number): ActionStatus => statusMap[i] || 'a_faire'

  const toggleStatus = (i: number) => {
    setStatusMap(prev => {
      const next = { ...prev, [i]: nextStatus(prev[i] || 'a_faire') }
      try { window.localStorage.setItem(statusStorageKey, JSON.stringify(next)) } catch { /* stockage indisponible */ }
      return next
    })
  }

  const visible = useMemo(() => {
    if (filterMode === 'all') return actions
    return actions.filter((_, i) => actionStatus(i) === filterMode)
  }, [actions, filterMode, statusMap])

  const counts = useMemo(() => {
    const c = { total: actions.length, a_faire: 0, en_cours: 0, traite: 0, verifie: 0 }
    actions.forEach((_, i) => { c[actionStatus(i)]++ })
    return c
  }, [actions, statusMap])

  const pctComplete = actions.length > 0
    ? Math.round(((counts.traite + counts.verifie) / counts.total) * 100)
    : 0

  const handleRecalculate = async () => {
    setLoading(true)
    try {
      onRecalculate()
    } finally {
      setTimeout(() => setLoading(false), 800)
    }
  }

  const codeExport = aerodromeCode || profil.aerodrome_id

  const handleExportReport = () => {
    const lines: string[] = []
    lines.push(`RAPPORT PLAN D'ACTION — SGDA V5`)
    lines.push(`Aérodrome: ${codeExport}`)
    lines.push(`Date: ${profil.computed_at ? new Date(profil.computed_at).toLocaleDateString('fr-FR') : 'N/A'}`)
    lines.push(`Score: ${profil.score_global}/100 — ${profil.niveau || ''}`)
    lines.push(``)
    actions.forEach((a, i) => {
      const s = actionStatus(i)
      lines.push(`[${STATUT_LABEL[s].toUpperCase()}] ${a.titre}`)
      lines.push(`  → ${a.constat}`)
      lines.push(`  → ${a.verification}`)
      lines.push(`  Échéance: ${a.echeance} | Impact: ${a.impactAttendu}`)
      lines.push(``)
    })
    if (tsMetrics) lines.push(`Action Thompson Sampling: ${tsMetrics.recommendedAction} (${tsMetrics.bestProbability}%)`)
    lines.push(``)
    lines.push(`--- Généré par SGDA V5 ---`)
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `SGDA_PlanAction_${codeExport}_${new Date().toISOString().split('T')[0]}.txt`
    a.click(); URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-8 animate-fade-up" data-module="actions-tab">

      {/* Plan d'action — checklist inspecteur */}
      <Card
        title="Plan d'action"
        subtitle={iaLoading ? 'Génération AERORISQ en cours...' : undefined}
        icon={iaLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ListChecks className="w-4 h-4" />}
        variant="level"
        levelColor={
          iaError ? 'none' :
          iaLoading ? 'none' :
          actions.some((_, i) => actionStatus(i) === 'a_faire' && actions[i].priorite === 'immediate')
            ? 'danger'
            : actions.some((_, i) => actionStatus(i) === 'a_faire')
            ? 'warning'
            : 'primary'
        }
      >
        {iaLoading ? (
          <div className="flex flex-col items-center gap-4 py-8" role="status" aria-live="polite">
            <div className="w-10 h-10 rounded-full border-2 border-brand border-t-transparent animate-spin" aria-hidden="true" />
            <p className="text-sm text-foreground">Analyse des données profil en cours par AERORISQ...</p>
            <p className="text-xs text-foreground">Génération des actions de vérification personnalisées</p>
          </div>
        ) : iaError ? (
          <div className="flex flex-col items-center gap-4 py-8" role="status" aria-live="polite">
            <AlertCircle className="w-10 h-10 text-warning" aria-hidden="true" />
            <p className="text-sm text-foreground">Service AERORISQ momentanément indisponible</p>
            <p className="text-xs text-foreground text-center max-w-md">Les actions de vérification n&apos;ont pas pu être générées automatiquement. Réessayez dans quelques instants ou contactez l&apos;administrateur si le problème persiste.</p>
            <button type="button" onClick={fetchActions} className="btn btn-sm btn-primary gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Réessayer
            </button>
          </div>
        ) : actions.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-4" role="status">
            <CheckCircle2 className="w-10 h-10 text-success" aria-hidden="true" />
            <p className="text-sm text-foreground">Aucune action requise — AERORISQ n&apos;a identifié aucun signal nécessitant une vérification.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4">
              <BarChart3 className="w-4 h-4 text-foreground" aria-hidden="true" />
              <div
                className="progress flex-1 h-2"
                role="progressbar"
                aria-label="Progression du plan d'action"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pctComplete}
              >
                <div className="progress-bar" style={{ width: `${pctComplete}%` }} />
              </div>
              <span className="text-xs text-foreground font-mono">{counts.traite + counts.verifie}/{counts.total} ({pctComplete}%)</span>
            </div>
            <div className="flex items-center gap-1.5 mb-4 flex-wrap">
              {(['all', 'a_faire', 'en_cours', 'traite', 'verifie'] as const).map(f => {
                const label = f === 'all' ? 'Tous' : STATUT_LABEL[f]
                const c = f === 'all' ? counts.total : counts[f]
                return (
                  <button key={f} type="button" aria-pressed={filterMode === f} onClick={() => setFilterMode(f)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      filterMode === f
                        ? 'bg-brand-soft text-brand'
                        : 'text-foreground hover:bg-muted/20'
                    }`}>
                    {label} {c > 0 && <span className="font-mono ml-0.5">({c})</span>}
                  </button>
                )
              })}
            </div>
            <div className="space-y-3">
              {visible.map((a, i) => {
                const s = actionStatus(i)
                const cfg = PRIORITE_CONFIG[a.priorite] || PRIORITE_CONFIG.moyenne
                const estTermine = s === 'traite' || s === 'verifie'
                return (
                  <div key={`${a.titre}-${i}`}
                    className={`rounded-xl border transition-all ${
                      estTermine ? 'border-success/30 bg-success-soft/10' : cfg.levelColor === 'danger' ? 'border-danger/20 bg-danger-soft/5' : 'border-border bg-background/30'
                    }`}
                  >
                    <div className="p-4">
                      <div className="flex items-start gap-3">
                        <button type="button" onClick={() => toggleStatus(i)}
                          className="mt-0.5 shrink-0 focus:outline-none"
                          aria-label={`Marquer comme ${STATUT_LABEL[nextStatus(s)]}`}
                          title={`Marquer comme ${STATUT_LABEL[nextStatus(s)]}`}
                        >
                          {s === 'a_faire' && <Circle className="w-5 h-5 text-foreground/40 hover:text-brand transition-colors" />}
                          {s === 'en_cours' && <div className="w-5 h-5 rounded-full border-2 border-warning flex items-center justify-center"><div className="w-2.5 h-2.5 rounded-full bg-warning" /></div>}
                          {s === 'traite' && <CheckCircle className="w-5 h-5 text-success" />}
                          {s === 'verifie' && <CheckCircle2 className="w-5 h-5 text-brand" />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-sm font-semibold ${estTermine ? 'text-success line-through decoration-1' : 'text-foreground'}`}>
                              {a.titre}
                            </span>
                            <span className={`badge text-[11px] ${cfg.badge}`}>{cfg.label}</span>
                            <span
                              className={`badge text-[11px] ${s === 'verifie' ? 'success' : s === 'traite' ? 'success' : s === 'en_cours' ? 'warning' : 'neutral'}`}
                              aria-live="polite"
                            >
                              {STATUT_LABEL[s]}
                            </span>
                          </div>
                          <p className="text-xs text-foreground mt-2">
                            <span className="font-medium">Constat : </span>{a.constat}
                          </p>
                          <div className="mt-2 p-3 rounded-lg bg-background/60 border border-border/50">
                            <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                              <Target className="w-3 h-3 text-brand" aria-hidden="true" />
                              Vérification recommandée :
                            </p>
                            <p className="text-xs text-foreground mt-1">{a.verification}</p>
                          </div>
                          <div className="flex items-center gap-4 mt-2 text-xs text-foreground">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              Échéance : <span className="font-semibold">{a.echeance}</span>
                            </span>
                            <span className="flex items-center gap-1 text-success">
                              <CheckCircle2 className="w-3 h-3" />
                              {a.impactAttendu}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </Card>

      {/* Thompson Sampling — replié par défaut pour l'inspecteur (unique à cet onglet) */}
      {tsMetrics && (
        <CollapseSection userRole={userRole} title="AERORISQ — Thompson Sampling (expert)" icon={<AerorisqMark className="w-4 h-4 text-brand" />}>
          <Card variant="role" title="AERORISQ — Thompson Sampling" icon={<AerorisqMark className="w-4 h-4" />}>
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-brand-soft flex items-center justify-center flex-shrink-0">
                <AerorisqMark className="w-6 h-6 text-brand" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="badge primary">AERORISQ — Thompson Sampling</span>
                  <span className="text-xs text-foreground">
                    Confiance: <strong className="text-brand">{tsMetrics.bestProbability}%</strong>
                  </span>
                </div>
                <p className="text-sm font-semibold text-foreground mt-2">
                  Action recommandée : {tsMetrics.recommendedAction}
                </p>
                <p className="text-xs text-foreground mt-1">
                  Sélectionnée par échantillonnage de Thompson, optimisant le compromis exploration/exploitation parmi les actions disponibles.
                </p>
              </div>
            </div>
          </Card>
        </CollapseSection>
      )}

      {/* Barre d'actions */}
      <div className="flex items-center gap-3 flex-wrap pt-2">
        {['inspector', 'inspecteur', 'chef_inspecteur'].includes(userRole) && (
          <FeedbackSection aerodromeId={profil.aerodrome_id} userRole={userRole} predictedScore={profil.score_global} />
        )}
        <button type="button" onClick={handleRecalculate} disabled={loading} className="btn btn-primary gap-2">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {loading ? 'Recalcul en cours...' : 'Recalculer le profil'}
        </button>
        <button type="button" className="btn btn-secondary gap-2" onClick={handleExportReport}>
          <Download className="w-4 h-4" aria-hidden="true" />
          Exporter le plan d&apos;action
        </button>
        {userRole === 'admin' && (
          <button type="button" className="btn btn-outline gap-2" onClick={() => setCalibrationOpen(v => !v)}>
            <AerorisqMark className="w-4 h-4" aria-hidden="true" />
            Calibration des modèles
          </button>
        )}
      </div>

      {calibrationOpen && (
        <CalibrationPanel aerodromeId={profil.aerodrome_id} onClose={() => setCalibrationOpen(false)} />
      )}

    </div>
  )
}

export default ActionsTab

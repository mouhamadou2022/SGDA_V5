// components/cards/RiskCard.tsx — Card profil de risque partagée
// Accepte ProfilRisque du store, utilisable par dashboard et RisqueModule

'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  ProfilRisque } from '@/lib/store'
import { getSgsMaturiteLabel } from '@/lib/utils'
import { classeBadgeRisque,
  mapScoreToRiskLevel } from '@/lib/risque'
import { Card } from '@/components/ui/card'
import { clavierActivation } from '@/lib/a11y'
import { TrendingUp,
  TrendingDown,
  Minus,
  Activity,
  Eye,
} from 'lucide-react'

interface Props {
  profil: ProfilRisque
  aerodromeCode: string
  aerodromeName?: string
  nbEcartsCritiques?: number
  onView?: () => void
  compact?: boolean
  sgsNonApplicable?: boolean
}

export function RiskCard({ profil, aerodromeCode, aerodromeName, nbEcartsCritiques = 0, onView, compact = false, sgsNonApplicable = false }: Props) {
  const score = profil.score_global
  const getScoreClr = (s: number) => s >= 80 ? 'text-success' : s >= 60 ? 'text-moyen' : s >= 30 ? 'text-eleve' : 'text-danger'
  const getNiveauBadge = () => classeBadgeRisque(mapScoreToRiskLevel(score))
  const getBorderClr = () => {
    if (score >= 80) return 'success' as const
    if (score >= 60) return 'moyen' as const
    if (score >= 30) return 'eleve' as const
    return 'danger' as const
  }

  const tendance = profil.tendance || 'stable'
  const TendanceIcon = tendance === 'hausse' ? TrendingUp : tendance === 'baisse' ? TrendingDown : Minus
  const tendanceClr = tendance === 'hausse' ? 'text-success' : tendance === 'baisse' ? 'text-danger' : 'text-foreground'
  const tendanceLabel = tendance === 'hausse' ? 'Amélioration' : tendance === 'baisse' ? 'Dégradation' : 'Stable'
  const cardLabel = `Ouvrir le profil de risque de ${aerodromeCode}${aerodromeName ? ` — ${aerodromeName}` : ''}`
  const interactiveProps = onView
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onKeyDown: clavierActivation,
        'aria-label': cardLabel,
      }
    : {}

  const criteres = [
    { k: 'c1' as const, label: 'SGS', full: 'Maturité SGS', isMaturite: true },
    { k: 'c2' as const, label: 'PAC', full: 'Efficacité PAC' },
    { k: 'c3' as const, label: 'Conform.', full: 'Conformité technique' },
    { k: 'c4' as const, label: 'Charge', full: 'Charge critique' },
    { k: 'c5' as const, label: 'Résil.', full: 'Résilience' },
  ]

  function getMaturiteLevel(score: number): string {
    if (score >= 80) return 'N5 Efficace'
    if (score >= 60) return 'N4 Opérationnel'
    if (score >= 40) return 'N3 Approprié'
    if (score >= 20) return 'N2 Présent'
    return 'N1 Absent'
  }

  if (compact) return (
    <Card variant="level" levelColor={getBorderClr()} interactive size="sm" onClick={onView} {...interactiveProps}>
      <div className="flex items-center justify-between mb-1">
        <span className="code-oaci-badge text-xs">{aerodromeCode}</span>
        <div className="flex items-center gap-1">
          <TendanceIcon className={`w-3 h-3 ${tendanceClr}`} aria-hidden="true" />
          <span className="sr-only">Tendance : {tendanceLabel}.</span>
          <span className={getNiveauBadge()}>{profil.niveau}</span>
        </div>
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-foreground">Score</span>
        <span className={`font-bold ${getScoreClr(score)}`}>{score}/100</span>
      </div>
      {sgsNonApplicable && <span className="badge neutral text-[11px] mt-1">SGS non applicable</span>}
      <div
        className="progress h-1.5 mt-1"
        role="progressbar"
        aria-label={`Score global ${aerodromeCode}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score}
      >
        <div className="progress-bar" style={{ width: `${score}%` }} />
      </div>
    </Card>
  )

  return (
    <Card variant="level" levelColor={getBorderClr()} interactive onClick={onView} {...interactiveProps}
      icon={<Activity className="w-5 h-5 text-brand" aria-hidden="true" />}
      title={aerodromeName ? `${aerodromeCode} — ${aerodromeName}` : aerodromeCode}
      badge={<span className={`badge text-xs ${getNiveauBadge()}`}>{profil.niveau}</span>}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-foreground">Score global</p>
            {sgsNonApplicable && <span className="badge neutral text-[11px] mb-1">SGS non applicable — C1 exclu</span>}
            <span className={`text-2xl font-bold ${getScoreClr(score)}`}>{score}/100</span>
          </div>
          <div className="text-right">
            <p className="text-xs text-foreground">Tendance</p>
            <span className="flex items-center gap-1 text-xs">
              <TendanceIcon className={`w-3.5 h-3.5 ${tendanceClr}`} aria-hidden="true" />
              <span className={tendanceClr}>{tendanceLabel}</span>
            </span>
          </div>
        </div>

        {/* C1-C5 mini radar */}
        <div>
          <p className="text-xs text-foreground mb-1.5">Critères C1-C5</p>
          <div className="grid grid-cols-5 gap-1">
            {criteres.map(({ k, label, isMaturite }) => {
              const v = (profil as any)[k] as number
              const cls = v < 40 ? 'bg-danger' : v < 60 ? 'bg-warning' : 'bg-success'
              const clrTxt = v < 40 ? 'text-danger' : v < 60 ? 'text-warning' : 'text-success'
              return (
                <div key={k} className="text-center" title={criteres.find(c => c.k === k)?.full}>
                  <span className="text-[11px] text-foreground block mb-0.5">{label}</span>
                  {sgsNonApplicable && isMaturite ? (
                    <>
                      <div className="w-full bg-muted/30 rounded-full h-1.5 mb-0.5" />
                      <span className="text-[11px] font-bold text-muted-foreground">—</span>
                    </>
                  ) : (
                    <>
                      <div
                        className="w-full bg-muted/30 rounded-full h-1.5 mb-0.5"
                        role="progressbar"
                        aria-label={`${criteres.find(c => c.k === k)?.full || label} : ${v} sur 100`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={v}
                      >
                        <div className={`h-1.5 rounded-full ${cls}`} style={{ width: `${v}%` }} />
                      </div>
                      <span className={`text-[11px] font-bold ${clrTxt}`}>
                        {isMaturite ? getSgsMaturiteLabel(v) : v}
                      </span>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Prédictions */}
        <div className="grid grid-cols-2 gap-2 text-xs bg-brand-soft/20 rounded-md p-3">
          <div><p className="text-foreground">Prédiction 3 mois</p><p className={`font-semibold ${getScoreClr(profil.prediction_3m)}`}>{profil.prediction_3m}/100</p></div>
          <div><p className="text-foreground">Prédiction 6 mois</p><p className={`font-semibold ${getScoreClr(profil.prediction_6m)}`}>{profil.prediction_6m}/100</p></div>
        </div>

        {/* Indicateurs */}
        <div className="flex items-center gap-2 flex-wrap text-xs">
          {profil.hmm_state?.isTransitioning && <span className="badge danger animate-pulse">Transition HMM</span>}
          {profil.bayesian_black_swan && <span className="badge danger">Black Swan</span>}
          {profil.survival_metrics && profil.survival_metrics.hazard90d > 0.5 && <span className="badge warning">Risque 90j {Math.round(profil.survival_metrics.hazard90d * 100)}%</span>}
          {nbEcartsCritiques > 0 && <span className="badge danger">{nbEcartsCritiques} écarts critiques</span>}
        </div>
      </div>

      <div className="flex items-center justify-between pt-4 mt-1 border-t border-border">
        <span className="text-xs text-foreground">MAJ: {profil.computed_at ? new Date(profil.computed_at).toLocaleDateString('fr-FR') : 'N/A'}</span>
        <div className="flex gap-1">
          {profil.hmm_state && (
            <span className={`text-xs flex items-center gap-1 ${profil.hmm_state.currentStateName === 'critique' ? 'text-danger' : profil.hmm_state.currentStateName === 'dégradation' ? 'text-warning' : 'text-success'}`}>
              <AerorisqMark className="w-3 h-3" />{profil.hmm_state.currentStateName}
            </span>
          )}
          {onView && (
            <span className="action-button hover:text-brand pointer-events-none" aria-hidden="true">
              <Eye className="w-4 h-4" />
            </span>
          )}
        </div>
      </div>
    </Card>
  )
}

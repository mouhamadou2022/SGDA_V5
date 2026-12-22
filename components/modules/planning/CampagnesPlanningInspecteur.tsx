'use client'

// components/modules/planning/CampagnesPlanningInspecteur.tsx
// Suivi, côté inspecteur/admin, de la campagne d'auto-évaluation liée à un
// planning : statut, date confirmée, résultats transmis, et traitement des
// demandes de report de l'exploitant (accepter / refuser).

import { useCallback, useEffect, useState } from 'react'
import { CalendarCheck2, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react'
import { useAppStore } from '@/lib/store'
import { formatDateCourte } from '@/lib/utils'
import {
  badgeCampagne,
  dateEffectiveCampagne,
  LIBELLES_TYPE_CAMPAGNE,
  type CampagneAutoEvaluation,
} from '@/lib/exploitant/campagnesAutoEvaluation'
import {
  listerCampagnesAutoEvaluation,
  mettreAJourCampagneAutoEvaluation,
} from '@/lib/datastore/campagnesAutoEvaluation'

interface Props {
  planningId: string
  aerodromeId: string
}

export default function CampagnesPlanningInspecteur({ planningId, aerodromeId }: Props) {
  const user = useAppStore(s => s.user)
  const utilisateurs = useAppStore(s => s.utilisateurs || [])
  const addNotification = useAppStore(s => s.addNotification)
  const [campagnes, setCampagnes] = useState<CampagneAutoEvaluation[]>([])
  const [chargement, setChargement] = useState(false)
  const [actionId, setActionId] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  const charger = useCallback(async () => {
    if (!planningId) return
    setChargement(true)
    try {
      const res = await listerCampagnesAutoEvaluation({ planningId })
      if (res.error) {
        setErreur(res.error === 'TABLE_ABSENTE' ? 'Migration SQL 24 requise pour les campagnes d’auto-évaluation.' : res.error)
        setCampagnes([])
      } else {
        setErreur(null)
        setCampagnes(res.data || [])
      }
    } finally {
      setChargement(false)
    }
  }, [planningId])

  useEffect(() => { void charger() }, [charger])

  const notifierExploitants = (campagne: CampagneAutoEvaluation, message: string, type: 'success' | 'warning' = 'success') => {
    const focaux = utilisateurs.filter(u => u.aerodrome_id === aerodromeId && u.role === 'focal_operator')
    focaux.forEach(u => addNotification({
      user_id: u.id,
      type,
      title: `Auto-évaluation — ${campagne.titre}`,
      message,
      canal: 'in_app',
      data: { module: 'operator-planning' },
    }))
  }

  const decider = async (campagne: CampagneAutoEvaluation, accepter: boolean) => {
    if (!campagne || actionId) return
    setActionId(campagne.id)
    setErreur(null)
    try {
      const now = new Date().toISOString()
      const patch = accepter && campagne.report_date_proposee
        ? {
            date_cible: campagne.report_date_proposee,
            date_confirmee: campagne.report_date_proposee,
            statut: 'confirmee' as const,
            report_decision: 'acceptee' as const,
            report_decide_le: now,
            report_decide_par: user?.id || null,
          }
        : {
            statut: (campagne.date_confirmee ? 'confirmee' : 'planifiee') as 'confirmee' | 'planifiee',
            report_decision: 'refusee' as const,
            report_decide_le: now,
            report_decide_par: user?.id || null,
          }
      const res = await mettreAJourCampagneAutoEvaluation(campagne.id, patch)
      if (res.error) throw new Error(res.error === 'TABLE_ABSENTE' ? 'Migration SQL 24 requise.' : res.error)
      if (res.data) setCampagnes(prev => prev.map(c => c.id === res.data!.id ? res.data! : c))
      if (accepter) {
        notifierExploitants(campagne, `Votre demande de report a été acceptée : nouvelle date ${formatDateCourte(campagne.report_date_proposee)}.`)
      } else {
        notifierExploitants(campagne, `Votre demande de report a été refusée : la date du ${formatDateCourte(dateEffectiveCampagne(campagne))} est maintenue.`, 'warning')
      }
    } catch (e) {
      setErreur((e as Error).message || 'Mise à jour impossible')
    } finally {
      setActionId(null)
    }
  }

  if (chargement && campagnes.length === 0) {
    return <p className="text-[11px] text-muted-foreground">Chargement de l’auto-évaluation exploitant…</p>
  }
  if (erreur) {
    return <p className="text-[11px] text-muted-foreground">{erreur}</p>
  }
  if (campagnes.length === 0) {
    return (
      <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
        <CalendarCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
        Aucune campagne d’auto-évaluation pour ce planning. Elle sera créée automatiquement lors de l’envoi de la checklist.
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
        <CalendarCheck2 className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
        Auto-évaluation exploitant
      </p>
      {campagnes.map(c => {
        const badge = badgeCampagne(c.statut)
        const occupe = actionId === c.id
        return (
          <div key={c.id} className="rounded-lg border border-border bg-muted/5 px-3 py-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-medium text-foreground">{c.titre}</span>
                <span className={`badge ${badge.cls} text-[11px]`}>{badge.label}</span>
                <span className="badge outline text-[11px]">{LIBELLES_TYPE_CAMPAGNE[c.type] || c.type}</span>
              </div>
              <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {formatDateCourte(dateEffectiveCampagne(c))}{c.date_confirmee ? ' (confirmée)' : ''}
              </span>
            </div>

            {c.statut === 'transmise' || c.statut === 'cloturee' ? (
              <p className="text-[11px] text-success flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                Transmise le {formatDateCourte(c.transmise_le || c.date_cible)}
                {c.score_standard != null ? ` · Conformité ${c.score_standard}%` : ''}
                {c.score_sgs != null ? ` · SGS ${c.score_sgs}%` : ''}
                {typeof c.progression === 'number' ? ` · Progression ${c.progression}%` : ''}
              </p>
            ) : c.statut === 'report_demandee' ? (
              <div className="rounded-md border border-warning/30 bg-warning/10 p-2 space-y-1.5">
                <p className="text-[11px] text-foreground">
                  <strong>Report demandé</strong> au {formatDateCourte(c.report_date_proposee)}
                  {c.report_motif ? ` — motif : ${c.report_motif}` : ''}
                </p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className="btn btn-sm btn-success gap-1"
                    disabled={occupe}
                    onClick={() => void decider(c, true)}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Accepter
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary gap-1"
                    disabled={occupe}
                    onClick={() => void decider(c, false)}
                  >
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> Refuser
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                {c.report_decision === 'refusee' ? 'Dernière demande de report refusée. ' : ''}
                En attente de la confirmation / auto-évaluation de l’exploitant.
              </p>
            )}

            <button type="button" className="btn btn-ghost btn-sm h-6 px-2 text-[11px] gap-1" onClick={() => void charger()} disabled={chargement}>
              <RefreshCw className={`w-3 h-3 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" /> Actualiser
            </button>
          </div>
        )
      })}
    </div>
  )
}

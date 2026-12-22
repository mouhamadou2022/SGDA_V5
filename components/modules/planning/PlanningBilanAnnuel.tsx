// components/modules/planning/PlanningBilanAnnuel.tsx
// Vue « Archives & bilans » en lecture seule : clôture d'exercice, missions
// exécutées (surveillance clôturée + rapport transmis), missions reportées ou
// annulées, et taux d'exécution par aérodrome.

'use client'

import React, { useMemo } from 'react'
import type { Aerodrome, Planning, Surveillance } from '@/lib/store'
import { getPlanningTypeLabel } from '@/lib/planning'
import { estPlanningCloture, SOURCE_LABELS, PERTINENCE_LABELS } from '@/lib/planning/pertinence'
import { formatDateCourte } from '@/lib/utils'
import { Archive, CheckCircle2, Clock, AlertTriangle, XCircle, MapPin, Eye, CalendarDays } from 'lucide-react'
import { Card } from '@/components/ui/card'

interface Props {
  plannings: Planning[]
  surveillances: Surveillance[]
  aerodromes: Aerodrome[]
  selectedYear: number
  onView: (planning: Planning) => void
}

export default function PlanningBilanAnnuel({ plannings, surveillances, aerodromes, selectedYear, onView }: Props) {
  const missions = useMemo(() => {
    return plannings
      .filter(p => !p.deleted_at && !p.est_proposition)
      .filter(p => !p.type || (p.type !== 'certification' && p.type !== 'homologation'))
      .filter(p => {
        const annee = p.date_debut && !Number.isNaN(new Date(p.date_debut).getTime())
          ? new Date(p.date_debut).getFullYear()
          : p.annee_cible
        return annee === selectedYear
      })
      .sort((a, b) => new Date(a.date_debut || 0).getTime() - new Date(b.date_debut || 0).getTime())
  }, [plannings, selectedYear])

  const stats = useMemo(() => {
    const total = missions.length
    const cloturees = missions.filter(p => estPlanningCloture(p, surveillances)).length
    const annulees = missions.filter(p => p.statut === 'annulee').length
    const ouvertes = missions.filter(p => p.statut !== 'annulee' && !estPlanningCloture(p, surveillances)).length
    const planifiees = missions.filter(p => p.statut === 'planifiee').length
    const enCours = missions.filter(p => p.statut === 'en_cours').length
    const taux = total > 0 ? Math.round((cloturees / total) * 100) : 0
    return { total, cloturees, annulees, ouvertes, planifiees, enCours, taux }
  }, [missions, surveillances])

  const parAerodrome = useMemo(() => {
    const map = new Map<string, { aerodrome?: Aerodrome; missions: Planning[]; cloturees: number }>()
    for (const m of missions) {
      const aero = aerodromes.find(a => a.id === m.aerodrome_id)
      if (!map.has(m.aerodrome_id)) map.set(m.aerodrome_id, { aerodrome: aero, missions: [], cloturees: 0 })
      const g = map.get(m.aerodrome_id)!
      g.missions.push(m)
      if (estPlanningCloture(m, surveillances)) g.cloturees++
    }
    return Array.from(map.values()).sort((a, b) =>
      (a.aerodrome?.code_oaci || '').localeCompare(b.aerodrome?.code_oaci || ''),
    )
  }, [missions, aerodromes, surveillances])

  return (
    <div className="space-y-4" data-module="planning-archives">
      <Card icon={<Archive className="w-4 h-4 text-brand" aria-hidden="true" />} title={`Archives & bilan de l’exercice ${selectedYear}`}>
        <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
          <span className="badge outline">{stats.total} mission(s)</span>
          <span className="badge success">{stats.cloturees} clôturée(s)</span>
          <span className="badge warning">{stats.ouvertes} ouverte(s)</span>
          <span className="badge neutral">{stats.annulees} annulée(s)</span>
          <span className="badge teal">Taux d’exécution : {stats.taux}%</span>
        </div>
        <p className="text-xs text-foreground/70 mt-2">
          Une mission est considérée comme <strong>clôturée (exécutée)</strong> lorsque la surveillance liée est clôturée
          et que son rapport a été transmis à l’exploitant. Les missions non clôturées de l’année N sont reportées
          dans le plan N+1 (ou annulées avec motif).
        </p>
        <div className="progress h-1.5 mt-3" role="progressbar" aria-label="Taux d’exécution de l’exercice" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.taux}>
          <div className="progress-bar" style={{ width: `${stats.taux}%` }} />
        </div>
      </Card>

      {parAerodrome.length === 0 && (
        <Card className="[&>div:last-child]:py-10 [&>div:last-child]:text-center">
          <CalendarDays className="w-10 h-10 mx-auto mb-2 opacity-30" />
          <p className="text-sm text-muted-foreground">Aucune mission archivée pour {selectedYear}.</p>
        </Card>
      )}

      {parAerodrome.map(({ aerodrome, missions: liste, cloturees }) => (
        <div key={aerodrome?.id || liste[0]?.id} className="border border-border rounded-xl overflow-hidden bg-background">
          <div className="bg-brand-soft/30 px-4 py-2 flex items-center gap-2 flex-wrap">
            <MapPin className="w-4 h-4 text-brand" aria-hidden="true" />
            <span className="code-oaci-badge text-sm">{aerodrome?.code_oaci || '—'}</span>
            <span className="font-semibold text-sm text-foreground">{aerodrome?.nom || 'Aérodrome'}</span>
            <span className="text-xs text-muted-foreground ml-auto">{cloturees}/{liste.length} clôturée(s)</span>
          </div>
          <div className="divide-y divide-border">
            {liste.map(p => {
              const cloture = estPlanningCloture(p, surveillances)
              const annulee = p.statut === 'annulee'
              return (
                <div key={p.id} className="p-3 flex items-start gap-3 flex-wrap text-sm">
                  <div className="flex items-center gap-2 min-w-[220px]">
                    {cloture
                      ? <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                      : annulee
                        ? <XCircle className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                        : <Clock className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />}
                    <span className="font-medium text-foreground">{getPlanningTypeLabel(p.type)}</span>
                    <span className="text-xs text-muted-foreground">{p.date_debut ? formatDateCourte(p.date_debut) : '?'} → {p.date_fin ? formatDateCourte(p.date_fin) : '?'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {p.source && <span className="badge outline text-xs">{SOURCE_LABELS[p.source.type] || p.source.type}</span>}
                    {p.pertinence && <span className="badge teal text-xs">{PERTINENCE_LABELS[p.pertinence.niveau]} · {p.pertinence.score}/100</span>}
                    <span className={`badge text-xs ${cloture ? 'success' : annulee ? 'neutral' : p.statut === 'en_retard' ? 'danger' : 'warning'}`}>
                      {cloture
                        ? `Clôturée${p.cloture_le ? ` le ${new Date(p.cloture_le).toLocaleDateString('fr-FR')}` : ''}`
                        : annulee
                          ? 'Annulée'
                          : p.statut === 'en_cours' ? 'En cours' : p.statut === 'en_retard' ? 'En retard' : 'Ouverte'}
                    </span>
                    {p.portee?.length > 0 && <span className="text-xs text-muted-foreground">{p.portee.slice(0, 5).join(', ')}</span>}
                  </div>
                  <button type="button" onClick={() => onView(p)} className="btn btn-sm btn-secondary gap-1 text-xs ml-auto">
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />Voir
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

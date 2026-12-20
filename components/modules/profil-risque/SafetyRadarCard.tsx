// components/modules/profil-risque/SafetyRadarCard.tsx
// Safety Radar AERORISQ (Lot 5) — agrégation des signaux existants en lecture seule.
// Le moteur lib/ia/safetyRadar réutilise synthetiserModeles, complianceEngine,
// computeHealthIndex, oaciGraph/BowTie et les métriques du ProfilRisque.

'use client'

import { useMemo } from 'react'
import { AlertTriangle, CheckCircle2, Radar, ShieldCheck } from 'lucide-react'
import { useAppStore, type Ecart, type EvenementSecurite, type ProfilRisque } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { evaluerRadarSecurite, type NiveauRadar } from '@/lib/ia/safetyRadar'

interface Props {
  profil: ProfilRisque
  ecarts?: Ecart[]
  evenements?: EvenementSecurite[]
  sgsNonApplicable?: boolean
}

const NIVEAU_CLASS: Record<NiveauRadar, { badge: string; border: string; text: string }> = {
  critique: { badge: 'danger', border: 'border-danger/30 bg-danger-soft/30', text: 'text-danger' },
  eleve: { badge: 'warning', border: 'border-warning/30 bg-warning-soft/30', text: 'text-warning' },
  moyen: { badge: 'primary', border: 'border-brand/20 bg-brand-soft/30', text: 'text-brand' },
  faible: { badge: 'success', border: 'border-success/20 bg-success-soft/30', text: 'text-success' },
}

const FAMILLE_LABEL: Record<string, string> = {
  risque: 'Risque',
  conformite: 'Conformité',
  predictif: 'Prédictif',
  modeles: 'Modèles',
  surveillance: 'Surveillance',
  donnees: 'Données',
  barrieres: 'Barrières',
}

export default function SafetyRadarCard({ profil, ecarts = [], evenements = [], sgsNonApplicable }: Props) {
  const aerodrome = useAppStore(s => s.aerodromes.find(a => a.id === profil.aerodrome_id))
  const toutesSurveillances = useAppStore(s => s.surveillances)

  const surveillances = useMemo(
    () => toutesSurveillances.filter(s => s.aerodrome_id === profil.aerodrome_id),
    [toutesSurveillances, profil.aerodrome_id],
  )

  const radar = useMemo(
    () => evaluerRadarSecurite({
      profil,
      ecarts,
      surveillances,
      evenements,
      aerodrome,
      sgsNonApplicable,
    }),
    [profil, ecarts, surveillances, evenements, aerodrome, sgsNonApplicable],
  )

  const niveau = NIVEAU_CLASS[radar.niveauGlobal]
  const actifs = Object.entries(radar.repartition).filter(([, n]) => n > 0)

  return (
    <Card
      icon={<Radar className="w-4 h-4 text-brand" />}
      title="Safety Radar AERORISQ"
      badge={(
        <span className={`badge text-xs ${niveau.badge}`}>
          Vigilance {radar.indiceVigilance}/100 — {radar.niveauGlobal}
        </span>
      )}
    >
      <div className="space-y-4">
        <p className="text-sm text-foreground">{radar.synthese}</p>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="badge neutral">Santé {radar.healthIndex.score}/100</span>
          <span className="badge neutral">Confiance modèles {radar.diagnosticModeles.confianceGlobale}%</span>
          {actifs.map(([famille, n]) => (
            <span key={famille} className="badge primary">
              {FAMILLE_LABEL[famille] ?? famille} : {n}
            </span>
          ))}
        </div>

        {radar.alertes.length === 0 ? (
          <div className="rounded-lg border border-success/30 bg-success-soft/40 p-3 flex items-start gap-2 text-sm text-foreground">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
            Aucun signal prioritaire détecté par le radar. Maintenir la surveillance planifiée.
          </div>
        ) : (
          <div className="space-y-2">
            {radar.alertes.slice(0, 8).map(a => {
              const style = NIVEAU_CLASS[a.niveau]
              return (
                <div key={a.id} className={`rounded-lg border p-3 ${style.border}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${style.text}`} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">{a.titre}</p>
                        <p className="text-xs text-foreground/80 mt-0.5">{a.detail}</p>
                      </div>
                    </div>
                    <span className={`badge text-[10px] shrink-0 ${style.badge}`}>{a.niveau}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                    <span className="badge neutral">{FAMILLE_LABEL[a.famille] ?? a.famille}</span>
                    <span>Source : {a.sourceModele}</span>
                    {a.horizonJours != null && <span>• horizon {a.horizonJours} j</span>}
                  </div>
                  <p className="text-xs text-foreground mt-1.5">
                    <span className="font-medium">Action suggérée :</span> {a.actionRecommandee}
                  </p>
                  {a.preuve.length > 0 && (
                    <p className="text-[11px] text-muted-foreground mt-1 font-mono break-words">
                      {a.preuve.join(' · ')}
                    </p>
                  )}
                </div>
              )
            })}
            {radar.alertes.length > 8 && (
              <p className="text-[11px] text-muted-foreground">
                + {radar.alertes.length - 8} autre(s) signal(aux) — priorité aux {8} premiers.
              </p>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground border-t border-border pt-2">
          <ShieldCheck className="w-3.5 h-3.5 text-brand" />
          Radar d’aide à la décision — aucune action automatique ; validation humaine requise.
        </div>
      </div>
    </Card>
  )
}

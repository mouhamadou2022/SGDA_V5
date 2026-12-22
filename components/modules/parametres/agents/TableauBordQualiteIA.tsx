'use client'

// components/modules/parametres/agents/TableauBordQualiteIA.tsx
// Tableau de bord qualité IA par workflow (admin / gouvernance) :
// volume, taux de succès, latence, part local/cloud, évaluations Skills,
// corrections et votes. Données issues des métadonnées Gateway uniquement.

import { useCallback, useEffect, useState } from 'react'
import { Activity, AlertTriangle, BarChart3, RefreshCw, ShieldCheck } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import type { StatistiquesQualiteIA, StatsWorkflowQualite } from '@/lib/ia/qualite/statistiques'

interface ReponseQualite extends StatistiquesQualiteIA {
  disponible?: boolean
  eval?: { total: number; parSkill: Array<{ skillId: string; nb: number; scoreMoyen: number | null; derniereDate: string | null }> }
  corrections?: { total: number; validees: number; rejetees: number; en_attente: number }
  votes?: { total: number; up: number; down: number }
  error?: string
}

function formatMs(ms: number | null): string {
  if (ms == null) return '—'
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

function LigneWorkflow({ s }: { s: StatsWorkflowQualite }) {
  return (
    <tr className="border-b border-border last:border-0">
      <td className="py-2 pr-3 text-xs font-medium text-foreground">{s.workflow}</td>
      <td className="py-2 pr-3 text-xs text-foreground text-right">{s.total}</td>
      <td className="py-2 pr-3 text-xs text-right">
        <span className={`badge ${s.tauxSucces >= 95 ? 'success' : s.tauxSucces >= 80 ? 'warning' : 'danger'} text-[11px]`}>{s.tauxSucces}%</span>
      </td>
      <td className="py-2 pr-3 text-xs text-foreground text-right">{formatMs(s.dureeMoyenneMs)}</td>
      <td className="py-2 pr-3 text-xs text-foreground text-right">{formatMs(s.dureeP95Ms)}</td>
      <td className="py-2 pr-3 text-xs text-foreground text-right">{s.tokensTotal.toLocaleString('fr-FR')}</td>
      <td className="py-2 pr-3 text-xs text-foreground text-right">{s.partLocale}%</td>
      <td className="py-2 text-[11px] text-muted-foreground">
        {s.principalesErreurs.slice(0, 2).map(e => `${e.code} (${e.nombre})`).join(', ') || '—'}
      </td>
    </tr>
  )
}

export default function TableauBordQualiteIA() {
  const [jours, setJours] = useState(30)
  const [data, setData] = useState<ReponseQualite | null>(null)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)

  const charger = useCallback(async (j: number) => {
    setChargement(true)
    setErreur(null)
    try {
      const res = await authFetch(`/api/ia/qualite?jours=${j}`)
      const json = await res.json().catch(() => ({})) as ReponseQualite
      if (!res.ok) throw new Error(json.error || `Erreur HTTP ${res.status}`)
      setData(json)
    } catch (e) {
      setErreur((e as Error).message || 'Tableau de bord qualité indisponible.')
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { void charger(jours) }, [charger, jours])

  const global = data?.global
  return (
    <div className="space-y-4" data-module="qualite-ia">
      <Card
        icon={<BarChart3 className="w-4 h-4 text-brand" />}
        title="Tableau de bord qualité IA par workflow"
        badge={!chargement ? <span className="badge outline text-[11px]">{global?.total ?? 0} appel(s)</span> : undefined}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="text-muted-foreground">
            Période
            <select
              aria-label="Période du tableau de bord qualité"
              value={jours}
              onChange={e => setJours(Number(e.target.value))}
              className="ml-2 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
            >
              <option value={7}>7 jours</option>
              <option value={30}>30 jours</option>
              <option value={90}>90 jours</option>
            </select>
          </label>
          <button type="button" className="btn btn-sm btn-secondary gap-1.5" onClick={() => void charger(jours)} disabled={chargement}>
            <RefreshCw className={`w-3.5 h-3.5 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" /> Rafraîchir
          </button>
          {data && data.disponible === false && (
            <span className="text-[11px] text-warning">Journal Gateway indisponible — métriques vides.</span>
          )}
        </div>
        {erreur && <p role="alert" className="mt-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">{erreur}</p>}
      </Card>

      {chargement && !data ? (
        <p className="text-xs text-muted-foreground">Chargement des métriques…</p>
      ) : data && global ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Appels IA</p>
              <p className="text-xl font-bold text-foreground">{global.total}</p>
            </div>
            <div className="rounded-xl border border-success/30 bg-success/5 p-3">
              <p className="text-[11px] text-muted-foreground">Taux de succès</p>
              <p className="text-xl font-bold text-foreground">{global.tauxSucces}%</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Latence moyenne / p95</p>
              <p className="text-lg font-bold text-foreground">{formatMs(global.dureeMoyenneMs)} / {formatMs(global.dureeP95Ms)}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Part locale</p>
              <p className="text-xl font-bold text-foreground">{global.partLocale}%</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Tokens consommés</p>
              <p className="text-xl font-bold text-foreground">{global.tokensTotal.toLocaleString('fr-FR')}</p>
            </div>
          </div>

          <Card icon={<Activity className="w-4 h-4 text-brand" />} title="Qualité par workflow">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="text-[11px] uppercase text-muted-foreground border-b border-border">
                    <th className="text-left py-2 pr-3">Workflow</th>
                    <th className="text-right py-2 pr-3">Appels</th>
                    <th className="text-right py-2 pr-3">Succès</th>
                    <th className="text-right py-2 pr-3">Moy.</th>
                    <th className="text-right py-2 pr-3">p95</th>
                    <th className="text-right py-2 pr-3">Tokens</th>
                    <th className="text-right py-2 pr-3">Local</th>
                    <th className="text-left py-2">Erreurs</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.parWorkflow || []).map(w => <LigneWorkflow key={w.workflow} s={w} />)}
                  {data.parWorkflow.length === 0 && (
                    <tr><td colSpan={8} className="py-4 text-center text-xs text-muted-foreground">Aucun appel IA sur la période.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card icon={<ShieldCheck className="w-4 h-4 text-brand" />} title="Évaluations Skills récentes">
              {data.eval && data.eval.parSkill.length > 0 ? (
                <div className="space-y-1.5">
                  {data.eval.parSkill.slice(0, 8).map(s => (
                    <div key={s.skillId} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-foreground font-medium truncate">{s.skillId}</span>
                      <span className="text-muted-foreground">{s.nb} exécution(s)</span>
                      <span className={`badge ${s.scoreMoyen != null && s.scoreMoyen >= 80 ? 'success' : s.scoreMoyen != null && s.scoreMoyen >= 60 ? 'warning' : 'danger'} text-[11px]`}>
                        {s.scoreMoyen != null ? `${s.scoreMoyen}/100` : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Aucune exécution d’évaluation enregistrée.</p>
              )}
            </Card>

            <Card icon={<AlertTriangle className="w-4 h-4 text-brand" />} title="Corrections & feedback">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-border p-2 text-center">
                  <p className="text-[11px] text-muted-foreground">Corrections validées</p>
                  <p className="font-bold text-foreground">{data.corrections?.validees ?? 0}/{data.corrections?.total ?? 0}</p>
                </div>
                <div className="rounded-lg border border-border p-2 text-center">
                  <p className="text-[11px] text-muted-foreground">Votes utiles</p>
                  <p className="font-bold text-foreground">{data.votes?.up ?? 0}/{data.votes?.total ?? 0}</p>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                Rejetées : {data.corrections?.rejetees ?? 0} · En attente : {data.corrections?.en_attente ?? 0}
              </p>
            </Card>
          </div>

          {(data.parTache || []).length > 0 && (
            <Card icon={<BarChart3 className="w-4 h-4 text-brand" />} title="Top tâches IA">
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {data.parTache.slice(0, 12).map(t => (
                  <span key={t.workflow} className="badge outline">
                    {t.workflow} · {t.total} · {t.tauxSucces}%
                  </span>
                ))}
              </div>
            </Card>
          )}
        </>
      ) : null}
    </div>
  )
}

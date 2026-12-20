// components/modules/profil-risque/JumeauNumeriqueCard.tsx
// Jumeau numérique interactif AERORISQ dans la vue exploitant.
// Miroir du système de risque : l'utilisateur active des actions correctives
// et choisit un horizon, le moteur lib/ia/digitalTwin.ts recalcule le score
// projeté, la maturité SGS, les 4 scénarios what-if et la trajectoire.
// Lecture seule — aucun workflow modifié.

'use client'

import { useMemo, useState } from 'react'
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine, Legend,
} from 'recharts'
import { Boxes, RotateCcw, Zap, Shield, AlertTriangle, TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { useAppStore, type Ecart, type ProfilRisque } from '@/lib/store'
import { Card } from '@/components/ui/card'
import { RISK_LEVELS } from '@/lib/risque'
import {
  leviersParDefaut, simulerJumeauNumerique, construireProjection, construireProjectionPredictive,
  compterEcartsOuverts, type LeviersJumeau,
} from '@/lib/ia/digitalTwin'
import { construireValidationPredictive } from '@/lib/ia/predictiveValidation'

interface Props {
  profil: ProfilRisque
  ecarts: Ecart[]
}

const NIVEAU_COLOR: Record<string, string> = {
  FAIBLE: 'text-success', MOYEN: 'text-brand', ELEVE: 'text-warning', CRITIQUE: 'text-danger',
}

const SCENARIO_META: Record<string, { label: string; badge: string; cls: string }> = {
  optimiste: { label: 'Optimiste', badge: 'success', cls: 'border-success/20 bg-success-soft' },
  realiste: { label: 'Réaliste', badge: 'primary', cls: 'border-brand/20 bg-brand-soft' },
  pessimiste: { label: 'Pessimiste', badge: 'warning', cls: 'border-warning/20 bg-warning-soft' },
  catastrophe: { label: 'Catastrophe', badge: 'danger', cls: 'border-danger/20 bg-danger-soft' },
}

export default function JumeauNumeriqueCard({ profil, ecarts }: Props) {
  const getHistoricalScoresForAerodrome = useAppStore(s => s.getHistoricalScoresForAerodrome)
  const aerodrome = useAppStore(s => s.aerodromes.find(a => a.id === profil.aerodrome_id))
  const sgsNonApplicable = aerodrome?.statut_sgs === 'non_applicable'
  const [leviers, setLeviers] = useState<LeviersJumeau>(() => leviersParDefaut(profil))

  const historique = useMemo(
    () => getHistoricalScoresForAerodrome(profil.aerodrome_id),
    [profil.aerodrome_id, getHistoricalScoresForAerodrome],
  )

  const etat = useMemo(
    () => simulerJumeauNumerique({ profil, ecarts, historique, leviers, statut_sgs: aerodrome?.statut_sgs }),
    [profil, ecarts, historique, leviers, aerodrome?.statut_sgs],
  )

  const projection = useMemo(
    () => construireProjection({ historique, etat, horizon: leviers.horizon }),
    [historique, etat, leviers.horizon],
  )

  const projectionPredictive = useMemo(
    () => construireProjectionPredictive(etat),
    [etat],
  )

  const validation = useMemo(
    () => construireValidationPredictive(historique),
    [historique],
  )

  const { critiques: nbCritiques } = useMemo(() => compterEcartsOuverts(ecarts), [ecarts])

  const setLevier = (patch: Partial<LeviersJumeau>) => setLeviers(l => ({ ...l, ...patch }))
  const reset = () => setLeviers(leviersParDefaut(profil))

  const delta = etat.delta

  return (
    <Card icon={<Boxes className="h-4 w-4 text-brand" />} title="Jumeau numérique AERORISQ — projection what-if" badge={
      <span className={`badge text-xs ${delta > 0 ? 'success' : delta < 0 ? 'danger' : 'neutral'}`}>
        Physique {etat.scorePhysique} → Jumeau {etat.scoreJumeau} ({delta > 0 ? '+' : ''}{delta})
      </span>
    }>
      <p className="text-sm text-muted-foreground mb-4">
        Miroir interactif du système de risque : activez des actions correctives et choisissez un horizon pour projeter le score, la maturité SGS et les 4 scénarios what-if. Lecture seule — aucune donnée modifiée.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* ── LEVIERS ── */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium flex items-center gap-1.5"><Zap className="w-3.5 h-3.5 text-brand" />Leviers & actions</h4>
            <button type="button" onClick={reset} className="btn btn-sm btn-secondary gap-1.5"><RotateCcw className="h-3 w-3" />Réinitialiser</button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-muted-foreground">Horizon</label>
              <select aria-label="Horizon" value={leviers.horizon} onChange={e => setLevier({ horizon: Number(e.target.value) })} className="form-select text-sm w-full mt-1">
                <option value={3}>3 mois</option><option value={6}>6 mois</option><option value={12}>12 mois</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Facteurs aggravants</label>
              <select aria-label="Facteurs aggravants" value={leviers.aggravators} onChange={e => setLevier({ aggravators: Number(e.target.value) })} className="form-select text-sm w-full mt-1">
                <option value={0}>Aucun</option><option value={1}>Normal</option><option value={2}>Élevés</option><option value={3}>Sévères</option>
              </select>
            </div>
          </div>

          <label className="flex items-center justify-between rounded-lg border border-border/60 p-2.5">
            <span className="text-xs text-foreground flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 text-warning" />Cygne noir</span>
            <label className="form-toggle"><input type="checkbox" checked={leviers.blackSwan} onChange={e => setLevier({ blackSwan: e.target.checked })} /><span className="form-toggle-slider" /></label>
          </label>

          <div className="rounded-lg border border-border/60 p-3 space-y-2">
            <p className="text-xs font-medium flex items-center gap-1.5"><Shield className="w-3.5 h-3.5 text-brand" />Actions correctives simulées</p>
            <label className="flex items-center justify-between gap-3">
              <span className="text-xs text-foreground">Traiter les écarts critiques ({nbCritiques})</span>
              <label className="form-toggle"><input type="checkbox" disabled={nbCritiques === 0} checked={leviers.fermerEcartsCritiques} onChange={e => setLevier({ fermerEcartsCritiques: e.target.checked })} /><span className="form-toggle-slider" /></label>
            </label>
            <label className="flex items-center justify-between gap-3">
              <span className="text-xs text-foreground">Renforcer la surveillance</span>
              <label className="form-toggle"><input type="checkbox" checked={leviers.renforcerSurveillance} onChange={e => setLevier({ renforcerSurveillance: e.target.checked })} /><span className="form-toggle-slider" /></label>
            </label>
            {!sgsNonApplicable && (
              <label className="flex items-center justify-between gap-3">
                <span className="text-xs text-foreground">Renforcer la formation (SGS)</span>
                <label className="form-toggle"><input type="checkbox" checked={leviers.renforcerFormation} onChange={e => setLevier({ renforcerFormation: e.target.checked })} /><span className="form-toggle-slider" /></label>
              </label>
            )}
          </div>
        </div>

        {/* ── RÉSULTATS ── */}
        <div className="lg:col-span-3 space-y-4">
          <h4 className="text-sm font-medium flex items-center gap-1.5"><TrendingUp className="w-3.5 h-3.5 text-brand" />État projeté du jumeau</h4>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-brand-soft rounded-lg p-3 text-center">
              <p className="text-xs text-muted-foreground">Score physique</p>
              <p className={`text-xl font-bold ${NIVEAU_COLOR[etat.niveauPhysique]}`}>{etat.scorePhysique}</p>
              <p className="text-[11px] text-muted-foreground">{RISK_LEVELS[etat.niveauPhysique].label}</p>
            </div>
            <div className="bg-brand-soft rounded-lg p-3 text-center">
              <p className="text-xs text-muted-foreground">Score jumeau</p>
              <p className={`text-xl font-bold ${NIVEAU_COLOR[etat.niveauJumeau]}`}>{etat.scoreJumeau}</p>
              <p className="text-[11px] text-muted-foreground">{RISK_LEVELS[etat.niveauJumeau].label}</p>
            </div>
            <div className="bg-brand-soft rounded-lg p-3 text-center">
              <p className="text-xs text-muted-foreground">Écart projeté</p>
              <p className={`text-xl font-bold ${delta > 0 ? 'text-success' : delta < 0 ? 'text-danger' : 'text-foreground'}`}>
                {delta > 0 ? '+' : ''}{delta}
              </p>
              <p className="text-[11px] text-muted-foreground">{delta === 0 ? 'stable' : delta > 0 ? 'amélioration' : 'dégradation'}</p>
            </div>
            <div className="bg-brand-soft rounded-lg p-3 text-center">
              <p className="text-xs text-muted-foreground">Maturité SGS (C1)</p>
              {sgsNonApplicable ? (
                <p className="text-lg font-bold text-foreground">Non applicable</p>
              ) : (
                <>
                  <p className="text-lg font-bold text-brand">{etat.maturiteC1Jumeau}</p>
                  <p className="text-[11px] text-muted-foreground">physique {etat.maturiteC1Physique}</p>
                </>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border p-3">
            <h5 className="text-xs uppercase text-muted-foreground mb-2">Trajectoire — historique & projection {leviers.horizon} mois</h5>
            <ResponsiveContainer width="100%" height={170}>
              <LineChart data={projection} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <ReferenceLine y={etat.scorePhysique} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="historique" name="Historique" stroke="var(--muted-foreground)" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                <Line type="monotone" dataKey="jumeau" name="Jumeau" stroke="var(--s-accent)" strokeWidth={2.5} dot={{ r: 4 }} connectNulls />
                <Line type="monotone" dataKey="optimiste" name="Optimiste" stroke="var(--success)" strokeDasharray="5 3" strokeWidth={1.5} dot={false} connectNulls />
                <Line type="monotone" dataKey="realiste" name="Réaliste" stroke="var(--primary)" strokeDasharray="5 3" strokeWidth={1.5} dot={false} connectNulls />
                <Line type="monotone" dataKey="pessimiste" name="Pessimiste" stroke="var(--warning)" strokeDasharray="5 3" strokeWidth={1.5} dot={false} connectNulls />
                <Line type="monotone" dataKey="catastrophe" name="Catastrophe" stroke="var(--danger)" strokeDasharray="5 3" strokeWidth={1.5} dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="rounded-lg border border-border p-3">
            <h5 className="text-xs uppercase text-muted-foreground mb-2">
              Projection des modèles existants — physique → jumeau
            </h5>
            <div className="grid grid-cols-3 gap-2">
              {projectionPredictive.map(p => (
                <div key={p.horizon} className="rounded-lg bg-muted/20 p-2 text-center">
                  <p className="text-[11px] text-muted-foreground">{p.horizon} mois</p>
                  <p className="text-sm font-bold text-foreground">
                    {p.scorePhysique} <span className="text-muted-foreground font-normal">→</span> {p.scoreJumeau}
                  </p>
                  <p className={`text-[11px] font-semibold ${p.delta > 0 ? 'text-success' : p.delta < 0 ? 'text-danger' : 'text-muted-foreground'}`}>
                    {p.delta > 0 ? '+' : ''}{p.delta} pts
                  </p>
                  {p.intervalleJumeau && (
                    <p className="text-[10px] text-muted-foreground">
                      IC95 [{p.intervalleJumeau[0]}–{p.intervalleJumeau[1]}]
                    </p>
                  )}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">
              Moteur de prédiction existant (régression linéaire + EWMA, `computeProfilPredictions`).
              {etat.selectionModele && (
                <> Modèle recommandé par `modelOrchestrator` : <strong className="text-foreground">{etat.selectionModele.selected}</strong> (confiance {etat.selectionModele.confidence}%).</>
              )}
            </p>
          </div>

          <div className="rounded-lg border border-border p-3">
            <h5 className="text-xs uppercase text-muted-foreground mb-2">
              Fiabilité prédictive — backtest de l’historique
            </h5>
            {validation.horizons['3m'].n === 0 && validation.horizons['6m'].n === 0 ? (
              <p className="text-xs text-muted-foreground">
                {validation.avertissement || 'Historique insuffisant pour évaluer les prédictions.'}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {(['3m', '6m'] as const).map(h => {
                  const m = validation.horizons[h]
                  return (
                    <div key={h} className="rounded-lg bg-muted/20 p-2 text-xs">
                      <p className="font-medium text-foreground">Horizon {h === '3m' ? '3 mois' : '6 mois'}</p>
                      {m.n === 0 ? (
                        <p className="text-muted-foreground mt-1">Pas encore de réalisation exploitable.</p>
                      ) : (
                        <>
                          <p className="text-foreground">MAE : <strong>{m.mae}</strong> pts · biais : <strong>{m.biais > 0 ? '+' : ''}{m.biais}</strong></p>
                          <p className="text-muted-foreground">
                            n = {m.n} · couverture IC95 : {m.couverture != null ? `${m.couverture}%` : '—'}
                          </p>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground mt-2">
              Backtest walk-forward sur {validation.nReleves} relevé(s) — aucune donnée inventée ; source : {validation.source}.
            </p>
          </div>

          <div>
            <h5 className="text-xs uppercase text-muted-foreground mb-2">Scénarios what-if — {etat.scenarios.length} projections</h5>
            <div className="grid grid-cols-2 gap-2">
              {etat.scenarios.map(s => {
                const meta = SCENARIO_META[s.nom] ?? { label: s.nom, badge: 'neutral', cls: 'border-border' }
                return (
                  <div key={s.nom} className={`rounded-lg border p-3 ${meta.cls}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-medium text-foreground">{meta.label}</span>
                      <span className={`badge text-xs ${meta.badge}`}>{s.probabilite}%</span>
                    </div>
                    <p className="text-2xl font-bold text-foreground">{s.scoreProjecte}<span className="text-xs text-muted-foreground font-normal">/100</span></p>
                    <p className="text-[11px] text-muted-foreground">IC [{s.intervalleConfiance[0]} — {s.intervalleConfiance[1]}]</p>
                  </div>
                )
              })}
            </div>
          </div>

          <div className={`rounded-lg p-3 text-sm ${delta > 0 ? 'bg-success-soft' : delta < 0 ? 'bg-danger-soft' : 'bg-muted/20'}`}>
            <div className="flex items-center gap-2 mb-1">
              {delta > 0 ? <TrendingUp className="w-4 h-4 text-success" /> : delta < 0 ? <TrendingDown className="w-4 h-4 text-danger" /> : <Minus className="w-4 h-4 text-foreground" />}
              <p className="font-medium text-foreground">Interprétation du jumeau</p>
            </div>
            <p className="text-foreground">
              {delta === 0
                ? 'Le jumeau reproduit l\'état actuel : aucun écart entre les leviers et la réalité.'
                : delta > 0
                  ? `Le plan de levier simulé améliorerait le profil de ${etat.scorePhysique} à ${etat.scoreJumeau} (+${delta} pts) — niveau « ${RISK_LEVELS[etat.niveauJumeau].label} ».`
                  : `Les leviers choisis dégraderaient le profil de ${etat.scorePhysique} à ${etat.scoreJumeau} (${delta} pts) — niveau « ${RISK_LEVELS[etat.niveauJumeau].label} ».`}{' '}
              Scénario catastrophe à {etat.scenarios[3]?.probabilite ?? 0}% ({etat.scenarios[3]?.scoreProjecte ?? 0}/100) en horizon {leviers.horizon} mois.
            </p>
          </div>
        </div>
      </div>
    </Card>
  )
}

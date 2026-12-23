// components/modules/aerodromes/AdminInspecteurDashboard.tsx
// Vue d'ensemble de la fiche aérodrome — même grammaire visuelle que les
// modales « Voir » des phases de certification : sections Bloc + champs
// étiquetés, sans cartes KPI.
'use client'

import React, { useState, useMemo } from 'react'
import {
  AlertOctagon, AlertTriangle, Brain, Building2, Calendar, CheckCircle2,
  ChevronDown, ChevronRight, Clock, Gauge, History, Mail, MapPin, Phone,
  Ruler, Sparkles, Target, Users,
} from 'lucide-react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import {
  useAppStore, Aerodrome, Certification, Homologation
} from '@/lib/store'
import type { RiskAnalysisResult } from '@/lib/ia/agents/riskAgent'
import { getGraviteRisqueLabel } from '@/lib/evenementUtils'
import { libelleNiveauEcart } from '@/lib/ecarts/niveauEcart'
import { getPlanningTypeLabel } from '@/lib/planning'
import { formatDateCourte } from '@/lib/utils'
// Affichage SGS et tendance unifiés (source unique — voir aerodromeBadges.tsx).
import { SgsMaturiteBadge, TendanceIcon } from './aerodromeBadges'

interface Props {
  aerodrome: Aerodrome
  iaAnalysis: RiskAnalysisResult | null
  isLoadingIA: boolean
}

interface EvenementDashboard {
  id: string
  date: Date
  titre: string
  details: string
  ton: 'brand' | 'danger' | 'warning' | 'success'
  Icone: React.ComponentType<{ className?: string }>
}

const TONS_EVENEMENT: Record<EvenementDashboard['ton'], { box: string }> = {
  brand: { box: 'bg-brand/10 text-brand' },
  danger: { box: 'bg-danger/10 text-danger' },
  warning: { box: 'bg-warning/10 text-warning' },
  success: { box: 'bg-success/10 text-success' },
}

const STATUTS_SURVEILLANCE: Record<string, string> = {
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  checklist_signee: 'Checklist signée',
  ecarts_signes: 'Écarts signés',
  rapport_signe: 'Rapport signé',
  lettre_signee: 'Lettre signée',
  transmise: 'Transmise',
  archivee: 'Archivée',
}

function dateValide(value?: string | null): Date | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

function getCertifStatut(aerodrome: Aerodrome, certifications: Certification[], homologations: Homologation[]): { label: string; color: string; date?: string } {
  if (aerodrome.type === 'international') {
    const certs = certifications.filter(c => c.aerodrome_id === aerodrome.id && c.statut_global !== 'archive')
    const active = certs.find(c => c.statut_global === 'certifie')
    if (active) return { label: 'Certifié', color: 'badge success', date: active.date_expiration }
    const ongoing = certs.find(c => c.statut_global === 'en_cours')
    if (ongoing) return { label: 'Certification en cours', color: 'badge warning' }
    if (aerodrome.statut_certification === 'certifie') return { label: 'Certifié', color: 'badge success' }
    return { label: 'Non certifié', color: 'badge neutral' }
  }
  const homos = homologations.filter(h => h.aerodrome_id === aerodrome.id && h.statut_global !== 'archive')
  const active = homos.find(h => h.statut_global === 'homologue')
  if (active) return { label: 'Homologué', color: 'badge success', date: active.date_expiration }
  const ongoing = homos.find(h => h.statut_global === 'en_cours')
  if (ongoing) return { label: 'Homologation en cours', color: 'badge warning' }
  if (aerodrome.statut_certification === 'homologue') return { label: 'Homologué', color: 'badge success' }
  return { label: 'Non homologué', color: 'badge neutral' }
}

function Bloc({ titre, icone, action, children }: {
  titre: string
  icone?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
          {icone}{titre}
        </h4>
        {action}
      </div>
      {children}
    </section>
  )
}

function Champ({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-foreground/50">{label}</p>
      <div className="text-sm text-foreground break-words mt-0.5">{children}</div>
    </div>
  )
}

function SectionRepliable({ titre, icone, badge, children }: {
  titre: string
  icone?: React.ReactNode
  badge?: React.ReactNode
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border border-border bg-background/60">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-brand-soft/40 transition-colors rounded-xl"
      >
        <span className="flex items-center gap-2 min-w-0 text-sm font-medium text-foreground">
          {icone}
          <span className="min-w-0 break-words">{titre}</span>
          {badge}
        </span>
        {open
          ? <ChevronDown className="h-4 w-4 text-foreground/50 shrink-0" />
          : <ChevronRight className="h-4 w-4 text-foreground/50 shrink-0" />}
      </button>
      {open && <div className="px-3 pb-3 pt-2 border-t border-border/60">{children}</div>}
    </div>
  )
}

export default function AdminInspecteurDashboard({ aerodrome, iaAnalysis, isLoadingIA }: Props) {
  const ecarts = useAppStore(s => s.ecarts)
  const surveillances = useAppStore(s => s.surveillances)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const evenements = useAppStore(s => s.evenements)
  const getProfilRisque = useAppStore(s => s.getProfilRisque)
  const profilRisque = getProfilRisque(aerodrome.id)
  const surveillancesAerodrome = useMemo(
    () => (surveillances || []).filter(s => s.aerodrome_id === aerodrome.id),
    [surveillances, aerodrome.id],
  )
  const ecartsActifs = useMemo(
    () => (ecarts || []).filter(e => e.aerodrome_id === aerodrome.id && e.statut !== 'cloture'),
    [ecarts, aerodrome.id],
  )
  const ecartsRetard = ecartsActifs.filter(e => e.statut === 'en_retard' || (e.delai_pac && new Date(e.delai_pac) < new Date()))

  const personnelAerodrome = useMemo(() =>
    (utilisateurs || []).filter(u => u.aerodrome_id === aerodrome.id && ['dg_operator', 'focal_operator', 'staff_operator'].includes(u.role)),
    [utilisateurs, aerodrome.id]
  )

  const dernieresSurveillances = useMemo(() => surveillancesAerodrome
    .filter(s => ['transmise', 'archivee', 'rapport_signe'].includes(s.statut) && s.date_fin && !Number.isNaN(new Date(s.date_fin).getTime()))
    .sort((a, b) => new Date(b.date_fin).getTime() - new Date(a.date_fin).getTime()), [surveillancesAerodrome])
  const derniereSurveillance = dernieresSurveillances[0] || null
  const prochaineSurveillance = useMemo(() => surveillancesAerodrome
    .filter(s => s.statut === 'planifiee' && s.date_debut && new Date(s.date_debut).getTime() >= Date.now())
    .sort((a, b) => new Date(a.date_debut).getTime() - new Date(b.date_debut).getTime())[0] || null,
    [surveillancesAerodrome])

  const predictions = iaAnalysis?.predictions
  const suggestions = iaAnalysis?.suggestions || []
  const proactiveAlert = iaAnalysis?.proactiveAlert
  const blackSwans = iaAnalysis?.blackSwans || []
  const survival = iaAnalysis?.survival
  const extremeValue = iaAnalysis?.extremeValue
  const hiddenMarkov = iaAnalysis?.hiddenMarkov
  const narrative = iaAnalysis?.aiAnalysis?.narrative
  const keyInsights = iaAnalysis?.aiAnalysis?.keyInsights
  const immediateActions = iaAnalysis?.aiAnalysis?.immediateActions
  const mediumTermActions = iaAnalysis?.aiAnalysis?.mediumTermActions
  const aDesDonneesIA = Boolean(
    narrative || keyInsights?.length || immediateActions?.length || mediumTermActions?.length ||
    predictions || suggestions.length || blackSwans.length || hiddenMarkov || survival || extremeValue
  )

  const activitesRecentes = useMemo<EvenementDashboard[]>(() => {
    const events: EvenementDashboard[] = []

    surveillancesAerodrome.forEach(s => {
      const date = dateValide(s.updated_at || s.created_at || s.date_debut)
      if (!date) return
      const statut = STATUTS_SURVEILLANCE[s.statut] || s.statut
      const terminee = ['transmise', 'archivee', 'rapport_signe'].includes(s.statut)
      events.push({
        id: `surv-${s.id}`,
        date,
        titre: `Surveillance ${getPlanningTypeLabel(s.type)}`,
        details: statut,
        ton: terminee ? 'success' : s.statut === 'en_cours' ? 'brand' : 'warning',
        Icone: terminee ? CheckCircle2 : Calendar,
      })
    })

    ;(evenements || [])
      .filter(e => e.aerodrome_id === aerodrome.id && ['critique', 'eleve', 'moyen'].includes(e.gravite || ''))
      .forEach(e => {
        const date = dateValide(e.created_at || e.date)
        if (!date) return
        const label = getGraviteRisqueLabel(e.gravite)
        events.push({
          id: `evt-${e.id}`,
          date,
          titre: `Événement ${label}${e.reference ? ` — ${e.reference}` : ''}`,
          details: [e.type, e.description].filter(Boolean).join(' — '),
          ton: e.gravite === 'critique' || e.gravite === 'eleve' ? 'danger' : 'warning',
          Icone: AlertTriangle,
        })
      })

    ;(ecarts || [])
      .filter(e => e.aerodrome_id === aerodrome.id && ['critique', 'eleve'].includes(e.niveau_risque))
      .forEach(e => {
        const date = dateValide(e.updated_at || e.created_at)
        if (!date) return
        events.push({
          id: `ecart-${e.id}`,
          date,
          titre: `Écart ${libelleNiveauEcart(e)}${e.reference ? ` — ${e.reference}` : ''}`,
          details: e.libelle || '',
          ton: e.statut === 'cloture' ? 'success' : 'danger',
          Icone: e.statut === 'cloture' ? CheckCircle2 : AlertOctagon,
        })
      })

    return events.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 20)
  }, [aerodrome.id, surveillancesAerodrome, evenements, ecarts])

  const certifStatut = getCertifStatut(aerodrome, certifications || [], homologations || [])
  const piste = aerodrome.piste_principale && aerodrome.piste_principale.longueur > 0 ? aerodrome.piste_principale : null
  const niveauRisque = profilRisque?.niveau
  const nbAlertes = (proactiveAlert && proactiveAlert.niveauUrgence !== 'info' ? 1 : 0) + blackSwans.length + ecartsRetard.length

  return (
    <div className="space-y-4 animate-fade-in">

      {/* ── REPÈRES ── */}
      <Bloc titre="Repères de l'aérodrome" icone={<Gauge className="w-4 h-4 text-brand" />}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Champ label="Score de risque">
            {profilRisque ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className={`risk-badge ${profilRisque.niveau} text-[11px] px-1.5 py-0.5`}>
                  {profilRisque.niveau}
                </span>
                <span className={`font-semibold ${niveauRisque === 'critique' ? 'text-danger' : niveauRisque === 'eleve' ? 'text-warning' : 'text-foreground'}`}>
                  {profilRisque.score_global}%
                </span>
                <TendanceIcon tendance={profilRisque.tendance} />
              </span>
            ) : 'N/A'}
          </Champ>
          <Champ label="Maturité SGS">
            {aerodrome.statut_sgs === 'non_applicable' ? (
              <span className="badge neutral">Non applicable</span>
            ) : (
              <>
                <SgsMaturiteBadge score={aerodrome.maturite_sgs} />
                {aerodrome.statut_sgs === 'simplifie' && <span className="text-xs text-foreground/55 ml-1.5">Simplifié</span>}
              </>
            )}
          </Champ>
          <Champ label="Écarts actifs">
            <span className="font-semibold">{ecartsActifs.length}</span>
            {ecartsRetard.length > 0 && (
              <span className="text-xs text-danger ml-1.5 font-medium">{ecartsRetard.length} en retard</span>
            )}
          </Champ>
          <Champ label="Certification">
            <span className={certifStatut.color}>{certifStatut.label}</span>
            {certifStatut.date && (
              <span className="block text-xs text-foreground/55 mt-0.5">
                Expire le {format(new Date(certifStatut.date), 'dd/MM/yyyy')}
              </span>
            )}
          </Champ>
          <Champ label="Surveillances">{surveillancesAerodrome.length}</Champ>
          <Champ label="Dernière surveillance">
            {derniereSurveillance ? formatDateCourte(derniereSurveillance.date_fin) : '—'}
          </Champ>
          <Champ label="Prochaine surveillance">
            {prochaineSurveillance ? formatDateCourte(prochaineSurveillance.date_debut) : '—'}
          </Champ>
          <Champ label="Statut SGS">
            {aerodrome.statut_sgs === 'non_applicable' ? 'Non applicable' : aerodrome.statut_sgs === 'simplifie' ? 'Simplifié' : 'Complet'}
          </Champ>
        </div>
      </Bloc>

      {/* ── ALERTES ── */}
      {nbAlertes > 0 && (
        <div className="rounded-2xl border border-danger/30 bg-danger/5 p-4 space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <AlertOctagon className="h-4 w-4 text-danger shrink-0" />
            Alertes actives
            <span className="badge danger text-[11px]">{nbAlertes}</span>
          </p>
          {ecartsRetard.length > 0 && (
            <p className="text-xs text-foreground flex items-center gap-1.5">
              <Clock className="h-3 w-3 text-danger shrink-0" />
              {ecartsRetard.length} PAC dépassée(s) — intervention requise
            </p>
          )}
          {proactiveAlert && proactiveAlert.niveauUrgence !== 'info' && (
            <p className="text-xs text-foreground">{proactiveAlert.messageCourt} — {proactiveAlert.actionSuggerer}</p>
          )}
          {blackSwans.slice(0, 2).map((bs, i) => (
            <p key={i} className="text-xs text-foreground">{bs.message}</p>
          ))}
        </div>
      )}

      {/* ── AERORISQ ── */}
      <Bloc
        titre="Analyse AERORISQ"
        icone={<Brain className="w-4 h-4 text-brand" />}
        action={isLoadingIA ? <span className="badge primary animate-pulse">Analyse…</span> : undefined}
      >
        <div className="space-y-3">
          {isLoadingIA && !iaAnalysis ? (
            <div className="flex items-center gap-3 py-2 text-foreground/70">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-brand" />
              <span className="text-sm">Analyse IA de l&apos;aérodrome en cours…</span>
            </div>
          ) : aDesDonneesIA ? (
            <>
              {narrative && (
                <p className="text-sm text-foreground leading-relaxed whitespace-pre-line break-words">{narrative}</p>
              )}
              {!narrative && isLoadingIA && (
                <p className="flex items-center gap-2 text-xs text-foreground/60">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-border border-t-brand" />
                  Rédaction de la synthèse en cours…
                </p>
              )}

              {keyInsights && keyInsights.length > 0 && (
                <SectionRepliable
                  titre="Points clés"
                  icone={<Sparkles className="w-4 h-4 text-brand shrink-0" />}
                  badge={<span className="badge neutral text-[11px]">{keyInsights.length}</span>}
                >
                  <ul className="space-y-1.5">
                    {keyInsights.map((k, i) => (
                      <li key={i} className="text-sm text-foreground flex items-start gap-2">
                        <span className="text-brand mt-0.5">•</span>{k}
                      </li>
                    ))}
                  </ul>
                </SectionRepliable>
              )}

              {immediateActions && immediateActions.length > 0 && (
                <SectionRepliable
                  titre="Actions immédiates"
                  icone={<AlertTriangle className="w-4 h-4 text-danger shrink-0" />}
                  badge={<span className="badge danger text-[11px]">{immediateActions.length}</span>}
                >
                  <ul className="space-y-1.5">
                    {immediateActions.map((a, i) => (
                      <li key={i} className="text-sm text-foreground flex items-start gap-2">
                        <span className="text-danger mt-0.5">⚠</span>{a}
                      </li>
                    ))}
                  </ul>
                </SectionRepliable>
              )}

              {mediumTermActions && mediumTermActions.length > 0 && (
                <SectionRepliable
                  titre="Actions à moyen terme"
                  icone={<Clock className="w-4 h-4 text-warning shrink-0" />}
                  badge={<span className="badge warning text-[11px]">{mediumTermActions.length}</span>}
                >
                  <ul className="space-y-1.5">
                    {mediumTermActions.map((a, i) => (
                      <li key={i} className="text-sm text-foreground flex items-start gap-2">
                        <span className="text-warning mt-0.5">•</span>{a}
                      </li>
                    ))}
                  </ul>
                </SectionRepliable>
              )}

              {predictions && (
                <SectionRepliable titre="Prédictions" icone={<Target className="w-4 h-4 text-brand shrink-0" />}>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: '3 mois', value: predictions.score3m, interval: predictions.intervals?.score3m },
                      { label: '6 mois', value: predictions.score6m, interval: predictions.intervals?.score6m },
                      { label: '12 mois', value: predictions.score12m, interval: predictions.intervals?.score12m },
                    ].map(p => (
                      <div key={p.label} className="text-center p-2.5 rounded-xl border border-border bg-background">
                        <p className="text-[11px] text-foreground/55">Dans {p.label}</p>
                        <p className="text-lg font-bold text-brand">{p.value}%</p>
                        {p.interval && (
                          <p className="text-[10px] text-foreground/50">IC95% : [{p.interval[0]}–{p.interval[1]}]</p>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-center mt-2 text-foreground/55">Confiance : {predictions.confidence}%</p>
                </SectionRepliable>
              )}

              {(hiddenMarkov || survival || extremeValue) && (
                <SectionRepliable titre="Modèles avancés" icone={<Brain className="w-4 h-4 text-brand shrink-0" />}>
                  <div className="space-y-2">
                    {hiddenMarkov && (
                      <div className="flex items-center gap-2 text-sm">
                        <div className={`w-2 h-2 rounded-full ${hiddenMarkov.currentState === 'critical' ? 'bg-danger animate-pulse' : hiddenMarkov.currentState === 'degrading' ? 'bg-warning' : 'bg-success'}`} />
                        <span className="font-medium capitalize text-foreground">{hiddenMarkov.currentState}</span>
                        {hiddenMarkov.isTransitioning && <span className="badge warning text-[11px] animate-pulse">Transition</span>}
                        {hiddenMarkov.daysToCritical < 999 && <span className="text-xs text-foreground/60">~{hiddenMarkov.daysToCritical}j avant critique</span>}
                      </div>
                    )}
                    {survival && (
                      <div className="flex flex-wrap items-center gap-3 text-xs text-foreground/65">
                        <span>Hazard 90j : <strong className="text-danger">{survival.hazard90d}%</strong></span>
                        <span>Hazard 180j : <strong className="text-warning">{survival.hazard180d}%</strong></span>
                        <span>Médiane survie : <strong className="text-foreground">{survival.medianDays}j</strong></span>
                      </div>
                    )}
                    {extremeValue && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/65">
                        <span>Retour 1 an : <strong className="text-foreground">{extremeValue.returnLevel1y}</strong></span>
                        {extremeValue.isHeavyTailed && <span className="badge danger text-[11px]">Queue lourde</span>}
                        <span>Risque extrême : <strong className="text-danger">{extremeValue.tailRisk}%</strong></span>
                      </div>
                    )}
                  </div>
                </SectionRepliable>
              )}

              {suggestions.length > 0 && (
                <SectionRepliable
                  titre={`Recommandations (${suggestions.length})`}
                  icone={<Sparkles className="w-4 h-4 text-brand shrink-0" />}
                >
                  <div className="space-y-2">
                    {suggestions.slice(0, 5).map((s, idx) => (
                      <div key={idx} className={`p-2.5 rounded-xl border bg-background ${
                        s.priorite === 'critique' ? 'border-danger/40' :
                        s.priorite === 'haute' ? 'border-warning/40' : 'border-border'
                      }`}>
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-medium text-sm text-foreground">{s.titre}</p>
                          <span className={`badge text-[11px] shrink-0 ${
                            s.priorite === 'critique' ? 'danger' :
                            s.priorite === 'haute' ? 'warning' : 'primary'
                          }`}>{s.priorite}</span>
                        </div>
                        <p className="text-xs text-foreground/60 mt-1">{s.description}</p>
                      </div>
                    ))}
                  </div>
                </SectionRepliable>
              )}

              {blackSwans.length > 0 && (
                <SectionRepliable
                  titre={`Signaux faibles (${blackSwans.length})`}
                  icone={<AlertOctagon className="w-4 h-4 text-warning shrink-0" />}
                >
                  <div className="space-y-1.5">
                    {blackSwans.map((bs, i) => (
                      <div key={i} className="p-2 bg-warning/10 rounded-lg text-xs text-foreground">{bs.message}</div>
                    ))}
                  </div>
                </SectionRepliable>
              )}
            </>
          ) : (
            <p className="flex items-center gap-2 text-xs text-foreground/60">
              <Brain className="h-4 w-4 text-foreground/40" />
              Analyse narrative AERORISQ non disponible pour cet aérodrome{isLoadingIA ? ' (chargement en cours…)' : ''}.
            </p>
          )}

          {profilRisque && (
            <SectionRepliable titre="Critères C1–C5" icone={<Gauge className="w-4 h-4 text-brand shrink-0" />}>
              <div className="space-y-2">
                {[
                  { key: 'c1', label: 'C1 — Maturité & Culture SGS', value: profilRisque.c1 },
                  { key: 'c2', label: 'C2 — Efficacité & Réactivité', value: profilRisque.c2 },
                  { key: 'c3', label: 'C3 — Conformité Technique', value: profilRisque.c3 },
                  { key: 'c4', label: 'C4 — Charge Critique Non Résolue', value: profilRisque.c4 },
                  { key: 'c5', label: 'C5 — Résilience & Historique Sécurité', value: profilRisque.c5 },
                ].map(c => {
                  const exempt = c.key === 'c1' && aerodrome.statut_sgs === 'non_applicable'
                  return (
                    <div key={c.key}>
                      <div className="flex items-center justify-between text-xs mb-0.5">
                        <span className="text-foreground">{c.label}</span>
                        <span className="font-medium text-foreground">{exempt ? 'Non applicable' : `${c.value || 0}/100`}</span>
                      </div>
                      {!exempt && (
                        <div className="progress h-1.5">
                          <div className="progress-bar" style={{ width: `${c.value || 0}%` }} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </SectionRepliable>
          )}
        </div>
      </Bloc>

      {/* ── INFRASTRUCTURE & ÉQUIPEMENTS ── */}
      <div className="grid gap-4 md:grid-cols-2">
        <Bloc titre="Informations générales" icone={<Building2 className="w-4 h-4 text-brand" />}>
          <div className="grid grid-cols-2 gap-3">
            <Champ label="Type">{aerodrome.type === 'international' ? 'International' : 'National'}</Champ>
            <Champ label="Catégorie SSLIA">{aerodrome.categorie_sslia || '—'}</Champ>
            <Champ label="Région">{aerodrome.region || '—'}</Champ>
            <Champ label="Altitude">{aerodrome.altitude ?? '—'} m</Champ>
            <Champ label="Horaires">
              {aerodrome.horaires === 'h24' ? 'H24' : aerodrome.horaires === 'jour' ? 'Jour uniquement' : '—'}
            </Champ>
            <Champ label="Coordonnées">
              <span className="font-mono text-xs">
                {typeof aerodrome.lat === 'number' && typeof aerodrome.lon === 'number'
                  ? `${aerodrome.lat.toFixed(4)}, ${aerodrome.lon.toFixed(4)}`
                  : '—'}
              </span>
            </Champ>
            {aerodrome.aides_visuelles && aerodrome.aides_visuelles.length > 0 && (
              <div className="col-span-2">
                <Champ label="Aides visuelles">
                  <span className="flex flex-wrap gap-1.5 mt-0.5">
                    {aerodrome.aides_visuelles.map((a, i) => <span key={i} className="badge neutral text-[11px]">{a}</span>)}
                  </span>
                </Champ>
              </div>
            )}
          </div>
        </Bloc>

        <Bloc titre="Piste principale & équipements" icone={<Ruler className="w-4 h-4 text-brand" />}>
          {piste ? (
            <div className="grid grid-cols-2 gap-3">
              <Champ label="Longueur">{piste.longueur} m</Champ>
              <Champ label="Largeur">{piste.largeur} m</Champ>
              <Champ label="Revêtement">{piste.revetement || '—'}</Champ>
              <Champ label="Orientation">{piste.orientation || '—'}</Champ>
              <Champ label="Code référence">
                <span className="badge neutral text-[11px]">{piste.code_reference || '—'}</span>
              </Champ>
              {piste.pcr != null && <Champ label="PCR">{piste.pcr}</Champ>}
            </div>
          ) : (
            <p className="text-sm text-foreground/55">Aucune donnée piste renseignée</p>
          )}
        </Bloc>
      </div>

      {/* ── ACTIVITÉS RÉCENTES ── */}
      <Bloc
        titre="Activités récentes"
        icone={<History className="w-4 h-4 text-brand" />}
        action={<span className="badge neutral text-[11px]">{activitesRecentes.length}</span>}
      >
        {activitesRecentes.length === 0 ? (
          <div className="py-6 text-center text-foreground/55">
            <History className="h-8 w-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Aucune activité enregistrée pour cet aérodrome</p>
          </div>
        ) : (
          <ul className="max-h-[320px] overflow-y-auto space-y-2 pr-1">
            {activitesRecentes.map((event, i) => {
              const ton = TONS_EVENEMENT[event.ton]
              const Icone = event.Icone
              return (
                <li key={event.id} className="flex items-start gap-3 p-2.5 rounded-xl border border-border bg-background/60">
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono text-foreground/45 w-4">{i + 1}.</span>
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${ton.box}`}>
                      <Icone className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-foreground break-words">{event.titre}</p>
                      <span className="shrink-0 whitespace-nowrap text-[11px] text-foreground/50">
                        {format(event.date, 'dd MMM yyyy', { locale: fr })}
                      </span>
                    </div>
                    {event.details && (
                      <p className="mt-0.5 text-xs text-foreground/60 line-clamp-2 break-words">{event.details}</p>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Bloc>

      {/* ── EXPLOITANT & CONTACTS ── */}
      {(aerodrome.exploitant_nom || aerodrome.exploitant_adresse || aerodrome.exploitant_telephone || personnelAerodrome.length > 0 || (aerodrome.contacts && aerodrome.contacts.length > 0)) && (
        <div className="grid gap-4 md:grid-cols-2">
          <Bloc titre="Exploitant" icone={<Building2 className="w-4 h-4 text-brand" />}>
            <div className="space-y-3">
              {aerodrome.exploitant_nom && (
                <Champ label="Nom">{aerodrome.exploitant_nom}</Champ>
              )}
              {aerodrome.exploitant_adresse && (
                <Champ label="Adresse">
                  <span className="inline-flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-brand mt-0.5 shrink-0" />{aerodrome.exploitant_adresse}
                  </span>
                </Champ>
              )}
              {aerodrome.exploitant_telephone && (
                <Champ label="Téléphone">
                  <a href={`tel:${aerodrome.exploitant_telephone}`} className="inline-flex items-center gap-1.5 hover:text-brand">
                    <Phone className="h-3.5 w-3.5 text-brand" />{aerodrome.exploitant_telephone}
                  </a>
                </Champ>
              )}

              {aerodrome.contacts && aerodrome.contacts.length > 0 && (
                <div className="pt-3 border-t border-border/60 space-y-2">
                  <p className="text-[11px] uppercase tracking-wide text-foreground/50">Contacts</p>
                  {aerodrome.contacts.map((c, i) => (
                    <div key={i} className="flex items-start gap-2.5 p-2.5 rounded-xl border border-border bg-background/60">
                      <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[11px] font-bold shrink-0">
                        {c.nom.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground break-words">{c.nom}</p>
                        {c.poste && <p className="text-xs text-foreground/55">{c.poste}</p>}
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground/65">
                          {c.email && (
                            <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-brand">
                              <Mail className="h-3 w-3 shrink-0" /><span className="break-all">{c.email}</span>
                            </a>
                          )}
                          {c.telephone && (
                            <a href={`tel:${c.telephone}`} className="inline-flex items-center gap-1 hover:text-brand">
                              <Phone className="h-3 w-3 shrink-0" />{c.telephone}
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Bloc>

          {personnelAerodrome.length > 0 && (
            <Bloc titre="Personnel exploitant" icone={<Users className="w-4 h-4 text-brand" />}>
              <div className="space-y-2">
                {personnelAerodrome.map(u => {
                  const roleLabel = u.role === 'dg_operator' ? 'DG Exploitant' : u.role === 'focal_operator' ? 'Point Focal' : 'Personnel'
                  return (
                    <div key={u.id} className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-background/60">
                      <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[11px] font-bold shrink-0">
                        {u.prenom?.[0]}{u.nom?.[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate">{u.prenom} {u.nom}</p>
                        <p className="text-xs text-foreground/55">{roleLabel}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Bloc>
          )}
        </div>
      )}

    </div>
  )
}

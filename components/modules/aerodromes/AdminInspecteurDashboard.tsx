// components/modules/aerodromes/AdminInspecteurDashboard.tsx
// Vue d'ensemble de la fiche aérodrome : résumé concis des données clés
// (repères, alertes, lecture AERORISQ). Les données détaillées vivent dans
// l'onglet « Détails complets » — aucune duplication de blocs.
'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useMemo } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  Clock,
  Gauge,
} from 'lucide-react'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import {
  useAppStore, Aerodrome, Certification, Homologation
} from '@/lib/store'
import type { RiskAnalysisResult } from '@/lib/ia/agents/riskAgent'
import { formatDateCourte } from '@/lib/utils'
import { SgsMaturiteBadge, TendanceIcon } from './aerodromeBadges'

interface Props {
  aerodrome: Aerodrome
  iaAnalysis: RiskAnalysisResult | null
  isLoadingIA: boolean
  /** admin / inspector / dg_anacim : accès aux indicateurs internes ANACIM. */
  estInterne?: boolean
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
      <dt className="text-[11px] uppercase tracking-wide text-foreground/50">{label}</dt>
      <dd className="text-sm text-foreground break-words mt-0.5">{children}</dd>
    </div>
  )
}

export default function AdminInspecteurDashboard({ aerodrome, iaAnalysis, isLoadingIA, estInterne = true }: Props) {
  const ecarts = useAppStore(s => s.ecarts)
  const surveillances = useAppStore(s => s.surveillances)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const getProfilRisque = useAppStore(s => s.getProfilRisque)
  const profilRisque = estInterne ? getProfilRisque(aerodrome.id) : null

  const surveillancesAerodrome = useMemo(
    () => (surveillances || []).filter(s => s.aerodrome_id === aerodrome.id),
    [surveillances, aerodrome.id],
  )
  const ecartsActifs = useMemo(
    () => (ecarts || []).filter(e => e.aerodrome_id === aerodrome.id && e.statut !== 'cloture'),
    [ecarts, aerodrome.id],
  )
  const ecartsRetard = ecartsActifs.filter(e => e.statut === 'en_retard' || (e.delai_pac && new Date(e.delai_pac) < new Date()))

  const derniereSurveillance = useMemo(() => surveillancesAerodrome
    .filter(s => ['transmise', 'archivee', 'rapport_signe'].includes(s.statut) && s.date_fin && !Number.isNaN(new Date(s.date_fin).getTime()))
    .sort((a, b) => new Date(b.date_fin).getTime() - new Date(a.date_fin).getTime())[0] || null,
    [surveillancesAerodrome])
  const prochaineSurveillance = useMemo(() => surveillancesAerodrome
    .filter(s => s.statut === 'planifiee' && s.date_debut && new Date(s.date_debut).getTime() >= Date.now())
    .sort((a, b) => new Date(a.date_debut).getTime() - new Date(b.date_debut).getTime())[0] || null,
    [surveillancesAerodrome])

  const certifStatut = getCertifStatut(aerodrome, certifications || [], homologations || [])
  const narrative = iaAnalysis?.aiAnalysis?.narrative
  const proactiveAlert = iaAnalysis?.proactiveAlert
  const blackSwans = iaAnalysis?.blackSwans || []
  const niveauRisque = profilRisque?.niveau
  const nbAlertes = (ecartsRetard.length > 0 ? 1 : 0)
    + (estInterne && proactiveAlert && proactiveAlert.niveauUrgence !== 'info' ? 1 : 0)
    + (estInterne ? blackSwans.length : 0)

  return (
    <div className="space-y-4 animate-fade-in">

      {/* ── REPÈRES CLÉS ── */}
      <Bloc titre="Repères clés" icone={<Gauge className="w-4 h-4 text-brand" />}>
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3">
          {estInterne && (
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
              ) : 'Non calculé'}
            </Champ>
          )}
          {estInterne && (
            <Champ label="Maturité SGS">
              {aerodrome.statut_sgs === 'non_applicable' ? (
                <span className="badge neutral">Non applicable</span>
              ) : (
                <>
                  <SgsMaturiteBadge score={aerodrome.maturite_sgs} />
                  {aerodrome.maturite_sgs_detaille && (
                    <span className="block text-[11px] text-foreground/70 mt-0.5">
                      Lissée {aerodrome.maturite_sgs_detaille.scoreGlobal}%
                      {typeof aerodrome.maturite_sgs_detaille.confiance === 'number'
                        ? ` · confiance ${aerodrome.maturite_sgs_detaille.confiance}%`
                        : ''}
                      {aerodrome.maturite_sgs_detaille.historique?.length
                        ? ` · ${aerodrome.maturite_sgs_detaille.historique.length} éval.`
                        : ''}
                    </span>
                  )}
                  {aerodrome.maturite_sgs_detaille?.declaree && (
                    <span className="block text-[11px] text-warning mt-0.5">
                      Déclarée exploitant : {Math.round(aerodrome.maturite_sgs_detaille.declaree.scoreGlobal)} %
                    </span>
                  )}
                </>
              )}
            </Champ>
          )}
          <Champ label={aerodrome.type === 'international' ? 'Certification' : 'Homologation'}>
            <span className={certifStatut.color}>{certifStatut.label}</span>
            {certifStatut.date && (
              <span className="block text-xs text-foreground/55 mt-0.5">
                Expire le {format(new Date(certifStatut.date), 'dd/MM/yyyy')}
              </span>
            )}
          </Champ>
          <Champ label="Écarts actifs">
            <span className="font-semibold">{ecartsActifs.length}</span>
            {ecartsRetard.length > 0 && (
              <span className="text-xs text-danger ml-1.5 font-medium">{ecartsRetard.length} en retard</span>
            )}
          </Champ>
          <Champ label="Surveillances">{surveillancesAerodrome.length}</Champ>
          <Champ label="Dernière surveillance">
            {derniereSurveillance ? formatDateCourte(derniereSurveillance.date_fin) : '—'}
          </Champ>
          <Champ label="Prochaine surveillance">
            {prochaineSurveillance ? formatDateCourte(prochaineSurveillance.date_debut) : '—'}
          </Champ>
        </dl>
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
              {ecartsRetard.length} écart{ecartsRetard.length > 1 ? 's' : ''} en retard — action requise
            </p>
          )}
          {estInterne && proactiveAlert && proactiveAlert.niveauUrgence !== 'info' && (
            <p className="text-xs text-foreground">{proactiveAlert.messageCourt} — {proactiveAlert.actionSuggerer}</p>
          )}
          {estInterne && blackSwans.slice(0, 2).map((bs, i) => (
            <p key={i} className="text-xs text-foreground flex items-start gap-1.5">
              <AlertTriangle className="h-3 w-3 text-warning mt-0.5 shrink-0" />{bs.message}
            </p>
          ))}
        </div>
      )}

      {/* ── LECTURE AERORISQ (synthèse uniquement — le détail est dans Profil de risque) ── */}
      {estInterne && (
        <Bloc
          titre="Lecture AERORISQ"
          icone={<AerorisqMark className="w-4 h-4 text-brand" />}
          action={isLoadingIA ? <span className="badge primary animate-pulse">Analyse…</span> : undefined}
        >
          {narrative ? (
            <p className="text-sm text-foreground leading-relaxed whitespace-pre-line break-words">{narrative}</p>
          ) : isLoadingIA ? (
            <p className="flex items-center gap-2 text-xs text-foreground/60">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-border border-t-brand" />
              Analyse AERORISQ en cours…
            </p>
          ) : (
            <p className="text-xs text-foreground/60">
              Aucune synthèse AERORISQ disponible pour cet aérodrome.
            </p>
          )}
          <p className="mt-2 text-[11px] text-foreground/45">
            Pour les modèles, critères C1–C5 et recommandations détaillés : ouvrez le module « Profil de risque » ou interrogez l&apos;onglet « Assistant AERORISQ ».
          </p>
        </Bloc>
      )}

    </div>
  )
}

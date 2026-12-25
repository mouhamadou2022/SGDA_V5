// components/modules/profil-risque/RisqueModule.tsx
// Vue grille de cartes d'aérodromes → clic → vue détaillée avec back
// DG : DecisionTab | Inspecteur/Admin : 4 onglets techniques

'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import { useState, useMemo, useCallback, type KeyboardEvent } from 'react'
import { Activity, TrendingUp, Shield, CheckCircle2, BarChart3, BookOpen, MapPin, ArrowLeft, AlertTriangle, Gauge, Info } from 'lucide-react'
import { useAppStore, useHistoricalScores, ProfilRisque } from '@/lib/store'
import { useOptimizedStore } from '@/lib/performance/globalOptimizer'
import { getBadgeClassFromScore } from '@/lib/config'
import { computeAllHealthIndices, getHealthLevel } from '@/lib/ia/healthIndex'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { HelpModal, type HelpSection } from '@/components/ui/HelpModal'
import { Card } from '@/components/ui/card'
import { clavierActivation } from '@/lib/a11y'

import { OngletExplicationCard } from './OngletExplicationCard'
import { BulletinMensuelButton } from './BulletinMensuelButton'
import { BoutonRapportIA } from '@/components/ui/BoutonRapportIA'
import { SyntheseTab } from './SyntheseTab'
import { DiagnosticTab } from './DiagnosticTab'
import AnticipationTab from './AnticipationTab'
import { ActionsTab } from './ActionsTab'
import DecisionTab from './DecisionTab'
import ExploitantRiskView from './ExploitantRiskView'
import { HealthIndexLangageClair } from './HealthIndexLangageClair'
import { RiskCard } from '@/components/cards/RiskCard'
import { ComparativeAnalysis } from './ComparativeAnalysis'
import { GlossaireRisque } from './GlossaireRisque'

interface Props { userRole: string }
type OngletId = 'synthese' | 'diagnostic' | 'anticipation' | 'actions'

const ONGLETS: { id: OngletId; label: string; icon: React.ElementType }[] = [
  { id: 'synthese', label: 'Synthèse', icon: Activity },
  { id: 'diagnostic', label: 'Diagnostic', icon: Shield },
  { id: 'anticipation', label: 'Anticipation', icon: TrendingUp },
  { id: 'actions', label: 'Actions', icon: CheckCircle2 },
]

const HELP_SECTIONS: HelpSection[] = [
  { id: 'overview', title: 'Profil de Risque', icon: Activity, content: 'Vue d\'ensemble des profils de risque par aérodrome. Score global, C1-C5, tendance, prédictions, recommandations.' },
  { id: 'models', title: 'Modèles AERORISQ', icon: AerorisqMark, content: 'HMM, Survival, EVT, Negative Binomial, Copulas, Thompson Sampling — intégrés dans le pipeline de calcul du profil.' },
]

function getScoreColor(score: number): string {
  return getBadgeClassFromScore(score).replace('badge', 'text')
}

export function RisqueModule({ userRole }: Props) {
  const aerodromes = useOptimizedStore(s => s.aerodromes)
  const profilsRisque = useOptimizedStore(s => s.profilsRisque)
  const surveillances = useOptimizedStore(s => s.surveillances)
  const ecarts = useOptimizedStore(s => s.ecarts)
  const evenements = useOptimizedStore(s => s.evenements)
  const user = useOptimizedStore(s => s.user)
  const recalculerProfilRisque = useAppStore(s => s.recalculerProfilRisque)

  const [selectedAerodromeId, setSelectedAerodromeId] = useState<string | null>(null)
  const [activeOnglet, setActiveOnglet] = useState<OngletId>('synthese')
  const [, setRefreshing] = useState(false)
  const [showHelp, setShowHelp] = useState(false)

  const isDecisionMaker = userRole === 'dg_anacim'
  // Rôle et non champ de données : un admin/inspecteur peut avoir un aerodrome_id
  // de rattachement sans être exploitant.
  const isExploitant = ['exploitant', 'dg_operator', 'focal_operator', 'staff_operator'].includes(userRole)
    || (!['admin', 'inspector', 'inspecteur', 'chef_inspecteur', 'inspecteur_principal', 'dg_anacim'].includes(userRole) && !!user?.aerodrome_id)
  const isAdminVue = userRole === 'admin' || userRole === 'inspecteur_principal'
  const isInspecteurVue = ['inspector', 'inspecteur', 'chef_inspecteur'].includes(userRole)
  const roleGuide = isAdminVue
    ? {
        titre: 'Vue administrateur',
        texte: 'Supervisez les modèles, la qualité des données et la calibration. Les analyses expertes sont dépliées par défaut ; le glossaire ci-dessous explique chaque indicateur.',
      }
    : isInspecteurVue
      ? {
          titre: 'Vue inspecteur',
          texte: 'Concentrez-vous sur l’essentiel : score, points de vigilance, recommandation et actions. Les analyses avancées restent disponibles dans « Pour aller plus loin ».',
        }
      : null
  const historiqueScores = useHistoricalScores(selectedAerodromeId || '')

  const aerodromesActifs = useMemo(() => {
    const actifs = aerodromes.filter(a => !a.deleted_at)
    if (user?.aerodrome_id) return actifs.filter(a => a.id === user.aerodrome_id)
    return actifs
  }, [aerodromes, user])

  const aerodromesAvecProfil = useMemo(() =>
    aerodromesActifs.map(a => ({ aerodrome: a, profil: profilsRisque[a.id] ?? null })),
    [aerodromesActifs, profilsRisque]
  )

  const selected = useMemo(() => {
    if (!selectedAerodromeId) return null
    return aerodromesAvecProfil.find(e => e.aerodrome.id === selectedAerodromeId) ?? null
  }, [aerodromesAvecProfil, selectedAerodromeId])

  const profil = selected?.profil ?? null
  const aerodrome = selected?.aerodrome ?? null

  const healthIndices = useMemo(() => {
    const ids = new Set(aerodromesActifs.map(a => a.id))
    const filtered: Record<string, ProfilRisque> = {}
    for (const [id, p] of Object.entries(profilsRisque)) {
      if (ids.has(id) && p) filtered[id] = p
    }
    const entries = Object.values(filtered)
    // L'exploitant voit son propre aérodrome (1 profil suffit) ; inspecteur/admin ≥ 2.
    if (entries.length < (isExploitant ? 1 : 2)) return null
    const statutSgsMap: Record<string, string> = {}
    aerodromesActifs.forEach(a => { if (a.statut_sgs) statutSgsMap[a.id] = a.statut_sgs })
    return computeAllHealthIndices(filtered, statutSgsMap)
  }, [profilsRisque, aerodromesActifs, isExploitant])

  const stats = useMemo(() => {
    const profils = aerodromesActifs.map(a => profilsRisque[a.id]).filter(Boolean) as ProfilRisque[]
    if (!profils.length) return null
    const moyenne = profils.reduce((s, p) => s + p.score_global, 0) / profils.length
    const critiques = profils.filter(p => p.score_global < 30).length
    const excellents = profils.filter(p => p.score_global >= 80).length
    const enDegradation = profils.filter(p => p.tendance === 'baisse').length
    return { moyenne: Math.round(moyenne), critiques, excellents, total: profils.length, enDegradation }
  }, [aerodromesActifs, profilsRisque])

  const nbEcartsCritiques = useMemo(() => {
    if (!aerodrome) return 0
    return ecarts.filter(e => e.aerodrome_id === aerodrome.id && e.niveau_risque === 'critique' && e.statut !== 'cloture').length
  }, [ecarts, aerodrome])

  const evenementsAerodrome = useMemo(() => {
    if (!aerodrome) return []
    return evenements.filter(e => e.aerodrome_id === aerodrome.id)
  }, [evenements, aerodrome])

  const handleRecalculer = useCallback(async () => {
    if (!aerodrome) return
    setRefreshing(true)
    // recalculerProfilRisque enchaîne déjà computeFullRiskProfile (snapshots, alertes, ruptures)
    await recalculerProfilRisque(aerodrome.id)
    setRefreshing(false)
  }, [aerodrome, recalculerProfilRisque])

  const handleSelectAerodrome = (id: string) => {
    setSelectedAerodromeId(id)
    setActiveOnglet('synthese')
  }

  const handleBack = () => {
    setSelectedAerodromeId(null)
  }

  const activateTabAt = (index: number) => {
    const next = ONGLETS[(index + ONGLETS.length) % ONGLETS.length]
    setActiveOnglet(next.id)
    requestAnimationFrame(() => {
      document.getElementById(`risque-tab-${next.id}`)?.focus()
    })
  }

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      activateTabAt(index + 1)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      activateTabAt(index - 1)
    } else if (e.key === 'Home') {
      e.preventDefault()
      activateTabAt(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      activateTabAt(ONGLETS.length - 1)
    }
  }

  return (
    <div className="space-y-8 animate-fade-up" data-role={userRole} data-module="profil-risque">
      <ModuleHeader
        icon={<Activity />}
        title="Profil de Risque"
        description={selectedAerodromeId ? `Détail — ${aerodrome?.nom || ''}` : 'Analyse multicritère — Modèles AERORISQ intégrés'}
        actions={<div className="flex items-center gap-2">
          {selectedAerodromeId && (
            <button onClick={handleBack} className="btn btn-sm btn-secondary gap-1.5"><ArrowLeft className="w-3.5 h-3.5" />Retour</button>
          )}
          <BoutonRapportIA module="profil_risque" aerodromeId={selectedAerodromeId || undefined} />
          <BulletinMensuelButton />
          <button onClick={() => setShowHelp(true)} className="btn btn-sm btn-secondary gap-1.5"><BookOpen className="w-3.5 h-3.5" />Aide</button>
        </div>}
      />

      <HelpModal isOpen={showHelp} onClose={() => setShowHelp(false)} title="Guide — Profil de Risque" subtitle="Analyse multicritère et modèles AERORISQ" sections={HELP_SECTIONS} />

      {roleGuide && (
        <div className="flex items-start gap-3 rounded-xl border border-brand/20 bg-brand-soft/30 px-4 py-3">
          <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-xs text-foreground leading-relaxed">
            <strong className="text-brand">{roleGuide.titre} — </strong>{roleGuide.texte}
          </p>
        </div>
      )}

      {(isAdminVue || isInspecteurVue) && <GlossaireRisque />}

      {/* Vue d'ensemble — KPIs puis Health Index */}
      {stats && !selectedAerodromeId && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div className="kpi-card"><div className="kpi-icon bg-brand-soft"><BarChart3 className="w-5 h-5 text-brand" /></div><div className="kpi-content"><div className="kpi-label text-foreground">Score moyen</div><div className={`kpi-value ${getScoreColor(stats.moyenne)}`}>{stats.moyenne}</div></div></div>
            <div className="kpi-card"><div className="kpi-icon bg-success-soft"><CheckCircle2 className="w-5 h-5 text-success" /></div><div className="kpi-content"><div className="kpi-label text-foreground">Excellents (≥80)</div><div className="kpi-value text-success">{stats.excellents}</div></div></div>
            <div className="kpi-card"><div className="kpi-icon bg-danger-soft"><Activity className="w-5 h-5 text-danger" /></div><div className="kpi-content"><div className="kpi-label text-foreground">Critiques (&lt;30)</div><div className="kpi-value text-danger">{stats.critiques}</div></div></div>
            <div className="kpi-card"><div className="kpi-icon bg-warning-soft"><TrendingUp className="w-5 h-5 text-warning" /></div><div className="kpi-content"><div className="kpi-label text-foreground">En dégradation</div><div className="kpi-value text-warning">{stats.enDegradation}</div></div></div>
            <div className="kpi-card"><div className="kpi-icon bg-info-soft"><Shield className="w-5 h-5 text-info" /></div><div className="kpi-content"><div className="kpi-label text-foreground">Total</div><div className="kpi-value text-foreground">{stats.total}</div></div></div>
          </div>

          {/* Health Index card */}
          {healthIndices && healthIndices.length > 0 && aerodromesAvecProfil.length > 0 && (() => {
            const avg = Math.round(healthIndices.reduce((s, h) => s + h.score, 0) / healthIndices.length)
            const level = getHealthLevel(avg)
            const alerts = healthIndices.filter(h => h.topAlert).length
            const avgConfiance = Math.round(healthIndices.reduce((s, h) => s + h.confiance, 0) / healthIndices.length)
            const avgPredicted = Math.round(healthIndices.reduce((s, h) => s + (h.prediction.score ?? h.score), 0) / healthIndices.length)

            const worst = aerodromesAvecProfil
              .filter(e => e.profil)
              .sort((a, b) => {
                const pa = a.profil!, pb = b.profil!
                if (pa.tendance === 'baisse' && pb.tendance !== 'baisse') return -1
                if (pa.tendance !== 'baisse' && pb.tendance === 'baisse') return 1
                return pa.score_global - pb.score_global
              })[0]
            const p = worst?.profil
            const worstSgsNonApplicable = worst?.aerodrome.statut_sgs === 'non_applicable'
            const DIMS: [keyof ProfilRisque, string][] = (
              worstSgsNonApplicable
                ? [['c2', 'Efficacité PAC'], ['c3', 'Conformité'], ['c4', 'Charge critique'], ['c5', 'Résilience']]
                : [['c1', 'Maturité SGS'], ['c2', 'Efficacité PAC'], ['c3', 'Conformité'], ['c4', 'Charge critique'], ['c5', 'Résilience']]
            ) as [keyof ProfilRisque, string][]
            const dominantDim = p ? [...DIMS].sort((a, b) => (p[a[0]] as number) - (p[b[0]] as number))[0] : null
            const delta = p ? p.prediction_3m - p.score_global : 0
            const joursSous60 = p && p.tendance === 'baisse' && delta < 0
              ? Math.ceil((p.score_global - 60) / Math.abs(delta / 90))
              : null
            const perte2mois = p && delta < 0 ? Math.round(Math.abs(delta) * 60 / 90) : null

            return (
              <Card variant="role" headerGradient icon={<Gauge className="w-5 h-5" />} title="Health Index — Synthèse exécutive">
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                    <span title="Score moyen">Index <strong className={level.color}>{avg}</strong>/100</span>
                    <span title="Niveau" className={level.color}>{level.niveau}</span>
                    <span title="Aérodromes ayant au moins une alerte active" className={alerts > 0 ? 'text-danger' : 'text-success'}>
                      <AlertTriangle className="w-3.5 h-3.5 inline mr-0.5" />{alerts} aérodrome{alerts > 1 ? 's' : ''} en alerte
                    </span>
                    <span title="Confiance moyenne des prévisions produites par les modèles">Confiance prévision <strong>{avgConfiance}%</strong></span>
                    <span title="Prédiction 3 mois" className={avgPredicted < avg ? 'text-warning' : 'text-success'}>
                      Prévision 3m <strong>{avgPredicted}</strong>
                    </span>
                  </div>

                  {p && worst && dominantDim && (
                    <>
                      <div className="border-t border-border pt-4 text-sm text-foreground leading-relaxed">
                        <strong className="text-brand">{worst.aerodrome.nom}</strong> est à <strong>{p.score_global}/100</strong>
                        {p.tendance === 'baisse' && perte2mois !== null
                          ? ` mais perd ${perte2mois} pts sur 2 mois à cause de ${dominantDim[1].toLowerCase()}.`
                          : `. La dimension la plus faible est ${dominantDim[1].toLowerCase()} (${p[dominantDim[0]] as number}/100).`}
                        {joursSous60 !== null && ` Si la tendance continue, le score passera sous 60 dans environ ${joursSous60} jours.`}
                      </div>
                      <div className="border-t border-border pt-4 text-sm text-foreground">
                        <span className="font-medium text-brand">Recommandation :</span>{' '}
                        {dominantDim[0] === 'c1' && 'Réaliser un audit SGS complet pour renforcer la culture sécurité.'}
                        {dominantDim[0] === 'c2' && 'Prioriser la clôture des PAC en retard avant la prochaine échéance.'}
                        {dominantDim[0] === 'c3' && 'Planifier une surveillance ciblée de la conformité réglementaire.'}
                        {dominantDim[0] === 'c4' && 'Réduire la charge critique par une redistribution des surveillances.'}
                        {dominantDim[0] === 'c5' && 'Mettre en place un plan de résilience avec des ressources de renfort.'}
                      </div>
                    </>
                  )}
                  {p && <HealthIndexLangageClair profil={p} sgsNonApplicable={worstSgsNonApplicable} />}
                </div>
              </Card>
            )
          })()}
        </div>
      )}

      {/* Analyse comparative */}
      {!selectedAerodromeId && !isExploitant && aerodromesAvecProfil.filter(e => e.profil).length >= 2 && (
        <ComparativeAnalysis onSelectAerodrome={handleSelectAerodrome} />
      )}

      {/* Vue exploitant : pas de grille, direct sur son aérodrome */}
      {isExploitant && !selectedAerodromeId && aerodromesAvecProfil.length >= 1 && (
        aerodromesAvecProfil[0].profil ? (
          <ExploitantRiskView
            profil={aerodromesAvecProfil[0].profil}
            aerodromeCode={aerodromesAvecProfil[0].aerodrome.code_oaci}
            aerodromeName={aerodromesAvecProfil[0].aerodrome.nom}
            userRole={userRole}
            onRecalculate={handleRecalculer}
            ecartsActifs={ecarts.filter(e => e.aerodrome_id === aerodromesAvecProfil[0].aerodrome.id && e.statut !== 'cloture')}
            evenements={evenementsAerodrome}
          />
        ) : (
          <Card>
            <div className="text-center py-12">
              <Activity className="w-12 h-12 mx-auto mb-3 opacity-20" />
              <p className="text-foreground">Profil de risque non calculé pour votre aérodrome</p>
              <p className="text-xs text-foreground mt-1">Contactez votre inspecteur ANACIM</p>
            </div>
          </Card>
        )
      )}

      {/* Exploitant sans aérodrome */}
      {isExploitant && !selectedAerodromeId && !aerodromesAvecProfil.length && (
        <Card>
          <div className="text-center py-12">
            <MapPin className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p className="text-foreground">Aucun aérodrome lié à votre compte</p>
            <p className="text-xs text-foreground mt-1">Contactez l&apos;administrateur ANACIM</p>
          </div>
        </Card>
      )}
      {/* Grille de cartes d'aérodromes — pas pour les exploitants */}
      {!selectedAerodromeId && !isExploitant && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {aerodromesAvecProfil.length === 0 && (
            <div className="col-span-3 text-center py-12 text-foreground"><MapPin className="w-12 h-12 mx-auto mb-3 opacity-20" /><p>Aucun aérodrome disponible</p></div>
          )}
          {aerodromesAvecProfil.map(({ aerodrome, profil }) => {
            if (!profil) return (
              <Card
                key={aerodrome.id}
                interactive
                role="button"
                tabIndex={0}
                onKeyDown={clavierActivation}
                aria-label={`Ouvrir le profil de risque de ${aerodrome.code_oaci} — ${aerodrome.nom}`}
                onClick={() => handleSelectAerodrome(aerodrome.id)}
              >
                <div className="flex items-center gap-2 mb-2"><span className="code-oaci-badge text-xs">{aerodrome.code_oaci}</span><span className="font-semibold text-sm text-foreground">{aerodrome.nom}</span></div>
                <div className="text-center"><p className="text-sm text-foreground">Profil non calculé</p><p className="text-xs text-foreground mt-1">Cliquez pour lancer le calcul</p></div>
              </Card>
            )
            return (
              <RiskCard
                key={aerodrome.id}
                profil={profil}
                aerodromeCode={aerodrome.code_oaci}
                aerodromeName={aerodrome.nom}
                sgsNonApplicable={aerodrome.statut_sgs === 'non_applicable'}
                nbEcartsCritiques={ecarts.filter(e => e.aerodrome_id === aerodrome.id && e.niveau_risque === 'critique' && e.statut !== 'cloture').length}
                onView={() => handleSelectAerodrome(aerodrome.id)}
              />
            )
          })}
        </div>
      )}

      {/* Vue détaillée — DG ANACIM uniquement (exploitants = ExploitantRiskView) */}
      {selectedAerodromeId && aerodrome && profil && userRole === 'dg_anacim' && (
        <DecisionTab profil={profil} aerodromeCode={aerodrome.code_oaci} aerodromeName={aerodrome.nom} nbEcartsCritiques={nbEcartsCritiques} userRole={userRole} onRecalculate={handleRecalculer} evenements={evenementsAerodrome} ecartsActifs={ecarts.filter(e => e.aerodrome_id === aerodrome.id)} sgsNonApplicable={aerodrome.statut_sgs === 'non_applicable'} />
      )}

      {/* Vue détaillée — Inspecteur/Admin (4 onglets) */}
      {selectedAerodromeId && aerodrome && profil && !isDecisionMaker && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <span className="code-oaci-badge text-base">{aerodrome.code_oaci}</span>
            <span className="font-semibold text-lg text-foreground">{aerodrome.nom}</span>
            <span className={`badge text-xs ${getBadgeClassFromScore(profil.score_global)}`}>
              {profil.niveau} ({profil.score_global}/100)
            </span>
            {aerodrome.statut_sgs === 'non_applicable' && (
              <span className="badge neutral text-[11px]">SGS non applicable — C1 exclu du score</span>
            )}
            {profil.tendance && <span className="text-xs text-foreground">Tendance: {profil.tendance}</span>}
          </div>

          <div className="tabs" role="tablist" aria-label="Sections du profil de risque">
            {ONGLETS.map((o, index) => {
              const selected = activeOnglet === o.id
              return (
                <button
                  key={o.id}
                  type="button"
                  role="tab"
                  id={`risque-tab-${o.id}`}
                  aria-selected={selected}
                  aria-controls={`risque-panel-${o.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveOnglet(o.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`tab ${selected ? 'active' : ''}`}
                >
                  <o.icon className="w-4 h-4 inline mr-2" aria-hidden="true" />{o.label}
                </button>
              )
            })}
          </div>

          <OngletExplicationCard ongletId={activeOnglet} profil={profil} historiqueScores={historiqueScores} />

          <div
            className="tab-content"
            role="tabpanel"
            id={`risque-panel-${activeOnglet}`}
            aria-labelledby={`risque-tab-${activeOnglet}`}
            tabIndex={0}
          >
            {activeOnglet === 'synthese' && (
              <SyntheseTab profil={profil} aerodromeName={aerodrome.nom} aerodromeCode={aerodrome.code_oaci} nbEcartsCritiques={nbEcartsCritiques} userRole={userRole} evenements={evenementsAerodrome} ecarts={ecarts.filter(e => e.aerodrome_id === aerodrome.id)} sgsNonApplicable={aerodrome.statut_sgs === 'non_applicable'} />
            )}
            {activeOnglet === 'diagnostic' && (
              <DiagnosticTab profil={profil} surveillances={surveillances.filter(s => s.aerodrome_id === aerodrome.id)} ecarts={ecarts.filter(e => e.aerodrome_id === aerodrome.id)} evenementsCount={evenementsAerodrome.length} evenements={evenementsAerodrome} userRole={userRole} sgsNonApplicable={aerodrome.statut_sgs === 'non_applicable'} />
            )}
            {activeOnglet === 'anticipation' && (
              <AnticipationTab profil={profil} historicalScores={historiqueScores} evenements={evenementsAerodrome} aerodromeCode={aerodrome.code_oaci} userRole={userRole} />
            )}
            {activeOnglet === 'actions' && (
              <ActionsTab profil={profil} aerodromeId={aerodrome.id} aerodromeCode={aerodrome.code_oaci} userRole={userRole} onRecalculate={handleRecalculer} />
            )}
          </div>
        </>
      )}
    </div>
  )
}

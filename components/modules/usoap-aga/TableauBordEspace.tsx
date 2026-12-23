'use client'

// components/modules/usoap-aga/TableauBordEspace.tsx
// Espace d'accueil du module USOAP AGA : synthèse de l'état réel du cycle,
// centre d'actions cliquable pour l'administrateur (ce qu'il doit faire),
// EI officiel/interne séparés, PAC/déficiences et alertes regroupées.
// Aucune donnée codée en dur : tout provient des API du module.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { appelApi, BlocErreur, Chargement, EspaceUsoapProps, formatDate, formatPeriode, pourcentage, Vide, BadgeOfficiel, BadgeInterne } from './helpers'

interface ActionAdmin {
  cle: string
  label: string
  espace: string
  description: string
}

const ACTIONS_ADMIN: ActionAdmin[] = [
  { cle: 'evaluations_en_attente', label: 'Évaluations à valider', espace: 'evaluations', description: 'Propositions internes en attente de validation.' },
  { cle: 'preuves_a_valider', label: 'Preuves à valider', espace: 'preuves', description: 'Preuves et extraits en attente de contrôle.' },
  { cle: 'resultats_a_valider', label: 'Résultats officiels à valider', espace: 'cycles', description: 'Résultats OACI saisis à confirmer.' },
  { cle: 'etapes_pac_a_controler', label: 'Étapes PAC 4/5/6 à contrôler', espace: 'pac', description: 'Étapes structurantes déclarées.' },
  { cle: 'pacs_a_soumettre', label: 'PAC à soumettre', espace: 'pac', description: 'Plans non encore soumis à l’OACI.' },
  { cle: 'pacs_en_attente_oaci', label: 'PAC en attente OACI', espace: 'pac', description: 'PAC soumis, en attente de réponse OACI.' },
  { cle: 'contributions_ouvertes', label: 'Contributions ouvertes', espace: 'contributions', description: 'Demandes de correction, preuve ou amélioration.' },
  { cle: 'suggestions_a_examiner', label: 'Suggestions AERORISQ', espace: 'gouvernance', description: 'Analyses proposées à décider.' },
  { cle: 'imports_a_valider', label: 'Imports référentiel à valider', espace: 'evolution', description: 'Contrôle qualité du référentiel.' },
  { cle: 'jobs_echec', label: 'Jobs en échec', espace: 'gouvernance', description: 'Traitements automatiques à relancer.' },
  { cle: 'lecons_apprises', label: 'Leçons apprises', espace: 'contributions', description: 'Retour d’expérience validé.' },
]

const LIBELLES_ALERTES: Record<string, string> = {
  pac_retard: 'PAC en retard',
  pac_non_accepte: 'PAC non accepté par l’OACI',
  deficience_persistante: 'Déficiences persistantes',
  ec_difficulte: 'EC sous le seuil',
  ppq_non_satisfaisante: 'PPQ non satisfaisante',
  preuve_efficacite_manquante: 'Preuve d’efficacité manquante',
  evolution_ei_defavorable: 'Évolution défavorable de l’EI',
  couverture_insuffisante: 'Couverture EI insuffisante',
  evaluation_a_revoir: 'Évaluation à réviser',
  preuve_obsolete: 'Preuve obsolète',
  autre: 'Autre alerte',
}

export function TableauBordEspace({ cycleId, cycle, estAdmin, onNaviguer }: EspaceUsoapProps) {
  const [cockpit, setCockpit] = useState<any>(null)
  const [alertes, setAlertes] = useState<any[]>([])
  const [supervision, setSupervision] = useState<any>(null)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const q = cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ''
      const [c, a, s] = await Promise.all([
        appelApi<any>(`cockpit/pac${q}`),
        appelApi<any>(`alertes${q ? `${q}&statut=nouvelle` : '?statut=nouvelle'}`),
        estAdmin
          ? appelApi<any>(`supervision/tableau-bord${q}`).catch(() => null)
          : Promise.resolve(null),
      ])
      setCockpit(c)
      setAlertes(a?.items ?? [])
      setSupervision(s)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, estAdmin])

  useEffect(() => { charger() }, [charger])

  const groupesAlertes = useMemo(() => {
    const map = new Map<string, { type: string; total: number; critique: boolean }>()
    for (const a of alertes) {
      const courant = map.get(a.type_alerte) || { type: a.type_alerte, total: 0, critique: false }
      courant.total += 1
      if (['critique', 'majeure'].includes(a.gravite)) courant.critique = true
      map.set(a.type_alerte, courant)
    }
    return Array.from(map.values()).sort((x, y) => y.total - x.total)
  }, [alertes])

  if (chargement) return <Chargement label="Chargement du tableau de bord USOAP." />
  if (erreur) return <BlocErreur message={erreur} onRetry={charger} />

  const c = cockpit?.compteurs
  const ei = cockpit?.ei
  const cycleInfo = cockpit?.cycle || cycle
  const taux = cockpit?.taux

  if (!cycleId || !cycleInfo) {
    return (
      <Card title="Aucun cycle USOAP actif" variant="role">
        <p className="text-sm text-foreground/70">
          Créez d’abord une édition du référentiel puis un cycle USOAP pour alimenter le tableau de bord.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNaviguer('evolution')}>Importer le référentiel</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('cycles')}>Créer un cycle</button>
        </div>
      </Card>
    )
  }

  const compteursSupervision = supervision?.compteurs || {}
  const actionsActives = ACTIONS_ADMIN.filter(a => Number(compteursSupervision[a.cle] || 0) > 0)

  return (
    <div className="space-y-4">
      <Card
        title={`Cycle ${cycleInfo.code || ''} — ${cycleInfo.libelle || ''}`}
        subtitle={`Édition applicable : ${cycleInfo.code_edition || '-'}${cycleInfo.revision ? ` (${cycleInfo.revision})` : ''} • Ouvert le ${formatDate(cycleInfo.date_ouverture)}`}
        variant="role"
        badge={<Badge variant={cycleInfo.statut === 'en_cours' ? 'success' : 'neutral'}>{cycleInfo.statut === 'en_cours' ? 'En cours' : cycleInfo.statut || '-'}</Badge>}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button type="button" onClick={() => onNaviguer('cycles')} className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40 transition-colors">
            <div className="text-xs text-foreground/60">Dernier Full Scope</div>
            <div className="font-semibold text-foreground">
              {formatPeriode(cycleInfo.date_debut_dernier_full_scope, cycleInfo.date_dernier_full_scope)}
            </div>
            <div className="text-[11px] text-foreground/55">{cycleInfo.reference_dernier_full_scope || '-'}</div>
          </button>
          <button type="button" onClick={() => onNaviguer('cycles')} className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40 transition-colors">
            <div className="text-xs text-foreground/60">ICVM réalisées</div>
            <div className="font-semibold text-foreground">{cycleInfo.nb_icvm_realisees ?? 0}</div>
            <div className="text-[11px] text-foreground/55">
              {cycleInfo.date_derniere_icvm
                ? `Dernière : ${formatPeriode(cycleInfo.date_debut_derniere_icvm, cycleInfo.date_derniere_icvm)}`
                : 'Aucune ICVM réalisée'}
            </div>
          </button>
          <button type="button" onClick={() => onNaviguer('cycles')} className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40 transition-colors">
            <div className="text-xs text-foreground/60">Prochaine mission confirmée</div>
            <div className="font-semibold text-foreground">{cycleInfo.date_prochaine_mission_confirmee ? formatDate(cycleInfo.date_prochaine_mission_confirmee) : 'Aucune'}</div>
            <div className="text-[11px] text-foreground/55">{cycleInfo.libelle_prochaine_mission_confirmee || '-'}</div>
          </button>
          <button type="button" onClick={() => onNaviguer('alertes')} className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40 transition-colors">
            <div className="text-xs text-foreground/60">Alertes ouvertes</div>
            <div className="font-semibold text-foreground">{alertes.length}</div>
            <div className="text-[11px] text-foreground/55">Statut « nouvelle » — cliquer pour traiter</div>
          </button>
        </div>
      </Card>

      {!estAdmin && (
        <Card title="Mon travail USOAP" subtitle="Vos évaluations, preuves, PAC et demandes à traiter" variant="role">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNaviguer('mon-travail')}>
            Ouvrir mon travail
          </button>
        </Card>
      )}

      {estAdmin && (
        <Card
          title="Ce que vous devez faire"
          subtitle="Actions administratives en attente, cliquables pour ouvrir directement l’espace concerné"
          variant="role"
          badge={<Badge variant={actionsActives.length > 0 ? 'warning' : 'success'}>{actionsActives.length > 0 ? `${actionsActives.length} à traiter` : 'À jour'}</Badge>}
        >
          {actionsActives.length === 0 ? (
            <Vide message="Aucune action administrative en attente sur ce cycle." />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {actionsActives.map(a => {
                const n = Number(compteursSupervision[a.cle] || 0)
                return (
                  <button
                    key={a.cle}
                    type="button"
                    onClick={() => onNaviguer(a.espace)}
                    className="text-left rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 hover:border-brand/50 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{a.label}</span>
                      <Badge variant="warning">{n}</Badge>
                    </div>
                    <div className="text-xs text-foreground/60 mt-1">{a.description}</div>
                  </button>
                )
              })}
            </div>
          )}
          {actionsActives.length > 0 && (
            <p className="text-[11px] text-foreground/55 mt-3">
              Chaque carte ouvre l’espace où l’action se fait. Les compteurs à zéro sont masqués pour garder l’écran lisible.
            </p>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card
          title="EI du domaine AGA"
          subtitle="Formule : EI = (PQ satisfaisantes / PQ applicables) × 100"
          variant="role"
          badge={<button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={() => onNaviguer('evaluations')}>Ouvrir les évaluations</button>}
        >
          <div className="space-y-4">
            <div className="rounded-lg border border-border p-3">
              <div className="mb-2"><BadgeOfficiel /></div>
              {ei?.officiel?.disponible ? (
                <>
                  <div className="text-3xl font-bold text-foreground">{pourcentage(ei.officiel.domaine?.valeur)}</div>
                  {(ei.officiel.domaine?.details as any)?.agregat_officiel ? (
                    <div className="text-xs text-foreground/60 mt-1 space-y-0.5">
                      <div>
                        {(ei.officiel.domaine?.details as any)?.reprise_historique
                          ? 'Reprise du dernier EI officiel OACI connu (ICVM 2024, volet AGA) dans le cycle courant — pas de résultat par PQ 2024 dans le rapport source.'
                          : <>Volet <strong>AGA</strong> du rapport OACI multi-domaines (agrégat officiel) — pas de résultat par PQ dans le rapport source.</>}
                        {(ei.officiel.domaine?.details as any)?.source_libelle ? ` Source : ${(ei.officiel.domaine?.details as any).source_libelle}` : ''}
                      </div>
                      {(ei.officiel.domaine?.details as any)?.valeur_avant !== undefined && (
                        <div>
                          Évolution rapport : {pourcentage((ei.officiel.domaine?.details as any)?.valeur_avant)} → {pourcentage((ei.officiel.domaine?.details as any)?.valeur_apres)}.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-foreground/60 mt-1">
                      {ei.officiel.domaine?.nb_satisfaisantes ?? 0} satisfaisantes / {ei.officiel.domaine?.nb_applicables ?? 0} applicables • couverture {pourcentage(ei.officiel.domaine?.taux_couverture)}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-sm text-foreground/60">EI officiel non disponible : aucun résultat officiel OACI validé.</div>
              )}
            </div>
            <div className="rounded-lg border border-border p-3">
              <div className="mb-2"><BadgeInterne /></div>
              <div className="text-3xl font-bold text-foreground">{pourcentage(ei?.interne?.domaine?.valeur)}</div>
              <div className="text-xs text-foreground/60 mt-1">
                {ei?.interne?.domaine?.nb_satisfaisantes ?? 0} satisfaisantes / {ei?.interne?.domaine?.nb_applicables ?? 0} applicables • couverture {pourcentage(ei?.interne?.domaine?.taux_couverture)}
              </div>
            </div>
          </div>
        </Card>

        <Card
          title="PAC et déficiences du cycle"
          variant="role"
          badge={<button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={() => onNaviguer('cockpit')}>Cockpit graphique</button>}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {([
              ['Total PAC', c?.total_pac, 'pac'],
              ['Acceptés OACI', c?.acceptes, 'pac'],
              ['En attente OACI', c?.en_attente_evaluation, 'pac'],
              ['En retard', c?.en_retard, 'pac'],
              ['Déficiences', c?.deficiences_total, 'cycles'],
              ['Défi. résolues OACI', c?.deficiences_resolues_officielles, 'cycles'],
              ['Efficacité vérifiée', c?.efficacite_verifiee, 'cockpit'],
              ['Défi. résolue (interne)', c?.deficience_resolue, 'cockpit'],
              ['Mise en œuvre démontrée', c?.mise_en_oeuvre_demontree, 'cockpit'],
            ] as Array<[string, number | undefined, string]>).map(([libelle, valeur, cible]) => (
              <button
                key={libelle}
                type="button"
                onClick={() => onNaviguer(cible)}
                className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40 transition-colors"
              >
                <div className="text-[11px] uppercase tracking-wide text-foreground/60">{libelle}</div>
                <div className="text-xl font-bold text-foreground">{Number(valeur ?? 0)}</div>
              </button>
            ))}
          </div>
          {taux?.avancement_administratif && (
            <p className="text-xs text-foreground/60 mt-3">
              Avancement administratif : {pourcentage(taux.avancement_administratif.valeur)} ({taux.avancement_administratif.numerateur}/{taux.avancement_administratif.denominateur}) — {taux.avancement_administratif.formule}
            </p>
          )}
        </Card>
      </div>

      <Card
        title="Alertes nouvelles"
        subtitle="Regroupées par type pour éviter les répétitions — cliquer pour ouvrir le traitement détaillé"
        variant="level"
        levelColor="warning"
        badge={<Badge variant="warning">{alertes.length}</Badge>}
      >
        {groupesAlertes.length === 0 ? <Vide message="Aucune alerte nouvelle." /> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {groupesAlertes.map(g => (
              <button
                key={g.type}
                type="button"
                onClick={() => onNaviguer('alertes')}
                className="text-left rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 hover:border-brand/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{LIBELLES_ALERTES[g.type] || g.type}</span>
                  <Badge variant={g.critique ? 'danger' : 'warning'}>{g.total}</Badge>
                </div>
                <div className="text-xs text-foreground/60 mt-1">Ouvrir les alertes et agir</div>
              </button>
            ))}
          </div>
        )}
        <div className="mt-3">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('alertes')}>Ouvrir la surveillance & alertes</button>
        </div>
      </Card>
    </div>
  )
}

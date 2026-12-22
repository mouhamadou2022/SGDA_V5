'use client'

// components/modules/usoap-aga/TableauBordEspace.tsx
// Espace 1 — Tableau de bord USOAP AGA : cycle en cours, EI officiel/interne,
// PAC, alertes et raccourcis vers les autres espaces.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { appelApi, BlocErreur, Chargement, EspaceUsoapProps, formatDate, pourcentage, texteCourt, Vide, BadgeOfficiel, BadgeInterne } from './helpers'

const RACCOURCIS: Array<{ espace: string; label: string; description: string }> = [
  { espace: 'referentiel', label: 'Référentiel PQ AGA', description: 'Consulter les 153 PQ verbatim par EC et PPQ.' },
  { espace: 'cycles', label: 'Cycles & résultats officiels', description: 'Missions Full Scope / ICVM, résultats OACI et déficiences.' },
  { espace: 'pac', label: 'PAC OACI', description: 'Piloter les plans d’actions correctives et leurs 6 étapes.' },
  { espace: 'cockpit', label: 'Cockpit graphique PAC', description: '6 graphiques, drill-down EC et historique inter-missions.' },
  { espace: 'evaluations', label: 'Évaluations internes & EI', description: 'Saisir/valider les évaluations et suivre l’EI.' },
  { espace: 'alertes', label: 'Surveillance & alertes', description: 'Évaluer et traiter les alertes déterministes.' },
]

export function TableauBordEspace({ cycleId, cycle, onNaviguer }: EspaceUsoapProps) {
  const [cockpit, setCockpit] = useState<any>(null)
  const [alertes, setAlertes] = useState<any[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const q = cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ''
      const [c, a] = await Promise.all([
        appelApi<any>(`cockpit/pac${q}`),
        appelApi<any>(`alertes${q ? `${q}&statut=nouvelle` : '?statut=nouvelle'}`),
      ])
      setCockpit(c)
      setAlertes(a?.items ?? [])
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId])

  useEffect(() => { charger() }, [charger])

  if (chargement) return <Chargement label="Chargement du tableau de bord USOAP…" />
  if (erreur) return <BlocErreur message={erreur} onRetry={charger} />

  const c = cockpit?.compteurs
  const ei = cockpit?.ei
  const cycleInfo = cockpit?.cycle || cycle
  const taux = cockpit?.taux

  if (!cycleId || !cycleInfo) {
    return (
      <Card title="Aucun cycle USOAP actif" variant="role">
        <p className="text-sm text-foreground/70">
          Créez d’abord une édition du référentiel (espace « Évolution du référentiel ») puis un cycle
          USOAP (espace « Cycles, missions & résultats officiels ») pour alimenter le tableau de bord.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNaviguer('evolution')}>Importer le référentiel</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('cycles')}>Créer un cycle</button>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card
        title={`Cycle ${cycleInfo.code || ''} — ${cycleInfo.libelle || ''}`}
        subtitle={`Édition applicable : ${cycleInfo.code_edition || '—'}${cycleInfo.revision ? ` (${cycleInfo.revision})` : ''} • Ouvert le ${formatDate(cycleInfo.date_ouverture)}`}
        variant="role"
        badge={<Badge variant={cycleInfo.statut === 'en_cours' ? 'success' : 'neutral'}>{cycleInfo.statut === 'en_cours' ? 'En cours' : cycleInfo.statut || '—'}</Badge>}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <div className="text-xs text-foreground/60">Dernier Full Scope</div>
            <div className="font-semibold text-foreground">{formatDate(cycleInfo.date_dernier_full_scope)}</div>
            <div className="text-[11px] text-foreground/55">{cycleInfo.reference_dernier_full_scope || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-foreground/60">ICVM réalisées</div>
            <div className="font-semibold text-foreground">{cycleInfo.nb_icvm_realisees ?? 0}</div>
            <div className="text-[11px] text-foreground/55">Dernière : {formatDate(cycleInfo.date_derniere_icvm)}</div>
          </div>
          <div>
            <div className="text-xs text-foreground/60">Prochaine mission confirmée</div>
            <div className="font-semibold text-foreground">{cycleInfo.date_prochaine_mission_confirmee ? formatDate(cycleInfo.date_prochaine_mission_confirmee) : 'Aucune'}</div>
            <div className="text-[11px] text-foreground/55">{cycleInfo.libelle_prochaine_mission_confirmee || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-foreground/60">Alertes ouvertes</div>
            <div className="font-semibold text-foreground">{alertes.length}</div>
            <div className="text-[11px] text-foreground/55">Statut « nouvelle »</div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="EI du domaine AGA" subtitle="Formule : EI = (PQ satisfaisantes / PQ applicables) × 100" variant="role">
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
                          {(ei.officiel.domaine?.details as any)?.contexte_tous_domaines && (
                            <> EI global tous domaines (pour mémoire, non utilisé pour l’EI AGA) : {pourcentage((ei.officiel.domaine?.details as any).contexte_tous_domaines.ei_global_avant)} → {pourcentage((ei.officiel.domaine?.details as any).contexte_tous_domaines.ei_global_apres)}.</>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-foreground/60 mt-1">
                      {ei.officiel.domaine?.nb_satisfaisantes ?? 0} satisfaisantes / {ei.officiel.domaine?.nb_applicables ?? 0} applicables
                      • couverture {pourcentage(ei.officiel.domaine?.taux_couverture)}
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
                {ei?.interne?.domaine?.nb_satisfaisantes ?? 0} satisfaisantes / {ei?.interne?.domaine?.nb_applicables ?? 0} applicables
                • couverture {pourcentage(ei?.interne?.domaine?.taux_couverture)}
              </div>
            </div>
          </div>
        </Card>

        <Card title="PAC et déficiences du cycle" variant="role">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              ['Total PAC', c?.total_pac],
              ['Acceptés OACI', c?.acceptes],
              ['En attente OACI', c?.en_attente_evaluation],
              ['En retard', c?.en_retard],
              ['Déficiences', c?.deficiences_total],
              ['Défi. résolues OACI', c?.deficiences_resolues_officielles],
              ['Efficacité vérifiée', c?.efficacite_verifiee],
              ['Défi. résolue (interne)', c?.deficience_resolue],
              ['Mise en œuvre démontrée', c?.mise_en_oeuvre_demontree],
            ].map(([libelle, valeur]) => (
              <div key={String(libelle)} className="rounded-lg border border-border bg-muted/20 px-3 py-2">
                <div className="text-[11px] uppercase tracking-wide text-foreground/60">{String(libelle)}</div>
                <div className="text-xl font-bold text-foreground">{Number(valeur ?? 0)}</div>
              </div>
            ))}
          </div>
          {taux?.avancement_administratif && (
            <p className="text-xs text-foreground/60 mt-3">
              Avancement administratif : {pourcentage(taux.avancement_administratif.valeur)} ({taux.avancement_administratif.numerateur}/{taux.avancement_administratif.denominateur}) —
              {' '}{taux.avancement_administratif.formule}
            </p>
          )}
        </Card>
      </div>

      <Card title="Alertes nouvelles" variant="level" levelColor="warning" badge={<Badge variant="warning">{alertes.length}</Badge>}>
        {alertes.length === 0 ? <Vide message="Aucune alerte nouvelle." /> : (
          <ul className="space-y-2 text-sm">
            {alertes.slice(0, 6).map((a: any) => (
              <li key={a.id} className="flex items-start justify-between gap-3 border-b border-border/60 pb-2">
                <span><strong>{a.titre}</strong> — {texteCourt(a.detail, 160)}</span>
                <Badge variant={a.gravite === 'critique' || a.gravite === 'majeure' ? 'danger' : 'warning'}>{a.gravite}</Badge>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('alertes')}>Ouvrir la surveillance & alertes</button>
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {RACCOURCIS.map(r => (
          <button
            key={r.espace}
            type="button"
            onClick={() => onNaviguer(r.espace)}
            className="text-left rounded-xl border border-border bg-card p-4 hover:border-brand/40 transition-colors"
          >
            <div className="font-semibold text-foreground">{r.label}</div>
            <div className="text-xs text-foreground/60 mt-1">{r.description}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

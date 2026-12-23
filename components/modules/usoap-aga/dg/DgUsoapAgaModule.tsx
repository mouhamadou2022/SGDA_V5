'use client'

// components/modules/usoap-aga/dg/DgUsoapAgaModule.tsx
// Portail DG ANACIM — espace additif « Pilotage stratégique USOAP CMA – AGA ».
// Strictement en lecture seule : API GET uniquement (/api/usoap/dg/*), mêmes
// tables/calculs que le module USOAP (aucune double saisie, aucune table parallèle).

import React, { useCallback, useEffect, useState } from 'react'
import { Globe, ShieldCheck, RefreshCw } from 'lucide-react'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES, EC_LIBELLES, FORMULE_EI_TEXTE } from '@/lib/usoap/constantes'
import { GraphiquesPac } from '../GraphiquesPac'
import { EcDetailPanel } from '../EcDetailPanel'
import {
  appelApi,
  BadgeInterne,
  BadgeOfficiel,
  BlocErreur,
  Chargement,
  formatDate,
  formatDateHeure,
  formatPeriode,
  pourcentage,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from '../helpers'

const SECTIONS: Array<{ id: string; label: string }> = [
  { id: 'A', label: 'A. Situation du cycle' },
  { id: 'B', label: 'B. Situation des PAC' },
  { id: 'C', label: 'C. Performance EI' },
  { id: 'D', label: 'D. Progression des PAC' },
  { id: 'E', label: 'E. Éléments critiques EC-1 à EC-8' },
  { id: 'F', label: 'F. Chronologie du cycle' },
  { id: 'G', label: 'G. Alertes stratégiques' },
]

export function DgUsoapAgaModule({ user }: { user?: any; userRole?: string }) {
  const [section, setSection] = useState('A')
  const [cycleId, setCycleId] = useState<string | null>(null)
  const [donnees, setDonnees] = useState<Record<string, any>>({})
  const [serieEi, setSerieEi] = useState<any[]>([])
  const [chargements, setChargements] = useState<Record<string, boolean>>({})
  const [erreurs, setErreurs] = useState<Record<string, string>>({})
  const [ecSelectionne, setEcSelectionne] = useState<string | null>(null)
  const [ecDetail, setEcDetail] = useState<any>(null)
  const [chargeDetailEc, setChargeDetailEc] = useState(false)

  const suffixeCycle = cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ''

  const chargerSection = useCallback(async (sec: string) => {
    setChargements(prev => ({ ...prev, [sec]: true }))
    setErreurs(prev => ({ ...prev, [sec]: '' }))
    try {
      if (sec === 'A') {
        const r = await appelApi<any>(`dg/situation${suffixeCycle}`)
        setDonnees(prev => ({ ...prev, A: r }))
        if (r?.cycle?.id && !cycleId) setCycleId(r.cycle.id)
      } else if (sec === 'B') {
        const r = await appelApi<any>(`dg/pac${suffixeCycle}`)
        setDonnees(prev => ({ ...prev, B: r }))
      } else if (sec === 'C') {
        const [ei, series] = await Promise.all([
          appelApi<any>(`dg/ei${suffixeCycle}`),
          appelApi<any>(`dg/ei/series${suffixeCycle ? `${suffixeCycle}&` : '?'}portee=domaine`),
        ])
        setDonnees(prev => ({ ...prev, C: ei }))
        setSerieEi(series?.series ?? [])
      } else if (sec === 'D') {
        const r = await appelApi<any>(`dg/pac/graphiques${suffixeCycle}`)
        setDonnees(prev => ({ ...prev, D: r }))
      } else if (sec === 'E') {
        const r = await appelApi<any>(`dg/elements-critiques${suffixeCycle}`)
        setDonnees(prev => ({ ...prev, E: r }))
      } else if (sec === 'F') {
        const [chrono, comp] = await Promise.all([
          appelApi<any>(`dg/chronologie${suffixeCycle}`),
          appelApi<any>(`dg/comparaison${suffixeCycle}`).catch(() => null),
        ])
        setDonnees(prev => ({ ...prev, F: { ...chrono, comparaison: comp?.comparaison ?? null, message_comparaison: comp?.message ?? null } }))
      } else if (sec === 'G') {
        const r = await appelApi<any>(`dg/alertes${suffixeCycle}`)
        setDonnees(prev => ({ ...prev, G: r }))
      }
    } catch (e) {
      setErreurs(prev => ({ ...prev, [sec]: (e as Error).message }))
    } finally {
      setChargements(prev => ({ ...prev, [sec]: false }))
    }
  }, [suffixeCycle, cycleId])

  useEffect(() => {
    if (section === 'A' || !cycleId || donnees[section] === undefined) {
      chargerSection(section)
    }
  }, [section, cycleId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (section !== 'E' || !ecSelectionne) return
    let annule = false
    setChargeDetailEc(true)
    appelApi<any>(`dg/ec/${encodeURIComponent(ecSelectionne)}?cycle_id=${encodeURIComponent(cycleId || '')}`)
      .then(d => { if (!annule) setEcDetail(d) })
      .catch(e => { if (!annule) setErreurs(prev => ({ ...prev, E: (e as Error).message })) })
      .finally(() => { if (!annule) setChargeDetailEc(false) })
    return () => { annule = true }
  }, [section, ecSelectionne, cycleId])

  const selectionnerEc = (ec: string) => {
    setEcSelectionne(ec)
    setEcDetail(null)
    setSection('E')
  }

  const recharger = () => {
    setDonnees(prev => {
      const copie = { ...prev }
      delete copie[section]
      return copie
    })
    chargerSection(section)
  }

  const erreur = erreurs[section]
  const enChargement = chargements[section]

  return (
    <div className="space-y-5 animate-fade-in" data-module="dg-usoap-aga" data-role={user?.role || 'dg_anacim'}>
      <ModuleHeader
        icon={<Globe className="w-5 h-5" />}
        title="Pilotage stratégique USOAP CMA – AGA"
        description="Vue DG ANACIM en lecture seule : situation du cycle, PAC OACI, performance EI (officiel OACI séparé de l’estimation interne), éléments critiques, chronologie et alertes stratégiques."
        actions={(
          <button type="button" className="btn btn-secondary btn-sm gap-1.5" onClick={recharger}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualiser
          </button>
        )}
      />

      <div className="rounded-xl border border-brand/25 bg-brand/5 px-4 py-3 text-sm text-foreground flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-brand mt-0.5 shrink-0" />
        <span>
          Espace <strong>lecture seule</strong> — données issues des mêmes tables et calculs que le module USOAP CMA – AGA.
          Aucune création, modification ou validation n’est possible ici.
        </span>
      </div>

      <nav aria-label="Sections du portail DG USOAP" className="flex flex-wrap gap-2">
        {SECTIONS.map(s => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            aria-current={section === s.id ? 'page' : undefined}
            className={`btn btn-sm ${section === s.id ? 'btn-primary' : 'btn-secondary'}`}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {erreur && <BlocErreur message={erreur} onRetry={recharger} />}
      {enChargement && !donnees[section] && <Chargement />}

      {section === 'A' && donnees.A && <SectionSituation data={donnees.A} />}
      {section === 'B' && donnees.B && <SectionPac data={donnees.B} />}
      {section === 'C' && donnees.C && <SectionEi data={donnees.C} series={serieEi} />}
      {section === 'D' && donnees.D && (
        <div className="space-y-4">
          <Card title="Progression des PAC" subtitle="Mêmes datasets et calculs que le cockpit du module USOAP" variant="role">
            <p className="text-xs text-foreground/60">
              Cycle : {donnees.D.cycle?.code || '—'} • date de référence : {formatDate(donnees.D.date_reference)}
            </p>
          </Card>
          <GraphiquesPac
            compteurs={donnees.D.compteurs}
            taux={donnees.D.taux}
            graphiques={donnees.D.graphiques}
            onSelectEc={selectionnerEc}
            ecSelectionne={ecSelectionne}
            lectureSeule
          />
        </div>
      )}
      {section === 'E' && (
        <>
          {donnees.E && <SectionElementsCritiques data={donnees.E} onSelectEc={selectionnerEc} />}
          {ecSelectionne && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-base font-semibold text-foreground">Détail {ecSelectionne}</h3>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEcSelectionne(null); setEcDetail(null) }}>Fermer</button>
              </div>
              {chargeDetailEc ? <Chargement label={`Chargement du détail ${ecSelectionne}…`} /> : ecDetail ? <EcDetailPanel detail={ecDetail} /> : <Vide message="Sélectionnez un EC pour afficher le détail." />}
            </div>
          )}
        </>
      )}
      {section === 'F' && donnees.F && <SectionChronologie data={donnees.F} />}
      {section === 'G' && donnees.G && <SectionAlertes data={donnees.G} />}
    </div>
  )
}

function SectionSituation({ data }: { data: any }) {
  const s = data.situation || data.cycle
  if (!s) {
    return <Card variant="role"><Vide message="Aucun cycle USOAP enregistré." /></Card>
  }
  const missions: any[] = data.missions ?? []
  const realisees = missions.filter((m: any) => m.statut === 'realisee')
  const datesMissions = realisees.map((m: any) => m.date_fin).filter(Boolean).sort()
  const derniereMission = datesMissions.length > 0
    ? datesMissions[datesMissions.length - 1]
    : (s.date_derniere_icvm || s.date_dernier_full_scope || null)
  return (
    <div className="space-y-4">
      <Card
        title={`Cycle ${s.code} — ${s.libelle}`}
        subtitle={`Référentiel applicable : ${s.code_edition || '—'}${s.revision ? ` (${s.revision})` : ''} — ${s.edition_libelle || data.edition?.libelle || ''}`}
        variant="role"
        badge={<Badge variant={s.statut === 'en_cours' ? 'success' : 'neutral'}>{s.statut}</Badge>}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-xs text-foreground/60">Dernier Full Scope</div>
            <div className="font-semibold text-foreground">{formatPeriode(s.date_debut_dernier_full_scope, s.date_dernier_full_scope)}</div>
            <div className="text-[11px] text-foreground/55">Réf. : {s.reference_dernier_full_scope || '-'}</div>
          </div>
          <div>
            <div className="text-xs text-foreground/60">Dernière mission réalisée</div>
            <div className="font-semibold text-foreground">
              {s.date_debut_derniere_icvm
                ? formatPeriode(s.date_debut_derniere_icvm, s.date_derniere_icvm)
                : formatDate(derniereMission)}
            </div>
            <div className="text-[11px] text-foreground/55">
              {s.nb_icvm_realisees ?? 0} ICVM réalisée(s) sur le domaine AGA
            </div>
          </div>
          <div>
            <div className="text-xs text-foreground/60">ICVM réalisées</div>
            <div className="font-semibold text-foreground">{s.nb_icvm_realisees ?? 0}</div>
            <div className="text-[11px] text-foreground/55">
              {s.date_derniere_icvm ? `Dernière : ${formatPeriode(s.date_debut_derniere_icvm, s.date_derniere_icvm)}` : 'Aucune ICVM réalisée'}
            </div>
          </div>
          <div>
            <div className="text-xs text-foreground/60">Situation du cycle</div>
            <div className="font-semibold text-foreground">{s.statut === 'en_cours' ? 'En cours' : s.statut === 'cloture' ? 'Clôturé' : s.statut}</div>
            <div className="text-[11px] text-foreground/55">Ouvert le {formatDate(s.date_ouverture)}</div>
          </div>
        </div>
        <div className="mt-4 rounded-lg border border-border p-3">
          <div className="text-xs text-foreground/60">Prochaine mission (uniquement si confirmée par l’OACI)</div>
          {s.date_prochaine_mission_confirmee ? (
            <div className="text-sm font-semibold text-foreground mt-1">
              {formatDate(s.date_prochaine_mission_confirmee)} — {s.libelle_prochaine_mission_confirmee || 'Mission confirmée OACI'}
              {s.reference_prochaine_mission_confirmee ? ` (réf. ${s.reference_prochaine_mission_confirmee})` : ''}
            </div>
          ) : (
            <div className="text-sm text-foreground/60 mt-1">Aucune mission future confirmée par l’OACI.</div>
          )}
        </div>
      </Card>

      <Card title="Missions officielles du cycle" variant="role">
        {missions.length === 0 ? <Vide message="Aucune mission enregistrée." /> : (
          <TableSimple colonnes={['Ordre', 'Type', 'Titre', 'Statut', 'Début', 'Fin', 'Confirmation OACI', 'Référence']}>
            {missions.map((m: any) => (
              <tr key={m.id}>
                <td className={classesTable.td}>{m.ordre_sequence}</td>
                <td className={classesTable.td}><Badge variant={m.type_mission === 'full_scope' ? 'primary' : 'neutral'}>{m.type_mission}</Badge></td>
                <td className={classesTable.td}>{m.titre}</td>
                <td className={classesTable.td}><Badge variant={m.statut === 'realisee' ? 'success' : m.statut === 'confirmee_oaci' ? 'warning' : 'neutral'}>{m.statut}</Badge></td>
                <td className={classesTable.td}>{formatDate(m.date_debut)}</td>
                <td className={classesTable.td}>{formatDate(m.date_fin)}</td>
                <td className={classesTable.td}>{formatDate(m.date_confirmation_oaci)}</td>
                <td className={classesTable.td}>{m.reference_oaci || '—'}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

function SectionPac({ data }: { data: any }) {
  if (!data.cycle) return <Card variant="role"><Vide message="Aucun cycle USOAP enregistré." /></Card>
  const c = data.compteurs || {}
  const items: Array<[string, number]> = [
    ['Soumis à l’OACI', c.soumis], ['Acceptés OACI', c.acceptes], ['En attente d’évaluation', c.en_attente_evaluation],
    ['Retournés pour complément', c.retourne_complement], ['En cours d’exécution', c.en_cours_mise_en_oeuvre],
    ['Déclarés réalisés', c.declares_realises], ['Mise en œuvre démontrée', c.mise_en_oeuvre_demontree],
    ['Efficacité vérifiée', c.efficacite_verifiee], ['Déficience résolue (interne)', c.deficience_resolue],
    ['PAC en retard', c.en_retard], ['Total PAC', c.total_pac], ['Non soumis', c.non_soumis],
  ]
  return (
    <div className="space-y-4">
      <Card title="Situation des PAC OACI" subtitle={`Cycle ${data.cycle.code || ''} • date de référence ${formatDate(data.date_reference)}`} variant="role">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {items.map(([libelle, valeur]) => (
            <div key={libelle} className="rounded-lg border border-border bg-muted/20 px-3 py-2">
              <div className="text-[11px] uppercase tracking-wide text-foreground/60">{libelle}</div>
              <div className="text-xl font-bold text-foreground">{valeur ?? 0}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Synthèse par élément critique" variant="role">
        {(data.synthese_ec ?? []).length === 0 ? <Vide /> : (
          <TableSimple colonnes={['EC', 'Libellé', 'PQ', 'PPQ', 'Déficiences', 'Résolues internes', 'Résolues OACI', 'PAC', 'PAC résolus', 'PAC non acceptés', 'PAC en retard', 'Alertes']}>
            {(data.synthese_ec ?? []).map((s: any) => (
              <tr key={s.ec_code}>
                <td className={classesTable.td}><strong>{s.ec_code}</strong></td>
                <td className={classesTable.td}>{s.ec_libelle}</td>
                <td className={classesTable.td}>{s.nb_pq}</td>
                <td className={classesTable.td}>{s.nb_ppq}</td>
                <td className={classesTable.td}>{s.nb_deficiences}</td>
                <td className={classesTable.td}>{s.nb_deficiences_resolues_internes}</td>
                <td className={classesTable.td}>{s.nb_deficiences_resolues_officielles}</td>
                <td className={classesTable.td}>{s.nb_pac}</td>
                <td className={classesTable.td}>{s.nb_pac_resolues}</td>
                <td className={classesTable.td}>{s.nb_pac_non_acceptes}</td>
                <td className={classesTable.td}>{s.nb_pac_en_retard}</td>
                <td className={classesTable.td}>{s.nb_alertes_ouvertes}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

function SectionEi({ data, series }: { data: any; series: any[] }) {
  if (!data.cycle) return <Card variant="role"><Vide message="Aucun cycle USOAP enregistré." /></Card>
  const off = data.officiel
  const interne = data.interne
  return (
    <div className="space-y-4">
      <Card title="Performance EI — domaine AGA" subtitle={data.formule || FORMULE_EI_TEXTE} variant="role">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-border p-3">
            <div className="mb-2"><BadgeOfficiel /></div>
            {off?.disponible ? (
              <>
                <div className="text-3xl font-bold text-foreground">{pourcentage(off.valeur)}</div>
                {(off.composantes?.details as any)?.agregat_officiel ? (
                  <div className="text-xs text-foreground/60 mt-1">
                    {(off.composantes?.details as any)?.reprise_historique
                      ? 'Reprise du dernier EI officiel OACI connu (ICVM 2024, volet AGA) dans le cycle courant — pas de détail par PQ 2024 dans le rapport source.'
                      : 'Volet AGA du rapport OACI multi-domaines (agrégat officiel) — pas de détail par PQ dans le rapport source.'}
                  </div>
                ) : (
                  <div className="text-xs text-foreground/60 mt-1">
                    {off.composantes?.nb_satisfaisantes ?? 0} / {off.composantes?.nb_applicables ?? 0} applicables • couverture {pourcentage(off.taux_couverture)}
                  </div>
                )}
              </>
            ) : <p className="text-sm text-foreground/65">{off?.message || 'EI officiel non disponible.'}</p>}
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="mb-2"><BadgeInterne /></div>
            <div className="text-3xl font-bold text-foreground">{pourcentage(interne?.valeur)}</div>
            <div className="text-xs text-foreground/60 mt-1">
              {interne?.composantes?.nb_satisfaisantes ?? 0} / {interne?.composantes?.nb_applicables ?? 0} applicables • couverture {pourcentage(interne?.taux_couverture)}
            </div>
            {interne && interne.valeur === null && <p className="text-xs text-foreground/55 mt-1">Aucune évaluation interne validée pour l’instant.</p>}
          </div>
        </div>
      </Card>

      <Card title="EI par élément critique et PPQ" variant="role">
        <TableSimple colonnes={['EC', 'Libellé', 'EI officiel OACI', 'EI interne estimé', 'Couverture interne']}>
          {EC_CODES.map(ec => {
            const o = off?.par_ec?.[ec]
            const i = interne?.par_ec?.[ec]
            return (
              <tr key={ec}>
                <td className={classesTable.td}><strong>{ec}</strong></td>
                <td className={classesTable.td}>{EC_LIBELLES[ec]}</td>
                <td className={classesTable.td}>{o?.disponible ? pourcentage(o.valeur) : 'N/D'}</td>
                <td className={classesTable.td}>{pourcentage(i?.valeur)}</td>
                <td className={classesTable.td}>{pourcentage(i?.taux_couverture)}</td>
              </tr>
            )
          })}
          <tr>
            <td className={classesTable.td}><strong>PPQ</strong></td>
            <td className={classesTable.td}>PQ prioritaires</td>
            <td className={classesTable.td}>{off?.ppq?.disponible ? pourcentage(off.ppq.valeur) : 'N/D'}</td>
            <td className={classesTable.td}>{pourcentage(interne?.ppq?.valeur)}</td>
            <td className={classesTable.td}>{pourcentage(interne?.ppq?.taux_couverture)}</td>
          </tr>
        </TableSimple>
      </Card>

      <Card title="Évolution EI (séries séparées, jamais fusionnées)" subtitle="Chaque série porte son étiquette officielle ou interne" variant="role">
        {series.length === 0 ? <Vide message="Aucun snapshot EI enregistré." /> : (
          <TableSimple colonnes={['Calculé le', 'Type', 'Portée', 'Valeur', 'Variation (pts)', 'Déclencheur', 'Étiquette']}>
            {series.slice(-80).reverse().map((s: any) => (
              <tr key={s.id}>
                <td className={classesTable.td}>{formatDateHeure(s.calcule_le)}</td>
                <td className={classesTable.td}><Badge variant={s.type_ei === 'officiel' ? 'success' : 'warning'}>{s.type_ei === 'officiel' ? 'Officiel OACI' : 'Interne AERORISQ'}</Badge></td>
                <td className={classesTable.td}>{s.portee}{s.ppq_only ? ' (PPQ)' : ''}</td>
                <td className={classesTable.td}>{pourcentage(s.valeur)}</td>
                <td className={classesTable.td}>{s.variation_points !== null && s.variation_points !== undefined ? `${s.variation_points > 0 ? '+' : ''}${s.variation_points}` : '—'}</td>
                <td className={classesTable.td}>{s.declencheur}</td>
                <td className={`${classesTable.td} text-xs`}>{s.type_ei === 'officiel' ? 'Officiel OACI' : 'Estimation interne AERORISQ — non officielle OACI'}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

function SectionElementsCritiques({ data, onSelectEc }: { data: any; onSelectEc: (ec: string) => void }) {
  if (!data.cycle) return <Card variant="role"><Vide message="Aucun cycle USOAP enregistré." /></Card>
  return (
    <Card title="Éléments critiques EC-1 à EC-8" subtitle="Cliquez sur un EC pour afficher les détails autorisés (PQ, PAC, preuves, échéances)" variant="role">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {(data.elements ?? []).map((e: any) => (
          <button
            key={e.ec_code}
            type="button"
            onClick={() => onSelectEc(e.ec_code)}
            className="text-left rounded-xl border border-border bg-card p-4 hover:border-brand/50 transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold text-foreground">{e.ec_code} — {e.libelle}</div>
                <div className="text-xs text-foreground/60 mt-1">{e.nb_pq} PQ dont {e.nb_deficiences} déficience(s) • {e.nb_pac} PAC associé(s)</div>
              </div>
              {e.nb_pac_en_retard > 0 && <Badge variant="danger">{e.nb_pac_en_retard} retard</Badge>}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
              <div><span className="text-foreground/55">EI officiel :</span> <strong>{e.ei_officiel !== null && e.ei_officiel !== undefined ? `${e.ei_officiel} %` : 'N/D'}</strong></div>
              <div><span className="text-foreground/55">EI interne :</span> <strong>{e.ei_interne !== null && e.ei_interne !== undefined ? `${e.ei_interne} %` : 'N/D'}</strong></div>
              <div><span className="text-foreground/55">Défi. résolues OACI :</span> <strong>{e.nb_deficiences_resolues_officielles}</strong></div>
              <div><span className="text-foreground/55">Alertes ouvertes :</span> <strong>{e.nb_alertes_ouvertes}</strong></div>
            </div>
          </button>
        ))}
      </div>
    </Card>
  )
}

function SectionChronologie({ data }: { data: any }) {
  const evenements = data.evenements ?? []
  const comp = data.comparaison
  return (
    <div className="space-y-4">
      <Card title="Chronologie du cycle" subtitle="Frise réelle : événements enregistrés/confirmés uniquement" variant="role">
        {evenements.length === 0 ? <Vide message="Aucun événement enregistré." /> : (
          <ol className="relative border-l border-border pl-5 space-y-3">
            {evenements.map((ev: any, i: number) => (
              <li key={`${ev.type}-${ev.date}-${i}`} className="relative">
                <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand" />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono text-foreground/60">{formatDate(ev.date)}</span>
                  <Badge variant={ev.type.startsWith('full_scope') ? 'primary' : ev.type.startsWith('icvm') ? 'success' : ev.type.startsWith('pac') ? 'warning' : 'neutral'}>{ev.type}</Badge>
                  <span className="text-sm font-medium text-foreground">{ev.titre}</span>
                </div>
                {ev.detail && <div className="text-xs text-foreground/60 mt-0.5">{ev.detail}</div>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card title="Comparaison des deux dernières missions réalisées" variant="role">
        {!comp ? <Vide message={data.message_comparaison || 'Au moins deux missions réalisées sont nécessaires pour comparer.'} /> : (
          <div className="space-y-3">
            <div className="text-sm text-foreground">
              {comp.mission_a?.titre} → {comp.mission_b?.titre}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded border border-border p-3">
                <div className="text-xs text-foreground/60">EI officiel (delta)</div>
                <div className="text-2xl font-bold text-foreground">{comp.ei?.domaine?.delta_points ?? 'N/D'} pts</div>
                <div className="text-[11px] text-foreground/55">{pourcentage(comp.ei?.domaine?.mission_a)} → {pourcentage(comp.ei?.domaine?.mission_b)}</div>
              </div>
              <div className="rounded border border-border p-3">
                <div className="text-xs text-foreground/60">Déficiences résolues / persistantes</div>
                <div className="text-2xl font-bold text-foreground">{comp.deficiences?.resolues?.length ?? 0} / {comp.deficiences?.persistantes?.length ?? 0}</div>
              </div>
              <div className="rounded border border-border p-3">
                <div className="text-xs text-foreground/60">PAC ayant progressé</div>
                <div className="text-2xl font-bold text-foreground">{comp.pacs?.progresses ?? 0} / {comp.pacs?.total ?? 0}</div>
              </div>
            </div>
            <TableSimple colonnes={['EC', 'Delta EI (pts)', 'Reclassées', 'Dégradées', 'Améliorées']}>
              {(comp.ec_synthese ?? []).map((e: any) => (
                <tr key={e.ec_code}>
                  <td className={classesTable.td}>{e.ec_code}</td>
                  <td className={classesTable.td}>{e.delta_ei_points ?? 'N/D'}</td>
                  <td className={classesTable.td}>{e.reclasses}</td>
                  <td className={classesTable.td}>{e.degradees}</td>
                  <td className={classesTable.td}>{e.ameliorees}</td>
                </tr>
              ))}
            </TableSimple>
          </div>
        )}
      </Card>
    </div>
  )
}

function SectionAlertes({ data }: { data: any }) {
  if (!data.cycle) return <Card variant="role"><Vide message="Aucun cycle USOAP enregistré." /></Card>
  const resume = data.resume || {}
  return (
    <div className="space-y-4">
      <Card title="Alertes stratégiques" subtitle="Flux unique d’alertes du module USOAP (niveau_strategique = true)" variant="role">
        <div className="flex flex-wrap gap-3 mb-3 text-sm">
          <Badge variant="neutral">Total : {resume.total ?? 0}</Badge>
          <Badge variant="warning">Nouvelles : {resume.nouvelles ?? 0}</Badge>
          <Badge variant="danger">Critiques / majeures : {resume.critiques ?? 0}</Badge>
        </div>
        {(data.alertes ?? []).length === 0 ? <Vide message="Aucune alerte stratégique." /> : (
          <TableSimple colonnes={['Créée le', 'Gravité', 'Type', 'EC', 'Titre / détail', 'Statut']}>
            {(data.alertes ?? []).map((a: any) => (
              <tr key={a.id}>
                <td className={classesTable.td}>{formatDateHeure(a.created_at)}</td>
                <td className={classesTable.td}><Badge variant={a.gravite === 'critique' ? 'danger' : a.gravite === 'majeure' ? 'warning' : 'neutral'}>{a.gravite}</Badge></td>
                <td className={classesTable.td}>{a.type_alerte}</td>
                <td className={classesTable.td}>{a.ec_code || '—'}</td>
                <td className={`${classesTable.td} max-w-[420px]`}>
                  <div className="font-medium">{a.titre}</div>
                  <div className="text-xs text-foreground/60">{texteCourt(a.detail, 200)}</div>
                </td>
                <td className={classesTable.td}><Badge variant={a.statut === 'nouvelle' ? 'danger' : a.statut === 'en_revue' ? 'warning' : 'neutral'}>{a.statut}</Badge></td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

export default DgUsoapAgaModule

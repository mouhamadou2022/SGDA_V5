'use client'

// components/modules/usoap-aga/CockpitEspace.tsx
// Espace 9 — Cockpit graphique PAC & historique inter-missions : 6 graphiques,
// drill-down EC, frise réelle du cycle et comparaison de deux missions.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES } from '@/lib/usoap/constantes'
import { GraphiquesPac } from './GraphiquesPac'
import { EcDetailPanel } from './EcDetailPanel'
import {
  appelApi,
  BlocErreur,
  Champ,
  Chargement,
  classesInput,
  EspaceUsoapProps,
  formatDate,
  pourcentage,
  TableSimple,
  classesTable,
  Vide,
} from './helpers'

export function CockpitEspace({ cycleId }: EspaceUsoapProps) {
  const [cockpit, setCockpit] = useState<any>(null)
  const [chrono, setChrono] = useState<any[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState('')
  const [ecSelectionne, setEcSelectionne] = useState<string | null>(null)
  const [detailEc, setDetailEc] = useState<any>(null)
  const [chargeDetail, setChargeDetail] = useState(false)
  const [missionA, setMissionA] = useState('')
  const [missionB, setMissionB] = useState('')
  const [comparaison, setComparaison] = useState<any>(null)
  const [chargeComparaison, setChargeComparaison] = useState(false)

  const charger = useCallback(async () => {
    if (!cycleId) { setChargement(false); return }
    setChargement(true)
    setErreur('')
    try {
      const [c, ch] = await Promise.all([
        appelApi<any>(`cockpit/pac?cycle_id=${encodeURIComponent(cycleId)}`),
        appelApi<any>(`cycles/${cycleId}/chronologie`),
      ])
      setCockpit(c)
      setChrono(ch?.evenements ?? [])
      const missions = c?.missions ?? []
      const realisees = missions.filter((m: any) => m.statut === 'realisee')
      if (realisees.length >= 2 && !missionA && !missionB) {
        setMissionA(realisees[realisees.length - 2].id)
        setMissionB(realisees[realisees.length - 1].id)
      }
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, missionA, missionB])

  useEffect(() => { charger() }, [cycleId]) // eslint-disable-line react-hooks/exhaustive-deps

  const selectionnerEc = async (ec: string) => {
    setEcSelectionne(ec)
    setChargeDetail(true)
    setErreur('')
    try {
      const d = await appelApi<any>(`cockpit/ec/${encodeURIComponent(ec)}?cycle_id=${encodeURIComponent(cycleId || '')}`)
      setDetailEc(d)
    } catch (e) {
      setErreur((e as Error).message)
      setDetailEc(null)
    } finally {
      setChargeDetail(false)
    }
  }

  const comparer = async () => {
    if (!missionA || !missionB) { setErreur('Sélectionnez deux missions à comparer.'); return }
    setChargeComparaison(true); setErreur('')
    try {
      const r = await appelApi<any>(`comparaisons?cycle_id=${encodeURIComponent(cycleId || '')}&mission_a=${encodeURIComponent(missionA)}&mission_b=${encodeURIComponent(missionB)}`)
      setComparaison(r)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargeComparaison(false)
    }
  }

  if (!cycleId) return <Card variant="role"><Vide message="Aucun cycle sélectionné." /></Card>
  if (chargement) return <Chargement label="Chargement du cockpit PAC…" />

  const missions = cockpit?.missions ?? []

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}

      <GraphiquesPac
        compteurs={cockpit?.compteurs}
        taux={cockpit?.taux}
        graphiques={cockpit?.graphiques}
        onSelectEc={selectionnerEc}
        ecSelectionne={ecSelectionne}
      />

      {ecSelectionne && (
        <div id="usoap-drilldown-ec">
          {chargeDetail ? <Chargement label={`Chargement du détail ${ecSelectionne}…`} /> : detailEc ? <EcDetailPanel detail={detailEc} /> : (
            <Card variant="role"><Vide message={`Aucun détail disponible pour ${ecSelectionne}.`} /></Card>
          )}
        </div>
      )}

      <Card title="Frise réelle du cycle USOAP" subtitle="Événements enregistrés et validés uniquement (aucune date prévue inventée)" variant="role">
        {chrono.length === 0 ? <Vide message="Aucun événement enregistré pour ce cycle." /> : (
          <ol className="relative border-l border-border pl-5 space-y-3">
            {chrono.map((ev: any, i: number) => (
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

      <Card title="Comparaison de deux missions successives" subtitle="Reclassements de PQ, déficiences résolues/persistantes, progression des PAC et deltas d’EI" variant="role">
        {missions.length < 2 ? <Vide message="Au moins deux missions sont nécessaires pour comparer." /> : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <Champ label="Mission A (antérieure)">
                <select className={classesInput} value={missionA} onChange={e => setMissionA(e.target.value)}>
                  <option value="">— Sélectionner —</option>
                  {missions.map((m: any) => <option key={m.id} value={m.id}>{m.titre} ({m.statut})</option>)}
                </select>
              </Champ>
              <Champ label="Mission B (postérieure)">
                <select className={classesInput} value={missionB} onChange={e => setMissionB(e.target.value)}>
                  <option value="">— Sélectionner —</option>
                  {missions.map((m: any) => <option key={m.id} value={m.id}>{m.titre} ({m.statut})</option>)}
                </select>
              </Champ>
              <div>
                <button type="button" className="btn btn-primary" disabled={chargeComparaison || !missionA || !missionB || missionA === missionB} onClick={comparer}>
                  {chargeComparaison ? 'Comparaison…' : 'Comparer'}
                </button>
              </div>
            </div>

            {comparaison && (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="success">Reclassées satisfaisantes : {comparaison.compteurs_reclassement?.amelioree ?? 0}</Badge>
                  <Badge variant="danger">Dégradées : {comparaison.compteurs_reclassement?.degradee ?? 0}</Badge>
                  <Badge variant="neutral">Inchangées non satisfaisantes : {comparaison.compteurs_reclassement?.inchangee_non_satisfaisante ?? 0}</Badge>
                  <Badge variant="neutral">Non évaluées : {comparaison.compteurs_reclassement?.non_evaluee ?? 0}</Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded border border-border p-3">
                    <div className="text-xs text-foreground/60">EI officiel — {comparaison.ei?.domaine?.delta_points ?? 'N/D'} pts</div>
                    <div className="text-2xl font-bold text-foreground">
                      {pourcentage(comparaison.ei?.domaine?.mission_a)} → {pourcentage(comparaison.ei?.domaine?.mission_b)}
                    </div>
                    <div className="text-[11px] text-foreground/55">Cumul cycle : {pourcentage(comparaison.ei?.domaine?.cumul_cycle)}</div>
                  </div>
                  <div className="rounded border border-border p-3">
                    <div className="text-xs text-foreground/60">EI PPQ — {comparaison.ei?.ppq?.delta_points ?? 'N/D'} pts</div>
                    <div className="text-2xl font-bold text-foreground">
                      {pourcentage(comparaison.ei?.ppq?.mission_a)} → {pourcentage(comparaison.ei?.ppq?.mission_b)}
                    </div>
                  </div>
                  <div className="rounded border border-border p-3">
                    <div className="text-xs text-foreground/60">PAC ayant progressé</div>
                    <div className="text-2xl font-bold text-foreground">{comparaison.pacs?.progresses ?? 0} / {comparaison.pacs?.total ?? 0}</div>
                    <div className="text-[11px] text-foreground/55">États datés reconstruits depuis les étapes atteintes</div>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold mb-2">Deltas EI par EC</h4>
                  <TableSimple colonnes={['EC', 'EI A', 'EI B', 'Delta (pts)', 'Reclassées', 'Dégradées', 'Améliorées']}>
                    {EC_CODES.map(ec => (
                      <tr key={ec}>
                        <td className={classesTable.td}>{ec}</td>
                        <td className={classesTable.td}>{pourcentage(comparaison.ei?.par_ec?.[ec]?.mission_a)}</td>
                        <td className={classesTable.td}>{pourcentage(comparaison.ei?.par_ec?.[ec]?.mission_b)}</td>
                        <td className={classesTable.td}>{comparaison.ei?.par_ec?.[ec]?.delta_points ?? 'N/D'}</td>
                        <td className={classesTable.td}>{comparaison.ec_synthese?.find((x: any) => x.ec_code === ec)?.reclasses ?? 0}</td>
                        <td className={classesTable.td}>{comparaison.ec_synthese?.find((x: any) => x.ec_code === ec)?.degradees ?? 0}</td>
                        <td className={classesTable.td}>{comparaison.ec_synthese?.find((x: any) => x.ec_code === ec)?.ameliorees ?? 0}</td>
                      </tr>
                    ))}
                  </TableSimple>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div>
                    <h4 className="text-sm font-semibold mb-2">PQ reclassées (sur le périmètre de B)</h4>
                    <TableSimple colonnes={['PQ', 'EC', 'Statut A', 'Statut B', 'Classement']}>
                      {(comparaison.reclassements ?? []).filter((r: any) => r.classement !== 'non_evaluee').slice(0, 120).map((r: any) => (
                        <tr key={r.pq_id}>
                          <td className={classesTable.td}>{r.code_canonique || r.pq_id}</td>
                          <td className={classesTable.td}>{r.ec_code}</td>
                          <td className={classesTable.td}>{r.statut_a || '—'}</td>
                          <td className={classesTable.td}>{r.statut_b || '—'}</td>
                          <td className={classesTable.td}><Badge variant={r.classement === 'amelioree' ? 'success' : r.classement === 'degradee' ? 'danger' : 'neutral'}>{r.classement}</Badge></td>
                        </tr>
                      ))}
                    </TableSimple>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <h4 className="text-sm font-semibold mb-2">Déficiences résolues ({comparaison.deficiences?.resolues?.length ?? 0})</h4>
                      <ul className="text-xs space-y-1 max-h-40 overflow-y-auto">
                        {(comparaison.deficiences?.resolues ?? []).map((d: any) => (
                          <li key={d.id}>{d.ec_code} — {d.libelle}</li>
                        ))}
                        {(comparaison.deficiences?.resolues ?? []).length === 0 && <li className="text-foreground/55">Aucune.</li>}
                      </ul>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold mb-2">Déficiences persistantes ({comparaison.deficiences?.persistantes?.length ?? 0})</h4>
                      <ul className="text-xs space-y-1 max-h-40 overflow-y-auto">
                        {(comparaison.deficiences?.persistantes ?? []).map((d: any) => (
                          <li key={d.id}>{d.ec_code} — {d.libelle}</li>
                        ))}
                        {(comparaison.deficiences?.persistantes ?? []).length === 0 && <li className="text-foreground/55">Aucune.</li>}
                      </ul>
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold mb-2">Nouvelles non-conformités ({comparaison.deficiences?.nouvelles?.length ?? 0})</h4>
                      <ul className="text-xs space-y-1 max-h-40 overflow-y-auto">
                        {(comparaison.deficiences?.nouvelles ?? []).map((d: any) => (
                          <li key={d.id}>{d.ec_code} — {d.libelle}</li>
                        ))}
                        {(comparaison.deficiences?.nouvelles ?? []).length === 0 && <li className="text-foreground/55">Aucune.</li>}
                      </ul>
                    </div>
                    {comparaison.ei_interne_indicatif && (
                      <div className="rounded border border-border p-2 text-xs">
                        <Badge variant="warning">Estimation interne AERORISQ — non officielle OACI</Badge>
                        <div className="mt-1">EI interne indicatif : {pourcentage(comparaison.ei_interne_indicatif.domaine?.valeur)}</div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  )
}

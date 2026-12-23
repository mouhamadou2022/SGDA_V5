'use client'

// components/modules/usoap-aga/EvaluationsEiEspace.tsx
// Espace 6 — Évaluations internes & EI : statuts internes validés par un
// humain, N/A motivé, historique, EI interne/EC/PPQ et snapshots séparés de
// l'EI officiel OACI.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES, EC_LIBELLES, FORMULE_EI_TEXTE, STATUTS_INTERNES, STATUTS_INTERNES_LIBELLES } from '@/lib/usoap/constantes'
import {
  appelApi,
  BadgeInterne,
  BadgeOfficiel,
  BlocErreur,
  BlocSucces,
  Champ,
  Chargement,
  classesInput,
  classesTextarea,
  envoyerJson,
  EspaceUsoapProps,
  formatDateHeure,
  pourcentage,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

export function EvaluationsEiEspace({ cycleId, cycle, estAdmin, onNaviguer }: EspaceUsoapProps) {
  const editionId = cycle?.edition_id || ''
  const [evaluations, setEvaluations] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [etatEi, setEtatEi] = useState<any>(null)
  const [snapshots, setSnapshots] = useState<any[]>([])
  const [historique, setHistorique] = useState<any[] | null>(null)
  const [evalSelection, setEvalSelection] = useState<string | null>(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [pqId, setPqId] = useState('')
  const [recherchePq, setRecherchePq] = useState('')
  const [statutInterne, setStatutInterne] = useState('satisfaisant')
  const [justification, setJustification] = useState('')
  const [synthese, setSynthese] = useState('')

  const charger = useCallback(async () => {
    if (!cycleId) { setChargement(false); return }
    setChargement(true)
    setErreur('')
    try {
      const [ev, p, ei, snap] = await Promise.all([
        appelApi<any>(`evaluations?cycle_id=${encodeURIComponent(cycleId)}`),
        editionId ? appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`) : Promise.resolve({ items: [] }),
        editionId ? appelApi<any>(`ei/etat?cycle_id=${encodeURIComponent(cycleId)}&edition_id=${encodeURIComponent(editionId)}`).catch(() => null) : Promise.resolve(null),
        editionId ? appelApi<any>(`ei/snapshots?cycle_id=${encodeURIComponent(cycleId)}&limite=100`).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      ])
      setEvaluations(ev?.items ?? [])
      const items = p?.items ?? []
      setPq(items)
      setPqId(prev => prev || (items[0]?.pq_id ?? ''))
      setEtatEi(ei)
      setSnapshots(snap?.items ?? [])
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, editionId])

  useEffect(() => { charger() }, [charger])

  const soumettre = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cycleId || !pqId) { setErreur('Cycle et PQ requis.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>('evaluations/soumettre', 'POST', {
        cycle_id: cycleId,
        pq_id: pqId,
        statut_interne: statutInterne,
        justification: justification || null,
        synthese: synthese || null,
      })
      setMessage('Évaluation soumise. Elle doit être validée par un humain pour alimenter l’EI interne.')
      setJustification(''); setSynthese('')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const valider = async (id: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`evaluations/${id}/valider`, 'POST', {})
      setMessage('Évaluation validée : l’EI interne a été recalculé et un snapshot a été enregistré.')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const reviser = async (id: string) => {
    const motif = typeof window !== 'undefined' ? window.prompt('Motif de la remise en cause :') : null
    if (!motif) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`evaluations/${id}/reviser`, 'POST', { motif })
      setMessage('Évaluation marquée « à réviser » (le dernier statut validé est conservé).')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const voirHistorique = async (id: string) => {
    setEvalSelection(id)
    setErreur('')
    try {
      const r = await appelApi<any>(`evaluations/${id}/historique`)
      setHistorique(r?.items ?? [])
    } catch (err) {
      setErreur((err as Error).message)
    }
  }

  if (!cycleId) return <Card variant="role"><Vide message="Aucun cycle sélectionné." /></Card>
  if (chargement && !etatEi) return <Chargement label="Chargement des évaluations et de l’EI…" />

  const officiel = etatEi?.officiel
  const interne = etatEi?.interne
  const pqParId = new Map(pq.map((p: any) => [p.pq_id, p]))
  const filtrePq = recherchePq.toLowerCase().trim()
  const pqProposees = pq.filter((p: any) => {
    if (p.pq_id === pqId) return true
    if (!filtrePq) return true
    return `${p.numero_affiche || ''} ${p.ec_code || ''} ${p.question_texte || ''}`.toLowerCase().includes(filtrePq)
  }).slice(0, filtrePq ? 80 : 30)

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="État de l’EI du cycle" subtitle={FORMULE_EI_TEXTE} variant="role">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-border p-3">
            <div className="mb-2"><BadgeOfficiel /></div>
            {officiel?.disponible ? (
              <div>
                <div className="text-3xl font-bold text-foreground">{pourcentage(officiel.domaine?.valeur)}</div>
                {(officiel.domaine?.details as any)?.agregat_officiel ? (
                  <div className="text-xs text-foreground/60 mt-1">
                    {(officiel.domaine?.details as any)?.reprise_historique
                      ? 'Reprise du dernier EI officiel OACI connu (ICVM 2024, volet AGA) dans le cycle courant — pas de détail par PQ 2024 dans le rapport source.'
                      : 'Volet AGA du rapport OACI multi-domaines (agrégat officiel) — pas de détail par PQ dans le rapport source.'}
                    {(officiel.domaine?.details as any)?.source_libelle ? ` Source : ${(officiel.domaine?.details as any).source_libelle}` : ''}
                  </div>
                ) : (
                  <div className="text-xs text-foreground/60 mt-1">
                    {officiel.domaine?.nb_satisfaisantes} / {officiel.domaine?.nb_applicables} applicables • couverture {pourcentage(officiel.domaine?.taux_couverture)}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-foreground/65">EI officiel non disponible : seuls des résultats officiels OACI validés le modifient.</p>
            )}
          </div>
          <div className="rounded-lg border border-border p-3">
            <div className="mb-2"><BadgeInterne /></div>
            <div className="text-3xl font-bold text-foreground">{pourcentage(interne?.domaine?.valeur)}</div>
            <div className="text-xs text-foreground/60 mt-1">
              {interne?.domaine?.nb_satisfaisantes ?? 0} / {interne?.domaine?.nb_applicables ?? 0} applicables • couverture {pourcentage(interne?.domaine?.taux_couverture)}
              {interne?.domaine && !interne.domaine.disponible ? ' • aucune évaluation validée' : ''}
            </div>
          </div>
        </div>
        <div className="mt-4">
          <TableSimple colonnes={['EC', 'EI officiel OACI', 'EI interne estimé', 'Couverture interne']} ariaLabel="EI par EC">
            {EC_CODES.map(ec => {
              const o = officiel?.par_ec?.[ec]
              const i = interne?.par_ec?.[ec]
              return (
                <tr key={ec}>
                  <td className={classesTable.td}><strong>{ec}</strong> — {EC_LIBELLES[ec]}</td>
                  <td className={classesTable.td}>{o?.disponible ? pourcentage(o.valeur) : 'N/D'}</td>
                  <td className={classesTable.td}>{pourcentage(i?.valeur)}</td>
                  <td className={classesTable.td}>{pourcentage(i?.taux_couverture)}</td>
                </tr>
              )
            })}
            <tr>
              <td className={classesTable.td}><strong>PPQ</strong> (PQ prioritaires)</td>
              <td className={classesTable.td}>{officiel?.ppq?.disponible ? pourcentage(officiel.ppq.valeur) : 'N/D'}</td>
              <td className={classesTable.td}>{pourcentage(interne?.ppq?.valeur)}</td>
              <td className={classesTable.td}>{pourcentage(interne?.ppq?.taux_couverture)}</td>
            </tr>
          </TableSimple>
        </div>
      </Card>

      <Card title="Soumettre une évaluation interne" subtitle="Position AERORISQ par PQ, indépendante du statut officiel OACI" variant="role">
        <form onSubmit={soumettre} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <Champ label="PQ *" aide={`${pqProposees.length} PQ affichée(s) sur ${pq.length} — filtrez par numéro, EC ou mot-clé.`}>
            <input className={classesInput} placeholder="Filtrer les PQ (ex. 8.151, EC-6, piste…)" value={recherchePq} onChange={e => setRecherchePq(e.target.value)} aria-label="Filtrer les PQ" />
            <select className={classesInput} value={pqId} onChange={e => setPqId(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {pqProposees.map((p: any) => <option key={p.pq_id} value={p.pq_id}>{p.numero_affiche} — {p.ec_code} — {texteCourt(p.question_texte, 70)}</option>)}
            </select>
          </Champ>
          <Champ label="Statut interne proposé *">
            <select className={classesInput} value={statutInterne} onChange={e => setStatutInterne(e.target.value)}>
              {STATUTS_INTERNES.map(s => <option key={s} value={s}>{STATUTS_INTERNES_LIBELLES[s]}</option>)}
            </select>
          </Champ>
          <div className="text-xs text-foreground/60">
            Un statut N/A exige une justification. La validation humaine est requise pour modifier l’EI interne.
          </div>
          <div className="md:col-span-3">
            <Champ label="Justification (obligatoire pour N/A)">
              <textarea className={classesTextarea} value={justification} onChange={e => setJustification(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-3">
            <Champ label="Synthèse / éléments de preuve">
              <textarea className={classesTextarea} value={synthese} onChange={e => setSynthese(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-3">
            <button type="submit" className="btn btn-primary" disabled={envoi || !pqId}>{envoi ? 'Soumission…' : 'Soumettre l’évaluation'}</button>
          </div>
        </form>
      </Card>

      <Card title="Évaluations internes du cycle" variant="role" badge={<Badge variant="neutral">{evaluations.length}</Badge>}>
        {chargement ? <Chargement /> : evaluations.length === 0 ? <Vide message="Aucune évaluation interne enregistrée." /> : (
          <TableSimple colonnes={['PQ', 'Statut proposé', 'Statut validé', 'État', 'Version', 'Actions']}>
            {evaluations.map((ev: any) => {
              const p = pqParId.get(ev.pq_id) as any
              return (
                <tr key={ev.id}>
                  <td className={classesTable.td}>
                    <strong>{p?.numero_affiche || ev.pq_id}</strong>
                    <div className="text-xs text-foreground/55">{p?.ec_code} {p?.ppq ? '• PPQ' : ''}</div>
                  </td>
                  <td className={classesTable.td}>{STATUTS_INTERNES_LIBELLES[ev.statut_interne as keyof typeof STATUTS_INTERNES_LIBELLES] || ev.statut_interne}</td>
                  <td className={classesTable.td}>
                    {ev.statut_interne_valide
                      ? <Badge variant={ev.statut_interne_valide === 'satisfaisant' ? 'success' : ev.statut_interne_valide === 'non_satisfaisant' ? 'danger' : 'neutral'}>{ev.statut_interne_valide}</Badge>
                      : <span className="text-foreground/50">—</span>}
                  </td>
                  <td className={classesTable.td}>
                    <Badge variant={ev.etat_cycle_vie === 'valide' ? 'success' : ev.a_reviser ? 'warning' : 'neutral'}>
                      {ev.a_reviser ? 'À réviser' : ev.etat_cycle_vie}
                    </Badge>
                    {ev.motif_a_reviser && <div className="text-[10px] text-foreground/55 mt-1">{ev.motif_a_reviser}</div>}
                  </td>
                  <td className={classesTable.td}>v{ev.version}</td>
                  <td className={classesTable.td}>
                    <div className="flex flex-wrap gap-1">
                      {estAdmin ? (
                        <>
                          <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => valider(ev.id)}>Valider</button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={envoi || !ev.statut_interne_valide} onClick={() => reviser(ev.id)}>À réviser</button>
                        </>
                      ) : (
                        <span className="text-[11px] text-warning font-medium">Validation admin requise</span>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => voirHistorique(ev.id)}>Historique</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNaviguer('contributions')}>Demander une correction</button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </TableSimple>
        )}
        {evalSelection && historique && (
          <div className="mt-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between mb-2">
              <h4 className="font-semibold text-sm">Historique de l’évaluation sélectionnée</h4>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setEvalSelection(null); setHistorique(null) }}>Fermer</button>
            </div>
            {historique.length === 0 ? <Vide message="Aucune entrée d’historique." /> : (
              <TableSimple colonnes={['Date', 'Action', 'Statut', 'État', 'Version', 'Commentaire']}>
                {historique.map((h: any, i: number) => (
                  <tr key={h.id || i}>
                    <td className={classesTable.td}>{formatDateHeure(h.created_at)}</td>
                    <td className={classesTable.td}>{h.action}</td>
                    <td className={classesTable.td}>{h.statut_interne}</td>
                    <td className={classesTable.td}>{h.etat_cycle_vie}</td>
                    <td className={classesTable.td}>v{h.version}</td>
                    <td className={classesTable.td}>{h.commentaire || '—'}</td>
                  </tr>
                ))}
              </TableSimple>
            )}
          </div>
        )}
      </Card>

      <Card title="Snapshots EI (historique append-only)" variant="role" badge={<Badge variant="neutral">{snapshots.length}</Badge>}>
        {snapshots.length === 0 ? <Vide message="Aucun snapshot enregistré pour ce cycle." /> : (
          <TableSimple colonnes={['Calculé le', 'Type', 'Portée', 'EC', 'PPQ', 'Valeur', 'Variation', 'Déclencheur']}>
            {snapshots.slice(-60).reverse().map((s: any) => (
              <tr key={s.id}>
                <td className={classesTable.td}>{formatDateHeure(s.calcule_le)}</td>
                <td className={classesTable.td}><Badge variant={s.type_ei === 'officiel' ? 'success' : 'warning'}>{s.type_ei}</Badge></td>
                <td className={classesTable.td}>{s.portee}{s.ppq_only ? ' (PPQ)' : ''}</td>
                <td className={classesTable.td}>{s.ec_code || '—'}</td>
                <td className={classesTable.td}>{s.ppq_only ? 'Oui' : 'Non'}</td>
                <td className={classesTable.td}>{pourcentage(s.valeur)}</td>
                <td className={classesTable.td}>{s.variation_points !== null && s.variation_points !== undefined ? `${s.variation_points > 0 ? '+' : ''}${s.variation_points} pts` : '—'}</td>
                <td className={classesTable.td}>{s.declencheur}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

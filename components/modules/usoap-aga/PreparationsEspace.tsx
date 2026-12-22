'use client'

// components/modules/usoap-aga/PreparationsEspace.tsx
// Espace 11 — Préparations de missions & simulateur OACI : périmètre explicite
// de PQ, tableau de bord interne transparent, simulations pédagogiques sourcées.
// Ces traitements n'alimentent jamais l'EI officiel ni la frise officielle.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  appelApi,
  BlocErreur,
  BlocSucces,
  Champ,
  Chargement,
  classesInput,
  classesTextarea,
  envoyerJson,
  EspaceUsoapProps,
  formatDate,
  formatDateHeure,
  pourcentage,
  SelecteurMultiplePq,
  TableSimple,
  classesTable,
  Vide,
} from './helpers'

export function PreparationsEspace({ cycleId, cycle }: EspaceUsoapProps) {
  const editionId = cycle?.edition_id || ''
  const [preparations, setPreparations] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [selectionId, setSelectionId] = useState('')
  const [bord, setBord] = useState<any>(null)
  const [simulations, setSimulations] = useState<any[]>([])
  const [derniereSimulation, setDerniereSimulation] = useState<any>(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [titre, setTitre] = useState('')
  const [typePreparation, setTypePreparation] = useState('full_scope_blanc')
  const [dateCible, setDateCible] = useState('')
  const [objectifs, setObjectifs] = useState('')
  const [pqSelection, setPqSelection] = useState<string[]>([])
  const [recherchePq, setRecherchePq] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const preps = await appelApi<any>('preparations')
      setPreparations(preps?.items ?? [])
      if (editionId) {
        const p = await appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`)
        setPq(p?.items ?? [])
      }
      if (!selectionId && (preps?.items ?? []).length > 0) setSelectionId(preps.items[0].id)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [editionId, selectionId])

  useEffect(() => { charger() }, [charger])

  const chargerBord = useCallback(async (id: string) => {
    if (!id) { setBord(null); setSimulations([]); return }
    setErreur('')
    try {
      const [b, s] = await Promise.all([
        appelApi<any>(`preparations/${id}/tableau-bord?enregistrer=true`),
        appelApi<any>(`preparations/${id}/simulations`),
      ])
      setBord(b)
      setSimulations(s?.items ?? [])
    } catch (e) {
      setErreur((e as Error).message)
    }
  }, [])

  useEffect(() => { if (selectionId) chargerBord(selectionId) }, [selectionId, chargerBord])

  const creer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!titre.trim()) { setErreur('Le titre est obligatoire.'); return }
    if (pqSelection.length === 0) { setErreur('Le périmètre est explicite : sélectionnez au moins une PQ.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('preparations', 'POST', {
        titre: titre.trim(),
        type_preparation: typePreparation,
        edition_id: editionId || null,
        cycle_cible_id: cycleId || null,
        date_cible: dateCible || null,
        objectifs: objectifs || null,
        pq_ids: pqSelection,
      })
      setMessage(`Préparation « ${r?.titre || titre} » créée avec ${pqSelection.length} PQ.`)
      setTitre(''); setDateCible(''); setObjectifs(''); setPqSelection([])
      await charger()
      if (r?.id) setSelectionId(r.id)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const simuler = async () => {
    if (!selectionId) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>(`preparations/${selectionId}/simuler`, 'POST', { modele: 'moteur_deterministe_sans_llm' })
      setDerniereSimulation(r)
      setMessage('Simulation pédagogique générée (non officielle OACI).')
      await chargerBord(selectionId)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const ind = bord?.indicateurs

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="Nouvelle préparation de mission" subtitle="Travaux internes AERORISQ — jamais comptés dans l’EI officiel ni dans la frise officielle" variant="role">
        <form onSubmit={creer} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div className="md:col-span-2">
            <Champ label="Titre *">
              <input className={classesInput} value={titre} onChange={e => setTitre(e.target.value)} required />
            </Champ>
          </div>
          <Champ label="Type">
            <select className={classesInput} value={typePreparation} onChange={e => setTypePreparation(e.target.value)}>
              <option value="full_scope_blanc">Full Scope blanc</option>
              <option value="icvm_blanche">ICVM blanche</option>
              <option value="revue_interne">Revue interne</option>
            </select>
          </Champ>
          <Champ label="Date cible">
            <input type="date" className={classesInput} value={dateCible} onChange={e => setDateCible(e.target.value)} />
          </Champ>
          <div className="md:col-span-4">
            <Champ label="Objectifs">
              <textarea className={classesTextarea} value={objectifs} onChange={e => setObjectifs(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-2">
            <Champ label={`Périmètre explicite — PQ sélectionnées (${pqSelection.length})`}>
              <input className={classesInput} placeholder="Filtrer les PQ…" value={recherchePq} onChange={e => setRecherchePq(e.target.value)} />
              <div className="mt-2">
                <SelecteurMultiplePq pq={pq} selection={pqSelection} onChange={setPqSelection} recherche={recherchePq} />
              </div>
            </Champ>
          </div>
          <div className="md:col-span-2 text-xs text-foreground/60">
            La sélection est explicite : aucune PQ n’est ajoutée automatiquement. Le tableau de bord et la simulation indiquent les lacunes de préparation à partir des évaluations validées et preuves réelles.
            <div className="mt-3">
              <button type="submit" className="btn btn-primary" disabled={envoi || pqSelection.length === 0}>{envoi ? 'Création…' : 'Créer la préparation'}</button>
            </div>
          </div>
        </form>
      </Card>

      <Card title="Préparations enregistrées" variant="role" badge={<Badge variant="neutral">{preparations.length}</Badge>}>
        {chargement ? <Chargement /> : preparations.length === 0 ? <Vide message="Aucune préparation enregistrée." /> : (
          <TableSimple colonnes={['Titre', 'Type', 'Statut', 'Date cible', 'Périmètre', 'Créée le', 'Action']}>
            {preparations.map((p: any) => (
              <tr key={p.id} className={selectionId === p.id ? 'bg-brand/5' : undefined}>
                <td className={classesTable.td}>{p.titre}</td>
                <td className={classesTable.td}>{p.type_preparation}</td>
                <td className={classesTable.td}><Badge variant="neutral">{p.statut}</Badge></td>
                <td className={classesTable.td}>{formatDate(p.date_cible)}</td>
                <td className={classesTable.td}>{p.perimetre?.nb_pq ?? p.perimetre?.pq_ids?.length ?? '—'} PQ</td>
                <td className={classesTable.td}>{formatDate(p.created_at)}</td>
                <td className={classesTable.td}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectionId(p.id)}>Ouvrir</button>
                </td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>

      {selectionId && bord && (
        <>
          <Card
            title={`Tableau de bord interne — ${bord.prep?.titre || ''}`}
            subtitle="Indicateur interne de préparation AERORISQ — non officiel OACI"
            variant="role"
            badge={<Badge variant="warning">Non officiel</Badge>}
          >
            {ind && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mb-4">
                {[
                  ['PQ du périmètre', ind.nb_pq],
                  ['Évaluations validées', ind.nb_evaluations_validees],
                  ['Satisfaisantes', ind.nb_satisfaisantes],
                  ['Non satisfaisantes', ind.nb_non_satisfaisantes],
                  ['N/A', ind.nb_na],
                  ['Applicables', ind.nb_applicables],
                  ['Couverture évaluations', pourcentage(ind.taux_couverture_evaluations)],
                  ['Taux de satisfaction interne', pourcentage(ind.taux_satisfaction_interne)],
                  ['Preuves validées', ind.preuves_validees],
                  ['Preuves non validées', ind.preuves_non_validees],
                  ['Rubriques couvertes', `${ind.rubriques_couvertes}/10`],
                  ['Alertes ouvertes', ind.alertes_ouvertes],
                ].map(([libelle, valeur]) => (
                  <div key={String(libelle)} className="rounded border border-border p-2">
                    <div className="text-[11px] uppercase text-foreground/55">{String(libelle)}</div>
                    <div className="text-lg font-bold text-foreground">{String(valeur ?? 0)}</div>
                  </div>
                ))}
              </div>
            )}
            <TableSimple colonnes={['PQ', 'EC', 'PPQ', 'Évaluation', 'Statut validé', 'Preuves validées', 'En attente', 'Rubriques couvertes']}>
              {(bord.par_pq ?? []).map((p: any) => (
                <tr key={p.pq_id}>
                  <td className={classesTable.td}>{p.numero_affiche || p.pq_id}</td>
                  <td className={classesTable.td}>{p.ec_code || '—'}</td>
                  <td className={classesTable.td}>{p.ppq ? 'Oui' : 'Non'}</td>
                  <td className={classesTable.td}>{p.etat_evaluation}</td>
                  <td className={classesTable.td}>{p.statut_interne_valide || '—'}</td>
                  <td className={classesTable.td}>{p.preuves_validees}</td>
                  <td className={classesTable.td}>{p.preuves_en_attente}</td>
                  <td className={classesTable.td}>{p.nb_rubriques_couvertes}/10</td>
                </tr>
              ))}
            </TableSimple>
            <div className="mt-4">
              <button type="button" className="btn btn-primary" disabled={envoi} onClick={simuler}>
                {envoi ? 'Simulation…' : 'Lancer le simulateur auditeur OACI (déterministe)'}
              </button>
            </div>
          </Card>

          {derniereSimulation && (
            <Card title="Résultat de la simulation pédagogique" subtitle={derniereSimulation.resultat?.etiquette || 'Simulation non officielle'} variant="level" levelColor="warning">
              <div className="space-y-2 text-sm">
                <div>Modèle : <strong>{derniereSimulation.resultat?.modele || derniereSimulation.modele || 'déterministe'}</strong></div>
                <div>Score interne indicatif : <strong>{pourcentage(derniereSimulation.resultat?.score_interne_indicatif)}</strong></div>
                <div>Constats : <strong>{(derniereSimulation.resultat?.constats ?? []).length}</strong></div>
                <ul className="space-y-2">
                  {(derniereSimulation.resultat?.constats ?? []).map((c: any, i: number) => (
                    <li key={c.pq_id || i} className="rounded border border-border p-2">
                      <div className="font-semibold">{c.reference} ({c.ec_code}) <Badge variant={c.priorite === 'haute' ? 'danger' : 'warning'}>{c.priorite}</Badge></div>
                      <ul className="list-disc list-inside text-xs text-foreground/75 mt-1">
                        {(c.constats ?? []).map((x: string, j: number) => <li key={j}>{x}</li>)}
                      </ul>
                    </li>
                  ))}
                </ul>
                {(derniereSimulation.resultat?.avertissements ?? []).length > 0 && (
                  <div className="text-xs text-foreground/60">{(derniereSimulation.resultat?.avertissements ?? []).join(' • ')}</div>
                )}
              </div>
            </Card>
          )}

          <Card title="Simulations enregistrées" variant="role" badge={<Badge variant="neutral">{simulations.length}</Badge>}>
            {simulations.length === 0 ? <Vide message="Aucune simulation pour cette préparation." /> : (
              <TableSimple colonnes={['Date', 'Type', 'Modèle', 'Constats', 'Score interne indicatif']}>
                {simulations.map((s: any) => (
                  <tr key={s.id}>
                    <td className={classesTable.td}>{formatDateHeure(s.created_at)}</td>
                    <td className={classesTable.td}>{s.type_simulation}</td>
                    <td className={classesTable.td}>{s.modele}</td>
                    <td className={classesTable.td}>{(s.resultat?.constats ?? []).length}</td>
                    <td className={classesTable.td}>{pourcentage(s.resultat?.score_interne_indicatif)}</td>
                  </tr>
                ))}
              </TableSimple>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

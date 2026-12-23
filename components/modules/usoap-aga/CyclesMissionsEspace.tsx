'use client'

// components/modules/usoap-aga/CyclesMissionsEspace.tsx
// Espace 7 — Cycles, missions officielles OACI (Full Scope / ICVM),
// résultats officiels par PQ (validation humaine) et déficiences.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { STATUTS_OFFICIELS, STATUTS_OFFICIELS_LIBELLES } from '@/lib/usoap/constantes'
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
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

export function CyclesMissionsEspace({ cycleId, cycle, cycles, estAdmin, onCycleChange, rafraichirCycles }: EspaceUsoapProps) {
  const editionId = cycle?.edition_id || ''
  const [editions, setEditions] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [missions, setMissions] = useState<any[]>([])
  const [resultats, setResultats] = useState<any[]>([])
  const [deficiences, setDeficiences] = useState<any[]>([])
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  // Création de cycle
  const [codeCycle, setCodeCycle] = useState('')
  const [libelleCycle, setLibelleCycle] = useState('')
  const [editionCycle, setEditionCycle] = useState('')
  const [dateOuverture, setDateOuverture] = useState('')

  // Création de mission
  const [typeMission, setTypeMission] = useState('icvm')
  const [titreMission, setTitreMission] = useState('')
  const [codeOaci, setCodeOaci] = useState('')
  const [dateDebut, setDateDebut] = useState('')
  const [dateFin, setDateFin] = useState('')
  const [dateConfirmation, setDateConfirmation] = useState('')
  const [referenceOaci, setReferenceOaci] = useState('')
  const [perimetreType, setPerimetreType] = useState('partiel')
  const [statutMission, setStatutMission] = useState('confirmee_oaci')
  const [observations, setObservations] = useState('')

  // Résultat officiel
  const [missionResultat, setMissionResultat] = useState('')
  const [pqResultat, setPqResultat] = useState('')
  const [statutOfficiel, setStatutOfficiel] = useState('satisfaisant')
  const [dateResultat, setDateResultat] = useState('')
  const [refResultat, setRefResultat] = useState('')
  const [observationResultat, setObservationResultat] = useState('')

  // Déficience
  const [pqDeficience, setPqDeficience] = useState('')
  const [libelleDeficience, setLibelleDeficience] = useState('')
  const [descriptionDeficience, setDescriptionDeficience] = useState('')
  const [codeOfficielDeficience, setCodeOfficielDeficience] = useState('')
  const [refDeficience, setRefDeficience] = useState('')
  const [dateIdentification, setDateIdentification] = useState('')
  const [missionOrigine, setMissionOrigine] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const ed = await appelApi<any>('referentiel/editions')
      const itemsEd = ed?.items ?? []
      setEditions(itemsEd)
      const active = itemsEd.find((e: any) => e.statut === 'active') || itemsEd[0]
      setEditionCycle(prev => prev || active?.id || '')
      if (cycleId) {
        const [m, r, d, p] = await Promise.all([
          appelApi<any>(`cycles/${cycleId}/missions`),
          appelApi<any>(`resultats-officiels?cycle_id=${encodeURIComponent(cycleId)}`),
          appelApi<any>(`deficiences?cycle_id=${encodeURIComponent(cycleId)}`),
          editionId ? appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`) : Promise.resolve({ items: [] }),
        ])
        const listeMissions = m?.items ?? []
        setMissions(listeMissions)
        setResultats(r?.items ?? [])
        setDeficiences(d?.items ?? [])
        const itemsPq = p?.items ?? []
        setPq(itemsPq)
        setMissionResultat(prev => prev || (listeMissions[0]?.id ?? ''))
        setMissionOrigine(prev => prev || (listeMissions[0]?.id ?? ''))
        setPqResultat(prev => prev || (itemsPq[0]?.pq_id ?? ''))
        setPqDeficience(prev => prev || (itemsPq[0]?.pq_id ?? ''))
      } else {
        setMissions([]); setResultats([]); setDeficiences([]); setPq([])
      }
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, editionId])

  useEffect(() => { charger() }, [charger])

  const creerCycle = async (e: React.FormEvent) => {
    e.preventDefault()
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('cycles', 'POST', {
        code: codeCycle.trim(),
        libelle: libelleCycle.trim(),
        edition_id: editionCycle || null,
        date_ouverture: dateOuverture || null,
      })
      setMessage(`Cycle ${r?.code || codeCycle} créé.`)
      setCodeCycle(''); setLibelleCycle(''); setDateOuverture('')
      await rafraichirCycles?.()
      if (r?.id) onCycleChange(r.id)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const cloturerCycle = async () => {
    if (!cycleId) return
    const motif = typeof window !== 'undefined' ? window.prompt('Motif de clôture du cycle :') : null
    if (motif === null) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`cycles/${cycleId}/cloturer`, 'POST', { motif: motif || null })
      setMessage('Cycle clôturé. Un nouveau Full Scope pourra ouvrir un nouveau cycle.')
      await rafraichirCycles?.()
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const creerMission = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cycleId) { setErreur('Sélectionnez un cycle.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>(`cycles/${cycleId}/missions`, 'POST', {
        type_mission: typeMission,
        titre: titreMission.trim(),
        code_oaci: codeOaci || null,
        date_debut: dateDebut || null,
        date_fin: dateFin || null,
        date_confirmation_oaci: dateConfirmation || null,
        reference_oaci: referenceOaci || null,
        perimetre_type: perimetreType,
        statut: statutMission,
        observations: observations || null,
      })
      setMessage(`Mission « ${r?.titre || titreMission} » enregistrée.`)
      setTitreMission(''); setCodeOaci(''); setDateDebut(''); setDateFin(''); setDateConfirmation(''); setReferenceOaci(''); setObservations('')
      await charger()
      await rafraichirCycles?.()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const actionMission = async (id: string, action: 'confirmer' | 'realiser') => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      if (action === 'confirmer') {
        await envoyerJson<any>(`missions/${id}/confirmer`, 'POST', { date_confirmation: dateConfirmation || null })
        setMessage('Mission confirmée OACI (elle apparaît désormais dans la frise officielle).')
      } else {
        await envoyerJson<any>(`missions/${id}/realiser`, 'POST', { date_fin: dateFin || null, reference_oaci: referenceOaci || null })
        setMessage('Mission marquée réalisée.')
      }
      await charger()
      await rafraichirCycles?.()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const enregistrerResultat = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!missionResultat || !pqResultat) { setErreur('Sélectionnez une mission et une PQ.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`missions/${missionResultat}/resultats-officiels`, 'POST', {
        mission_id: missionResultat,
        pq_id: pqResultat,
        statut_officiel: statutOfficiel,
        date_resultat: dateResultat || null,
        reference_oaci: refResultat || null,
        observation: observationResultat || null,
      })
      setMessage('Résultat officiel saisi. Il ne modifie l’EI officiel qu’après validation humaine.')
      setObservationResultat('')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const validerResultat = async (id: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`resultats-officiels/${id}/valider`, 'POST', {})
      setMessage('Résultat officiel validé : snapshot EI officiel recalculé.')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const creerDeficience = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cycleId || !pqDeficience) { setErreur('Cycle et PQ requis.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>('deficiences', 'POST', {
        cycle_id: cycleId,
        mission_origine_id: missionOrigine || null,
        pq_id: pqDeficience,
        libelle: libelleDeficience.trim(),
        description: descriptionDeficience || null,
        code_officiel: codeOfficielDeficience || null,
        reference_oaci: refDeficience || null,
        date_identification: dateIdentification || null,
      })
      setMessage('Déficience enregistrée.')
      setLibelleDeficience(''); setDescriptionDeficience(''); setCodeOfficielDeficience(''); setRefDeficience(''); setDateIdentification('')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const majDeficience = async (id: string, statut: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`deficiences/${id}`, 'PATCH', { statut_officiel: statut })
      setMessage('Statut officiel de la déficience mis à jour.')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const pqParId = new Map(pq.map((p: any) => [p.pq_id, p]))
  const missionParId = new Map(missions.map((m: any) => [m.id, m]))

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="Cycles USOAP CMA" variant="role" badge={<Badge variant="neutral">{cycles.length}</Badge>}>
        <TableSimple colonnes={['Code', 'Libellé', 'Édition', 'Statut', 'Ouverture', 'Clôture', 'ICVM', 'Actions']}>
          {cycles.map((c: any) => (
            <tr key={c.id} className={c.id === cycleId ? 'bg-brand/5' : undefined}>
              <td className={classesTable.td}>
                <button type="button" className="font-semibold text-brand underline" onClick={() => onCycleChange(c.id)}>{c.code}</button>
              </td>
              <td className={classesTable.td}>{c.libelle}</td>
              <td className={classesTable.td}>{c.code_edition || '—'} {c.revision ? `(${c.revision})` : ''}</td>
              <td className={classesTable.td}><Badge variant={c.statut === 'en_cours' ? 'success' : 'neutral'}>{c.statut}</Badge></td>
              <td className={classesTable.td}>{formatDate(c.date_ouverture)}</td>
              <td className={classesTable.td}>{formatDate(c.date_cloture)}</td>
              <td className={classesTable.td}>{c.nb_icvm_realisees ?? 0}</td>
              <td className={classesTable.td}>
                {c.id === cycleId && c.statut === 'en_cours' && estAdmin && (
                  <button type="button" className="btn btn-danger btn-sm" disabled={envoi} onClick={cloturerCycle}>Clôturer</button>
                )}
              </td>
            </tr>
          ))}
        </TableSimple>
        {estAdmin && (
        <details className="mt-4 border-t border-border pt-4">
          <summary className="cursor-pointer text-sm font-medium text-brand">Créer un nouveau cycle</summary>
          <form onSubmit={creerCycle} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Code du cycle *">
            <input className={classesInput} value={codeCycle} onChange={e => setCodeCycle(e.target.value)} placeholder="USOAP-AGA-2026" required />
          </Champ>
          <Champ label="Libellé *">
            <input className={classesInput} value={libelleCycle} onChange={e => setLibelleCycle(e.target.value)} placeholder="Cycle USOAP CMA AGA 2026" required />
          </Champ>
          <Champ label="Édition du référentiel">
            <select className={classesInput} value={editionCycle} onChange={e => setEditionCycle(e.target.value)}>
              <option value="">Édition active par défaut</option>
              {editions.map((e: any) => <option key={e.id} value={e.id}>{e.code_edition} — {e.revision || ''} ({e.statut})</option>)}
            </select>
          </Champ>
          <div className="flex items-end gap-2">
            <Champ label="Ouverture">
              <input type="date" className={classesInput} value={dateOuverture} onChange={e => setDateOuverture(e.target.value)} />
            </Champ>
            <button type="submit" className="btn btn-primary" disabled={envoi}>Créer le cycle</button>
          </div>
          </form>
        </details>
        )}
      </Card>

      {cycleId && (
        <>
          <Card title="Missions officielles OACI (Full Scope & ICVM)" subtitle="Une mission future n’apparaît dans la frise que si elle est confirmée par l’OACI" variant="role">
            {chargement ? <Chargement /> : (
              <TableSimple colonnes={['Ordre', 'Type', 'Titre', 'Statut', 'Dates', 'Confirmation OACI', 'Référence', 'Périmètre', 'Actions']}>
                {missions.map((m: any) => (
                  <tr key={m.id}>
                    <td className={classesTable.td}>{m.ordre_sequence}</td>
                    <td className={classesTable.td}><Badge variant={m.type_mission === 'full_scope' ? 'primary' : 'neutral'}>{m.type_mission}</Badge></td>
                    <td className={classesTable.td}>
                      <div className="font-medium">{m.titre}</div>
                      <div className="text-xs text-foreground/55">{m.code_oaci || '—'}</div>
                    </td>
                    <td className={classesTable.td}><Badge variant={m.statut === 'realisee' ? 'success' : m.statut === 'confirmee_oaci' ? 'warning' : 'neutral'}>{m.statut}</Badge></td>
                    <td className={classesTable.td}>{formatDate(m.date_debut)} → {formatDate(m.date_fin)}</td>
                    <td className={classesTable.td}>{formatDate(m.date_confirmation_oaci)}</td>
                    <td className={classesTable.td}>{m.reference_oaci || '—'}</td>
                    <td className={classesTable.td}>{m.perimetre_type} {m.nb_pq_perimetre ? `(${m.nb_pq_perimetre} PQ)` : ''}</td>
                    <td className={classesTable.td}>
                      <div className="flex flex-wrap gap-1">
                        {m.statut === 'confirmee_oaci' && (
                          <>
                            <button type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={() => actionMission(m.id, 'confirmer')}>Confirmer</button>
                            <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => actionMission(m.id, 'realiser')}>Réalisée</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </TableSimple>
            )}
            {estAdmin && (
            <details className="mt-4 border-t border-border pt-4">
              <summary className="cursor-pointer text-sm font-medium text-brand">Ajouter une mission officielle OACI</summary>
              <form onSubmit={creerMission} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <Champ label="Type *">
                <select className={classesInput} value={typeMission} onChange={e => setTypeMission(e.target.value)}>
                  <option value="icvm">ICVM</option>
                  <option value="full_scope">Full Scope</option>
                </select>
              </Champ>
              <Champ label="Titre *">
                <input className={classesInput} value={titreMission} onChange={e => setTitreMission(e.target.value)} required />
              </Champ>
              <Champ label="Code OACI">
                <input className={classesInput} value={codeOaci} onChange={e => setCodeOaci(e.target.value)} />
              </Champ>
              <Champ label="Statut">
                <select className={classesInput} value={statutMission} onChange={e => setStatutMission(e.target.value)}>
                  <option value="confirmee_oaci">Confirmée OACI</option>
                  <option value="realisee">Réalisée</option>
                </select>
              </Champ>
              <Champ label="Date début">
                <input type="date" className={classesInput} value={dateDebut} onChange={e => setDateDebut(e.target.value)} />
              </Champ>
              <Champ label="Date fin">
                <input type="date" className={classesInput} value={dateFin} onChange={e => setDateFin(e.target.value)} />
              </Champ>
              <Champ label="Date confirmation OACI">
                <input type="date" className={classesInput} value={dateConfirmation} onChange={e => setDateConfirmation(e.target.value)} />
              </Champ>
              <Champ label="Référence OACI">
                <input className={classesInput} value={referenceOaci} onChange={e => setReferenceOaci(e.target.value)} />
              </Champ>
              <Champ label="Périmètre">
                <select className={classesInput} value={perimetreType} onChange={e => setPerimetreType(e.target.value)}>
                  <option value="complet">Complet</option>
                  <option value="partiel">Partiel</option>
                  <option value="cible">Ciblé</option>
                </select>
              </Champ>
              <div className="md:col-span-2">
                <Champ label="Observations">
                  <input className={classesInput} value={observations} onChange={e => setObservations(e.target.value)} />
                </Champ>
              </div>
              <div className="flex items-end">
                <button type="submit" className="btn btn-primary" disabled={envoi || !titreMission.trim()}>Ajouter la mission</button>
              </div>
              </form>
            </details>
            )}
          </Card>

          <Card title="Résultats officiels OACI par PQ" subtitle="Seule la validation humaine d’un résultat officiel modifie l’EI officiel" variant="role">
            {resultats.length === 0 ? <Vide message="Aucun résultat officiel enregistré." /> : (
              <TableSimple colonnes={['Mission', 'PQ', 'Statut officiel', 'Enregistrement', 'Date', 'Référence', 'Actions']}>
                {resultats.map((r: any) => {
                  const p = pqParId.get(r.pq_id) as any
                  const m = missionParId.get(r.mission_id) as any
                  return (
                    <tr key={r.id}>
                      <td className={classesTable.td}>{m?.titre || r.mission_id}</td>
                      <td className={classesTable.td}><strong>{p?.numero_affiche || r.pq_id}</strong> <span className="text-xs text-foreground/55">{p?.ec_code}</span></td>
                      <td className={classesTable.td}><Badge variant={r.statut_officiel === 'satisfaisant' ? 'success' : r.statut_officiel === 'non_satisfaisant' ? 'danger' : 'neutral'}>{r.statut_officiel}</Badge></td>
                      <td className={classesTable.td}><Badge variant={r.statut_enregistrement === 'valide' ? 'success' : 'warning'}>{r.statut_enregistrement}</Badge></td>
                      <td className={classesTable.td}>{formatDate(r.date_resultat)}</td>
                      <td className={classesTable.td}>{r.reference_oaci || '—'}</td>
                      <td className={classesTable.td}>
                        {r.statut_enregistrement !== 'valide' && r.actif && (
                          estAdmin
                            ? <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => validerResultat(r.id)}>Valider</button>
                            : <span className="text-[11px] text-warning font-medium">Validation admin requise</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </TableSimple>
            )}
            <details className="mt-4 border-t border-border pt-4">
              <summary className="cursor-pointer text-sm font-medium text-brand">Saisir un résultat officiel OACI</summary>
              <form onSubmit={enregistrerResultat} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <Champ label="Mission *">
                <select className={classesInput} value={missionResultat} onChange={e => setMissionResultat(e.target.value)}>
                  <option value="">— Sélectionner —</option>
                  {missions.map((m: any) => <option key={m.id} value={m.id}>{m.titre}</option>)}
                </select>
              </Champ>
              <Champ label="PQ *">
                <select className={classesInput} value={pqResultat} onChange={e => setPqResultat(e.target.value)}>
                  <option value="">— Sélectionner —</option>
                  {pq.map((p: any) => <option key={p.pq_id} value={p.pq_id}>{p.numero_affiche} — {p.ec_code}</option>)}
                </select>
              </Champ>
              <Champ label="Statut officiel OACI *">
                <select className={classesInput} value={statutOfficiel} onChange={e => setStatutOfficiel(e.target.value)}>
                  {STATUTS_OFFICIELS.map(s => <option key={s} value={s}>{STATUTS_OFFICIELS_LIBELLES[s]}</option>)}
                </select>
              </Champ>
              <Champ label="Date du résultat">
                <input type="date" className={classesInput} value={dateResultat} onChange={e => setDateResultat(e.target.value)} />
              </Champ>
              <Champ label="Référence OACI">
                <input className={classesInput} value={refResultat} onChange={e => setRefResultat(e.target.value)} />
              </Champ>
              <div className="md:col-span-2">
                <Champ label="Observation">
                  <input className={classesInput} value={observationResultat} onChange={e => setObservationResultat(e.target.value)} />
                </Champ>
              </div>
              <div className="flex items-end">
                <button type="submit" className="btn btn-primary" disabled={envoi || !missionResultat || !pqResultat}>Enregistrer</button>
              </div>
              </form>
            </details>
          </Card>

          <Card title="Déficiences" variant="role" badge={<Badge variant="neutral">{deficiences.length}</Badge>}>
            {deficiences.length === 0 ? <Vide message="Aucune déficience enregistrée." /> : (
              <TableSimple colonnes={['PQ', 'EC', 'Libellé', 'Interne', 'Officiel OACI', 'Identification', 'Statut officiel']}>
                {deficiences.map((d: any) => (
                  <tr key={d.id}>
                    <td className={classesTable.td}>{pqParId.get(d.pq_id)?.numero_affiche || d.pq_id}</td>
                    <td className={classesTable.td}>{d.ec_code}</td>
                    <td className={`${classesTable.td} max-w-[420px]`} title={d.libelle}>
                      <div className="font-medium">{texteCourt(d.libelle, 180)}</div>
                      {d.description && <div className="text-xs text-foreground/60 mt-1">{texteCourt(d.description, 160)}</div>}
                    </td>
                    <td className={classesTable.td}>{d.statut_interne}</td>
                    <td className={classesTable.td}>{d.statut_officiel}</td>
                    <td className={classesTable.td}>{formatDate(d.date_identification)}</td>
                    <td className={classesTable.td}>
                      {estAdmin ? (
                        <select
                          className={classesInput}
                          value={d.statut_officiel}
                          disabled={envoi}
                          onChange={e => majDeficience(d.id, e.target.value)}
                        >
                          <option value="ouverte">Ouverte</option>
                          <option value="resolue_oaci">Résolue OACI</option>
                        </select>
                      ) : (
                        <Badge variant={d.statut_officiel === 'resolue_oaci' ? 'success' : 'warning'}>{d.statut_officiel}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </TableSimple>
            )}
            <details className="mt-4 border-t border-border pt-4">
              <summary className="cursor-pointer text-sm font-medium text-brand">Ajouter une déficience</summary>
              <form onSubmit={creerDeficience} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <Champ label="PQ *">
                <select className={classesInput} value={pqDeficience} onChange={e => setPqDeficience(e.target.value)}>
                  <option value="">— Sélectionner —</option>
                  {pq.map((p: any) => <option key={p.pq_id} value={p.pq_id}>{p.numero_affiche} — {p.ec_code}</option>)}
                </select>
              </Champ>
              <Champ label="Mission d’origine">
                <select className={classesInput} value={missionOrigine} onChange={e => setMissionOrigine(e.target.value)}>
                  <option value="">— Aucune —</option>
                  {missions.map((m: any) => <option key={m.id} value={m.id}>{m.titre}</option>)}
                </select>
              </Champ>
              <Champ label="Code officiel">
                <input className={classesInput} value={codeOfficielDeficience} onChange={e => setCodeOfficielDeficience(e.target.value)} />
              </Champ>
              <Champ label="Date d’identification">
                <input type="date" className={classesInput} value={dateIdentification} onChange={e => setDateIdentification(e.target.value)} />
              </Champ>
              <div className="md:col-span-2">
                <Champ label="Libellé *">
                  <input className={classesInput} value={libelleDeficience} onChange={e => setLibelleDeficience(e.target.value)} required />
                </Champ>
              </div>
              <Champ label="Référence OACI">
                <input className={classesInput} value={refDeficience} onChange={e => setRefDeficience(e.target.value)} />
              </Champ>
              <div className="md:col-span-3">
                <Champ label="Description">
                  <textarea className={classesTextarea} value={descriptionDeficience} onChange={e => setDescriptionDeficience(e.target.value)} />
                </Champ>
              </div>
              <div className="flex items-end">
                <button type="submit" className="btn btn-primary" disabled={envoi || !libelleDeficience.trim() || !pqDeficience}>Ajouter la déficience</button>
              </div>
              </form>
            </details>
          </Card>
        </>
      )}
    </div>
  )
}

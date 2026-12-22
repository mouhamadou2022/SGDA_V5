'use client'

// components/modules/usoap-aga/PreuvesEspace.tsx
// Espace 5 — Dossiers de preuves par PQ : matrice des 10 rubriques, preuves
// localisées, validation humaine, réutilisation multi-PQ.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { NATURES_PREUVE, PERTINENCES_PREUVE } from '@/lib/usoap/constantes'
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
import { ImportPreuvesAdmin } from './ImportPreuvesAdmin'

export function PreuvesEspace({ cycle, cycleId, estAdmin, onNaviguer }: EspaceUsoapProps) {
  const [preuves, setPreuves] = useState<any[]>([])
  const [rubriques, setRubriques] = useState<any[]>([])
  const [documents, setDocuments] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [pqSelection, setPqSelection] = useState('')
  const [dossier, setDossier] = useState<any>(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [documentId, setDocumentId] = useState('')
  const [extrait, setExtrait] = useState('')
  const [localisation, setLocalisation] = useState('')
  const [datePreuve, setDatePreuve] = useState('')
  const [nature, setNature] = useState('documentaire')
  const [pertinence, setPertinence] = useState('directe')
  const [formPqId, setFormPqId] = useState('')
  const [rubriqueId, setRubriqueId] = useState('')
  const [role, setRole] = useState('preuve_principale')
  const [commentaire, setCommentaire] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const editionId = cycle?.edition_id || ''
      const [pr, ru, docs] = await Promise.all([
        appelApi<any>('preuves'),
        appelApi<any>('preuves/rubriques'),
        appelApi<any>('documents'),
      ])
      setPreuves(pr?.items ?? [])
      setRubriques(ru?.items ?? [])
      setDocuments(docs?.items ?? [])
      const docsItems = docs?.items ?? []
      setDocumentId(prev => prev || docsItems[0]?.id || '')
      const rubriquesItems = ru?.items ?? []
      setRubriqueId(prev => prev || rubriquesItems[0]?.id || '')
      if (editionId) {
        const p = await appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`)
        const items = p?.items ?? []
        setPq(items)
        setFormPqId(prev => prev || items[0]?.pq_id || '')
      }
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycle])

  useEffect(() => { charger() }, [charger])

  const chargerDossier = useCallback(async (pqId: string) => {
    if (!pqId) { setDossier(null); return }
    setErreur('')
    try {
      const editionId = cycle?.edition_id || ''
      const d = await appelApi<any>(`preuves/dossier/${pqId}${editionId ? `?edition_id=${encodeURIComponent(editionId)}` : ''}`)
      setDossier(d)
    } catch (e) {
      setErreur((e as Error).message)
    }
  }, [cycle])

  useEffect(() => { if (pqSelection) chargerDossier(pqSelection) }, [pqSelection, chargerDossier])

  const creer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!documentId) { setErreur('Sélectionnez un document source.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>('preuves', 'POST', {
        document_id: documentId,
        extrait_texte: extrait || null,
        localisation_texte: localisation || null,
        date_preuve: datePreuve || null,
        nature,
        pertinence,
        pq_id: formPqId || null,
        rubrique_id: rubriqueId || null,
        role,
        commentaire: commentaire || null,
      })
      setMessage('Preuve créée et liée.' + (formPqId ? ' Elle est en brouillon : validez-la pour la rendre probante.' : ''))
      setExtrait(''); setLocalisation(''); setCommentaire('')
      await charger()
      if (pqSelection) await chargerDossier(pqSelection)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const validerPreuve = async (preuveId: string, decision: 'validee' | 'rejetee') => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`preuves/${preuveId}/valider`, 'POST', { decision })
      setMessage(`Preuve ${decision === 'validee' ? 'validée' : 'rejetée'}.`)
      await charger()
      if (pqSelection) await chargerDossier(pqSelection)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const retirerLien = async (lienId: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`preuves/liens/${lienId}`, 'DELETE', {})
      setMessage('Lien retiré (le lien est marqué retiré, la preuve et le document restent conservés).')
      await charger()
      if (pqSelection) await chargerDossier(pqSelection)
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const couverture = dossier?.couverture
  const rubriquesDossier = dossier?.rubriques ?? []

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      {estAdmin && <ImportPreuvesAdmin cycle={cycle} onImporte={charger} />}

      <Card title="Créer une preuve localisée" subtitle="Une preuve est réutilisable sur plusieurs PQ sans copier le document source" variant="role">
        <form onSubmit={creer} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <Champ label="Document source *">
            <select className={classesInput} value={documentId} onChange={e => setDocumentId(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {documents.map((d: any) => <option key={d.id} value={d.id}>{d.titre}</option>)}
            </select>
          </Champ>
          <Champ label="PQ à lier">
            <select className={classesInput} value={formPqId} onChange={e => setFormPqId(e.target.value)}>
              <option value="">— Aucune pour l’instant —</option>
              {pq.map((p: any) => <option key={p.pq_id} value={p.pq_id}>{p.numero_affiche} — {texteCourt(p.question_texte, 70)}</option>)}
            </select>
          </Champ>
          <Champ label="Rubrique (parmi les 10)">
            <select className={classesInput} value={rubriqueId} onChange={e => setRubriqueId(e.target.value)}>
              {rubriques.map((r: any) => <option key={r.id} value={r.id}>{r.code} — {r.libelle}</option>)}
            </select>
          </Champ>
          <Champ label="Localisation (page, section, §)">
            <input className={classesInput} value={localisation} onChange={e => setLocalisation(e.target.value)} placeholder="ex. p. 12, § 4.2" />
          </Champ>
          <Champ label="Nature">
            <select className={classesInput} value={nature} onChange={e => setNature(e.target.value)}>
              {NATURES_PREUVE.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </Champ>
          <Champ label="Pertinence">
            <select className={classesInput} value={pertinence} onChange={e => setPertinence(e.target.value)}>
              {PERTINENCES_PREUVE.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </Champ>
          <Champ label="Date de la preuve">
            <input type="date" className={classesInput} value={datePreuve} onChange={e => setDatePreuve(e.target.value)} />
          </Champ>
          <Champ label="Rôle">
            <select className={classesInput} value={role} onChange={e => setRole(e.target.value)}>
              <option value="preuve_principale">Preuve principale</option>
              <option value="preuve_complementaire">Preuve complémentaire</option>
            </select>
          </Champ>
          <div />
          <div className="md:col-span-3">
            <Champ label="Extrait / citation">
              <textarea className={classesTextarea} value={extrait} onChange={e => setExtrait(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-3">
            <Champ label="Commentaire de lien">
              <input className={classesInput} value={commentaire} onChange={e => setCommentaire(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-3">
            <button type="submit" className="btn btn-primary" disabled={envoi || !documentId}>{envoi ? 'Création…' : 'Créer la preuve'}</button>
          </div>
        </form>
      </Card>

      <Card title="Dossier de preuves par PQ (matrice des 10 rubriques)" variant="role">
        <div className="flex flex-wrap gap-2 items-end mb-3" id="usoap-preuves-pq-anchor">
          <div className="flex-1 min-w-[280px]">
            <Champ label="PQ">
              <select className={classesInput} value={pqSelection} onChange={e => setPqSelection(e.target.value)}>
                <option value="">— Choisir une PQ —</option>
                {pq.map((p: any) => <option key={p.pq_id} value={p.pq_id}>{p.numero_affiche} — {p.ec_code} — {texteCourt(p.question_texte, 70)}</option>)}
              </select>
            </Champ>
          </div>
        </div>
        {!pqSelection ? <Vide message="Sélectionnez une PQ pour afficher son dossier de preuves." /> : !dossier ? <Chargement /> : (
          <div className="space-y-4">
            {dossier.pq?.version && (
              <div className="rounded-lg border border-border p-3 text-sm">
                <div className="font-semibold text-foreground">PQ {dossier.pq.version.numero_affiche} — {dossier.pq.version.ec_code} {dossier.pq.version.ppq ? '(PPQ)' : ''}</div>
                <p className="mt-1 text-foreground/80 whitespace-pre-wrap">{dossier.pq.version.question_texte}</p>
              </div>
            )}
            {couverture && (
              <div className="flex flex-wrap gap-3 text-sm">
                <Badge variant="primary">Couverture : {couverture.rubriques_couvertes}/{couverture.total_rubriques} rubriques ({couverture.taux ?? 'N/D'} %)</Badge>
                <Badge variant="success">Preuves validées : {couverture.preuves_validees}</Badge>
                <Badge variant="warning">En attente : {couverture.preuves_en_attente}</Badge>
              </div>
            )}
            <TableSimple colonnes={['Rubrique', 'Preuves liées', 'Statut']} ariaLabel="Matrice des 10 rubriques">
              {rubriquesDossier.map((r: any) => (
                <tr key={r.id}>
                  <td className={classesTable.td}>
                    <strong>{r.code}</strong> — {r.libelle}
                  </td>
                  <td className={classesTable.td}>
                    {(r.preuves ?? []).length === 0 ? <span className="text-foreground/50">Aucune preuve</span> : (
                      <ul className="space-y-1">
                        {(r.preuves ?? []).map((p: any) => (
                          <li key={p.lien_id || p.id} className="text-xs">
                            <span className="font-medium">{p.document?.titre || 'Document'}</span>
                            {p.localisation_texte ? ` — ${p.localisation_texte}` : ''}
                            {' '}<Badge variant={p.etat_validation === 'validee' ? 'success' : p.etat_validation === 'rejetee' ? 'danger' : 'warning'}>{p.etat_validation}</Badge>
                            {p.role ? <span className="text-foreground/50"> ({p.role})</span> : null}
                            {p.extrait_texte && <div className="text-foreground/65 mt-1">{texteCourt(p.extrait_texte, 160)}</div>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className={classesTable.td}>
                    <div className="text-xs">{r.nb_preuves_validees} validée(s) / {r.nb_preuves} liée(s)</div>
                  </td>
                </tr>
              ))}
            </TableSimple>
            <div>
              <h4 className="font-semibold text-sm mb-2">Actions sur les preuves du dossier</h4>
              <div className="space-y-2">
                {(dossier.rubriques ?? []).flatMap((r: any) => r.preuves ?? []).map((p: any) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2 text-sm">
                    <span>{p.document?.titre || 'Document'} — {texteCourt(p.extrait_texte, 120)} ({p.etat_validation})</span>
                    <div className="flex gap-1">
                      {estAdmin ? (
                        <>
                          <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => validerPreuve(p.id, 'validee')}>Valider</button>
                          <button type="button" className="btn btn-danger btn-sm" disabled={envoi} onClick={() => validerPreuve(p.id, 'rejetee')}>Rejeter</button>
                        </>
                      ) : (
                        <span className="text-[11px] text-warning font-medium">Validation admin requise</span>
                      )}
                      {p.lien_id && <button type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={() => retirerLien(p.lien_id)}>Retirer le lien</button>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card title="Toutes les preuves" variant="role" badge={<Badge variant="neutral">{preuves.length}</Badge>}>
        {chargement ? <Chargement /> : preuves.length === 0 ? <Vide message="Aucune preuve enregistrée." /> : (
          <TableSimple colonnes={['Document', 'Nature', 'Pertinence', 'Date', 'Extrait', 'Validation', 'Liens', 'Actions']}>
            {preuves.map((p: any) => (
              <tr key={p.id}>
                <td className={classesTable.td}>{p.document?.titre || '—'}</td>
                <td className={classesTable.td}>{p.nature}</td>
                <td className={classesTable.td}>{p.pertinence}</td>
                <td className={classesTable.td}>{formatDate(p.date_preuve)}</td>
                <td className={`${classesTable.td} max-w-[240px]`}>{texteCourt(p.extrait_texte, 90)}</td>
                <td className={classesTable.td}><Badge variant={p.etat_validation === 'validee' ? 'success' : p.etat_validation === 'rejetee' ? 'danger' : 'warning'}>{p.etat_validation}</Badge></td>
                <td className={classesTable.td}>{p.liens?.length ?? 0}</td>
                <td className={classesTable.td}>
                  {estAdmin ? (
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => validerPreuve(p.id, 'validee')}>Valider</button>
                      <button type="button" className="btn btn-danger btn-sm" disabled={envoi} onClick={() => validerPreuve(p.id, 'rejetee')}>Rejeter</button>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNaviguer('contributions')}>Demander une correction</button>
                  )}
                  <div className="text-[10px] text-foreground/45 mt-1">{formatDateHeure(p.created_at)}</div>
                </td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

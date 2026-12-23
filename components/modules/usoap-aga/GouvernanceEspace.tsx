'use client'

// components/modules/usoap-aga/GouvernanceEspace.tsx
// Espace 12 — Exports (PDF/DOCX/XLSX/ZIP, modes travail/validé), assistant
// AGA sourcé et non auto-appliqué, file de jobs et gouvernance (rôles/RLS/audit).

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
  formatDateHeure,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

const TYPES_EXPORT = [
  { value: 'dossier_pq', label: 'Dossier de preuves PQ' },
  { value: 'dossier_cycle', label: 'Dossier de cycle' },
  { value: 'synthese_pac', label: 'Synthèse PAC' },
  { value: 'rapport_evaluation', label: 'Rapport d’évaluation' },
  { value: 'archive_preuves', label: 'Archive des preuves' },
  { value: 'tableau_bord', label: 'Tableau de bord' },
] as const

const TYPES_JOBS_UI = [
  'import_referentiel', 'comparer_referentiel', 'analyser_impact_referentiel',
  'extraire_document', 'indexer_document', 'analyser_impact_document',
  'suggestion_ia', 'simulation_auditeur', 'export_dossier',
  'recalcul_ei', 'controle_alertes',
] as const

export function GouvernanceEspace({ cycleId, cycle, estAdmin }: EspaceUsoapProps) {
  const [exportsList, setExportsList] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [typeExport, setTypeExport] = useState<string>('dossier_cycle')
  const [format, setFormat] = useState<string>('pdf')
  const [mode, setMode] = useState<string>('travail')
  const [pqExport, setPqExport] = useState('')

  const [question, setQuestion] = useState('')
  const [reponse, setReponse] = useState<any>(null)
  const [suggestions, setSuggestions] = useState<any[]>([])

  const [jobs, setJobs] = useState<any[]>([])
  const [typeJob, setTypeJob] = useState<string>('recalcul_ei')
  const [payloadJob, setPayloadJob] = useState('{}')

  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const [ex, sug, jb] = await Promise.all([
        appelApi<any>('exports'),
        appelApi<any>('assistant/suggestions'),
        appelApi<any>('jobs'),
      ])
      setExportsList(ex?.items ?? [])
      setSuggestions(sug?.items ?? [])
      setJobs(jb?.items ?? [])
      if (cycle?.edition_id) {
        const p = await appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(cycle.edition_id)}`).catch(() => ({ items: [] }))
        setPq(p?.items ?? [])
      }
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycle])

  useEffect(() => { charger() }, [charger])

  const creerExport = async (e: React.FormEvent) => {
    e.preventDefault()
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const perimetre: Record<string, any> = {}
      if (cycleId) perimetre.cycle_id = cycleId
      if (cycle?.edition_id) perimetre.edition_id = cycle.edition_id
      if (typeExport === 'dossier_pq' && pqExport) perimetre.pq_id = pqExport
      const r = await envoyerJson<any>('exports', 'POST', { type_export: typeExport, format, mode, perimetre })
      setMessage(`Export ${r?.format || format} (${r?.mode || mode}) généré : ${r?.fichier_nom || 'fichier prêt'}.`)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const telecharger = async (id: string) => {
    setErreur('')
    try {
      const r = await appelApi<any>(`exports/${id}/telecharger`)
      if (r?.url) window.open(r.url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      setErreur((err as Error).message)
    }
  }

  const demanderAssistant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!question.trim()) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('assistant', 'POST', { question: question.trim(), cycle_id: cycleId })
      setReponse(r)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const deciderSuggestion = async (id: string, decision: 'acceptee' | 'rejetee' | 'expiree') => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`assistant/suggestions/${id}/decider`, 'POST', { decision })
      setMessage(`Suggestion ${decision}. Aucune écriture automatique n’a été effectuée.`)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const creerJob = async (e: React.FormEvent) => {
    e.preventDefault()
    let payload: Record<string, unknown> = {}
    try {
      payload = payloadJob.trim() ? JSON.parse(payloadJob) : {}
    } catch {
      setErreur('Payload JSON invalide.')
      return
    }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('jobs', 'POST', { type_job: typeJob, payload })
      setMessage(`Job ${typeJob} créé${r?.dedupe ? ' (dédupliqué sur un job actif)' : ''}.`)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const relancerJob = async (id: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`jobs/${id}/relancer`, 'POST', {})
      setMessage('Job relancé.')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const traiterJobs = async () => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('jobs/traiter', 'POST', { limite: 5 })
      setMessage(`File traitée : ${r?.traites ?? r?.nb_traites ?? r?.ok ?? 'terminé'}.`)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="Exports contrôlés" subtitle="PDF, DOCX, XLSX ou ZIP — mode travail (éléments non validés signalés) ou mode validé (éléments validés uniquement, lacunes explicitées)" variant="role">
        <form onSubmit={creerExport} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Type d’export">
            <select className={classesInput} value={typeExport} onChange={e => setTypeExport(e.target.value)}>
              {TYPES_EXPORT.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </Champ>
          <Champ label="Format">
            <select className={classesInput} value={format} onChange={e => setFormat(e.target.value)}>
              <option value="pdf">PDF</option>
              <option value="docx">DOCX</option>
              <option value="xlsx">XLSX</option>
              <option value="zip">ZIP</option>
            </select>
          </Champ>
          <Champ label="Mode">
            <select className={classesInput} value={mode} onChange={e => setMode(e.target.value)}>
              <option value="travail">Travail</option>
              <option value="valide">Validé</option>
            </select>
          </Champ>
          {typeExport === 'dossier_pq' && (
            <Champ label="PQ (dossier PQ)">
              <select className={classesInput} value={pqExport} onChange={e => setPqExport(e.target.value)}>
                <option value="">— Sélectionner —</option>
                {pq.map((p: any) => <option key={p.pq_id} value={p.pq_id}>{p.numero_affiche}</option>)}
              </select>
            </Champ>
          )}
          <div className="md:col-span-4">
            <button type="submit" className="btn btn-primary" disabled={envoi}>{envoi ? 'Génération…' : 'Générer l’export'}</button>
          </div>
        </form>

        <div className="mt-4">
          {chargement ? <Chargement /> : exportsList.length === 0 ? <Vide message="Aucun export généré." /> : (
            <TableSimple colonnes={['Créé le', 'Type', 'Format', 'Mode', 'Statut', 'Fichier', 'SHA-256', 'Action']}>
              {exportsList.map((x: any) => (
                <tr key={x.id}>
                  <td className={classesTable.td}>{formatDateHeure(x.created_at)}</td>
                  <td className={classesTable.td}>{x.type_export}</td>
                  <td className={classesTable.td}><Badge variant="neutral">{x.format}</Badge></td>
                  <td className={classesTable.td}><Badge variant={x.mode === 'valide' ? 'success' : 'warning'}>{x.mode}</Badge></td>
                  <td className={classesTable.td}><Badge variant={x.statut === 'termine' ? 'success' : x.statut === 'echec' ? 'danger' : 'neutral'}>{x.statut}</Badge></td>
                  <td className={classesTable.td}>{x.fichier_nom || '—'}</td>
                  <td className={`${classesTable.td} font-mono text-xs`}>{x.sha256 ? `${String(x.sha256).slice(0, 12)}…` : '—'}</td>
                  <td className={classesTable.td}>
                    {x.statut === 'termine' && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => telecharger(x.id)}>Télécharger</button>
                    )}
                  </td>
                </tr>
              ))}
            </TableSimple>
          )}
        </div>
      </Card>

      <Card title="Assistant USOAP AGA sourcé" subtitle="Moteur déterministe local : réponse uniquement à partir de sources citées, refus explicite sans source, aucune écriture automatique" variant="role">
        <form onSubmit={demanderAssistant} className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[260px]">
            <Champ label="Question">
              <input className={classesInput} value={question} onChange={e => setQuestion(e.target.value)} placeholder="ex. Quelles preuves sont attendues pour la PQ 8.241 ?" />
            </Champ>
          </div>
          <button type="submit" className="btn btn-primary" disabled={envoi || !question.trim()}>Interroger</button>
        </form>
        {reponse && (
          <div className="mt-4 rounded-lg border border-border p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={reponse.refuse ? 'warning' : 'success'}>{reponse.refuse ? 'Refus — aucune source' : 'Réponse sourcée'}</Badge>
              <Badge variant="neutral">{reponse.mode}</Badge>
            </div>
            <p className="text-sm whitespace-pre-wrap text-foreground">{reponse.reponse}</p>
            {(reponse.sources ?? []).length > 0 && (
              <div>
                <div className="text-xs font-semibold text-foreground/70 mb-1">Sources citées</div>
                <ul className="text-xs space-y-1">
                  {(reponse.sources ?? []).map((s: any, i: number) => (
                    <li key={s.ref || i}>
                      <strong>[{s.ref || `S${i + 1}`}]</strong> {s.type === 'pq' ? `PQ ${s.numero} (${s.ec_code})` : `${s.document || 'Document'}${s.page ? ` p. ${s.page}` : ''}`} — {texteCourt(s.extrait, 200)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-[11px] text-foreground/55">{reponse.avertissement}</p>
          </div>
        )}

        <div className="mt-4">
          <h4 className="text-sm font-semibold mb-2">Suggestions IA sourcées (décision humaine)</h4>
          {suggestions.length === 0 ? <Vide message="Aucune suggestion enregistrée." /> : (
            <TableSimple colonnes={['Créée le', 'Cible', 'Type', 'Statut', 'Contenu', 'Sources', 'Actions']}>
              {suggestions.map((s: any) => (
                <tr key={s.id}>
                  <td className={classesTable.td}>{formatDateHeure(s.created_at)}</td>
                  <td className={classesTable.td}>{s.cible_type}</td>
                  <td className={classesTable.td}>{s.type_suggestion}</td>
                  <td className={classesTable.td}><Badge variant={s.statut === 'acceptee' ? 'success' : s.statut === 'rejetee' ? 'danger' : 'warning'}>{s.statut}</Badge></td>
                  <td className={`${classesTable.td} max-w-[260px]`}>{texteCourt(JSON.stringify(s.contenu), 120)}</td>
                  <td className={classesTable.td}>{(s.sources ?? []).length}</td>
                  <td className={classesTable.td}>
                    {s.statut === 'proposee' && (
                      estAdmin ? (
                        <div className="flex flex-wrap gap-1">
                          <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => deciderSuggestion(s.id, 'acceptee')}>Accepter</button>
                          <button type="button" className="btn btn-danger btn-sm" disabled={envoi} onClick={() => deciderSuggestion(s.id, 'rejetee')}>Rejeter</button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-warning font-medium">Décision réservée à l’admin</span>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </TableSimple>
          )}
        </div>
      </Card>

      <Card title="File de jobs USOAP" subtitle="Baux, reprise, idempotence — cron /api/cron/usoap-jobs" variant="role" badge={<Badge variant="neutral">{jobs.length}</Badge>}>
        {estAdmin ? (
        <form onSubmit={creerJob} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Type de job">
            <select className={classesInput} value={typeJob} onChange={e => setTypeJob(e.target.value)}>
              {TYPES_JOBS_UI.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </Champ>
          <div className="md:col-span-2">
            <Champ label="Payload JSON" aide="ex. recalcul_ei : {&quot;cycle_id&quot;:&quot;…&quot;,&quot;edition_id&quot;:&quot;…&quot;,&quot;type&quot;:&quot;tous&quot;}">
              <input className={classesInput} value={payloadJob} onChange={e => setPayloadJob(e.target.value)} />
            </Champ>
          </div>
          <div className="flex gap-2 items-end">
            <button type="submit" className="btn btn-primary" disabled={envoi}>Créer le job</button>
            <button type="button" className="btn btn-secondary" disabled={envoi} onClick={traiterJobs}>Traiter la file</button>
          </div>
        </form>
        ) : (
          <p className="text-xs text-foreground/60">File technique en lecture seule — création, traitement et relance réservés à l’administrateur.</p>
        )}
        <div className="mt-4">
          {jobs.length === 0 ? <Vide message="Aucun job enregistré." /> : (
            <TableSimple colonnes={['Créé le', 'Type', 'Statut', 'Progression', 'Tentatives', 'Erreur', 'Action']}>
              {jobs.map((j: any) => (
                <tr key={j.id}>
                  <td className={classesTable.td}>{formatDateHeure(j.created_at)}</td>
                  <td className={classesTable.td}>{j.type_job}</td>
                  <td className={classesTable.td}><Badge variant={j.statut === 'termine' ? 'success' : j.statut === 'echec' ? 'danger' : j.statut === 'en_cours' ? 'warning' : 'neutral'}>{j.statut}</Badge></td>
                  <td className={classesTable.td}>{j.progression ?? 0} %</td>
                  <td className={classesTable.td}>{j.tentatives ?? 0}/{j.max_tentatives ?? 3}</td>
                  <td className={`${classesTable.td} max-w-[260px] text-xs`}>{j.erreur || '—'}</td>
                  <td className={classesTable.td}>
                    {estAdmin && j.statut !== 'en_cours' && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={() => relancerJob(j.id)}>Relancer</button>
                    )}
                  </td>
                </tr>
              ))}
            </TableSimple>
          )}
        </div>
      </Card>

      <Card title="Gouvernance, rôles et traçabilité" variant="role">
        <ul className="list-disc list-inside text-sm space-y-1 text-foreground/80">
          <li><strong>Rôles inchangés</strong> : <code>admin</code> et <code>inspector</code> écrivent dans le module USOAP ; <code>dg_anacim</code> dispose d’un espace dédié strictement en lecture seule ; aucun rôle hiérarchique créé.</li>
          <li><strong>Séparation officiel / interne</strong> : seul un résultat officiel OACI validé modifie l’EI officiel ; seule une évaluation interne validée modifie l’EI interne. Une étape PAC n’augmente jamais l’EI.</li>
          <li><strong>Stockage privé</strong> : bucket <code>usoap-evidence</code> privé, originaux versionnés avec empreinte SHA-256, aucun <code>upsert</code> ; suppression = archivage logique.</li>
          <li><strong>Traçabilité</strong> : journal d’audit append-only, événements, snapshots EI, historique des évaluations et des PAC ; validations humaines réservées aux rôles habilités.</li>
          <li><strong>IA optionnelle</strong> : l’assistant et les suggestions sont sourcés et jamais auto-appliqués ; l’ensemble des traitements déterministes fonctionne sans LLM.</li>
          <li><strong>Exports</strong> : mode <em>travail</em> avec mention des éléments non validés ; mode <em>validé</em> limité aux éléments validés avec lacunes signalées.</li>
        </ul>
      </Card>
    </div>
  )
}

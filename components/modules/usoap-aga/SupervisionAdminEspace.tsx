'use client'

// components/modules/usoap-aga/SupervisionAdminEspace.tsx
// Vue Administrateur ANACIM : files de validation humaines uniquement.
// La synthèse des compteurs et les actions à mener vivent sur le tableau de bord
// (pour éviter les doublons) ; l'import de preuves est dans l'espace Preuves ;
// les suggestions/jobs dans Gouvernance ; les leçons dans Contributions.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  appelApi,
  BlocErreur,
  BlocSucces,
  Chargement,
  envoyerJson,
  EspaceUsoapProps,
  formatDateHeure,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

export function SupervisionAdminEspace({ cycleId, onNaviguer }: EspaceUsoapProps) {
  const [data, setData] = useState<any>(null)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const q = cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ''
      const r = await appelApi<any>(`supervision/tableau-bord${q}`)
      setData(r)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId])

  useEffect(() => { charger() }, [charger])

  const validerEvaluation = async (id: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`evaluations/${id}/valider`, 'POST', {})
      setMessage('Évaluation interne validée : l’EI interne a été recalculé.')
      await charger()
    } catch (e) { setErreur((e as Error).message) } finally { setEnvoi(false) }
  }

  const validerPreuve = async (id: string, decision: 'validee' | 'rejetee') => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`preuves/${id}/valider`, 'POST', { decision })
      setMessage(`Preuve ${decision === 'validee' ? 'validée' : 'rejetée'}.`)
      await charger()
    } catch (e) { setErreur((e as Error).message) } finally { setEnvoi(false) }
  }

  const validerResultat = async (id: string) => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`resultats-officiels/${id}/valider`, 'POST', {})
      setMessage('Résultat officiel validé : snapshot EI officiel recalculé.')
      await charger()
    } catch (e) { setErreur((e as Error).message) } finally { setEnvoi(false) }
  }

  if (chargement) return <Chargement label="Chargement de la supervision AERORISQ…" />
  if (erreur) return <BlocErreur message={erreur} onRetry={charger} />
  if (!data?.cycle) return <Card variant="role"><Vide message="Aucun cycle USOAP actif. Créez ou sélectionnez un cycle." /></Card>

  const evaluations = data.evaluations ?? []
  const preuves = data.preuves ?? []
  const resultats = data.resultats ?? []
  const etapesPac = data.etapes_pac ?? []
  const suggestions = data.suggestions ?? []
  const aucuneFile = evaluations.length === 0 && preuves.length === 0 && resultats.length === 0 && etapesPac.length === 0 && suggestions.length === 0

  return (
    <div className="space-y-4">
      {message && <BlocSucces message={message} />}
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}

      <Card
        title={`Supervision AERORISQ — cycle ${data.cycle.code || ''}`}
        subtitle="Files de validation humaines : seuls les éléments en attente d’une décision admin sont affichés ici."
        variant="role"
      >
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('tableau-bord')}>Retour au tableau de bord</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('preuves')}>Importer des preuves</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('gouvernance')}>Suggestions & jobs</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('pac')}>Ouvrir les PAC</button>
        </div>
      </Card>

      {aucuneFile && (
        <Card variant="role"><Vide message="Aucune validation en attente sur ce cycle. Le tableau de bord reste votre point de départ." /></Card>
      )}

      {suggestions.length > 0 && (
        <Card title="Analyses et suggestions AERORISQ à examiner" subtitle="Propositions issues de l’analyse des preuves importées — décision humaine requise" variant="level" levelColor="warning" badge={<Badge variant="warning">{suggestions.length}</Badge>}>
          <TableSimple colonnes={['Créée le', 'Cible', 'Type', 'Statut', 'PQ / statut suggéré', 'Justification']}>
            {suggestions.slice(0, 40).map((s: any) => (
              <tr key={s.id}>
                <td className={classesTable.td}>{formatDateHeure(s.created_at)}</td>
                <td className={classesTable.td}>{s.cible_type}</td>
                <td className={classesTable.td}>{s.type_suggestion}</td>
                <td className={classesTable.td}><Badge variant="warning">{s.statut}</Badge></td>
                <td className={classesTable.td}>
                  {s.contenu?.pq_numero ? `PQ ${s.contenu.pq_numero}` : '—'}
                  {s.contenu?.statut_suggere ? <div className="text-xs text-foreground/60">Suggéré : {s.contenu.statut_suggere}</div> : null}
                </td>
                <td className={`${classesTable.td} max-w-[360px] text-xs`}>{texteCourt(s.contenu?.justification || s.contenu?.synthese, 220)}</td>
              </tr>
            ))}
          </TableSimple>
          <div className="mt-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('gouvernance')}>Décider dans Gouvernance</button>
          </div>
        </Card>
      )}

      {evaluations.length > 0 && (
        <Card title="Évaluations internes en attente de validation admin" variant="role" badge={<Badge variant="warning">{evaluations.length}</Badge>}>
          <TableSimple colonnes={['PQ', 'EC', 'Statut proposé', 'État', 'Proposée par', 'Version', 'Action']}>
            {evaluations.map((e: any) => (
              <tr key={e.id}>
                <td className={classesTable.td}>{e.pq_numero || e.pq_id}</td>
                <td className={classesTable.td}>{e.ec_code || '—'}</td>
                <td className={classesTable.td}>{e.statut_interne}</td>
                <td className={classesTable.td}><Badge variant={e.a_reviser ? 'danger' : 'warning'}>{e.a_reviser ? 'À réviser' : e.etat_cycle_vie}</Badge></td>
                <td className={classesTable.td}>{e.auteur_nom || '—'}</td>
                <td className={classesTable.td}>v{e.version}</td>
                <td className={classesTable.td}>
                  <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => validerEvaluation(e.id)}>Valider</button>
                </td>
              </tr>
            ))}
          </TableSimple>
        </Card>
      )}

      {preuves.length > 0 && (
        <Card title="Preuves à contrôler" variant="role" badge={<Badge variant="warning">{preuves.length}</Badge>}>
          <TableSimple colonnes={['Document', 'Nature / pertinence', 'Extrait', 'Validation', 'Créée par', 'Actions']}>
            {preuves.slice(0, 100).map((p: any) => (
              <tr key={p.id}>
                <td className={classesTable.td}>{p.document?.titre || p.document_id || '—'}</td>
                <td className={classesTable.td}>{p.nature} / {p.pertinence}</td>
                <td className={`${classesTable.td} max-w-[280px]`}>{texteCourt(p.extrait_texte, 120)}</td>
                <td className={classesTable.td}><Badge variant={p.etat_validation === 'rejetee' ? 'danger' : 'warning'}>{p.etat_validation}</Badge></td>
                <td className={classesTable.td}>{p.auteur_nom || '—'}</td>
                <td className={classesTable.td}>
                  <div className="flex gap-1">
                    <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => validerPreuve(p.id, 'validee')}>Valider</button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={envoi} onClick={() => validerPreuve(p.id, 'rejetee')}>Rejeter</button>
                  </div>
                </td>
              </tr>
            ))}
          </TableSimple>
        </Card>
      )}

      {resultats.length > 0 && (
        <Card title="Résultats officiels saisis en attente de validation" variant="role" badge={<Badge variant="warning">{resultats.length}</Badge>}>
          <TableSimple colonnes={['PQ', 'EC', 'Statut officiel', 'Date', 'Référence OACI', 'Saisi par', 'Action']}>
            {resultats.map((r: any) => (
              <tr key={r.id}>
                <td className={classesTable.td}>{r.pq_numero || r.pq_id}</td>
                <td className={classesTable.td}>{r.ec_code || '—'}</td>
                <td className={classesTable.td}><Badge variant={r.statut_officiel === 'satisfaisant' ? 'success' : r.statut_officiel === 'non_satisfaisant' ? 'danger' : 'neutral'}>{r.statut_officiel}</Badge></td>
                <td className={classesTable.td}>{r.date_resultat || '—'}</td>
                <td className={classesTable.td}>{r.reference_oaci || '—'}</td>
                <td className={classesTable.td}>{r.auteur_nom || '—'}</td>
                <td className={classesTable.td}>
                  <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => validerResultat(r.id)}>Valider</button>
                </td>
              </tr>
            ))}
          </TableSimple>
        </Card>
      )}

      {etapesPac.length > 0 && (
        <Card title="Étapes PAC 4/5/6 à contrôler" variant="role" badge={<Badge variant="warning">{etapesPac.length}</Badge>}>
          <TableSimple colonnes={['PAC', 'Étape', 'Statut', 'Niveau', 'Déclarée par']}>
            {etapesPac.slice(0, 60).map((e: any) => (
              <tr key={e.id}>
                <td className={classesTable.td}>{e.pac_reference || e.pac_id}</td>
                <td className={classesTable.td}>{e.etape}</td>
                <td className={classesTable.td}><Badge variant="warning">{e.statut}</Badge></td>
                <td className={classesTable.td}>{e.niveau_validation}</td>
                <td className={classesTable.td}>{e.auteur_nom || '—'}</td>
              </tr>
            ))}
          </TableSimple>
          <div className="mt-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('pac')}>Contrôler dans PAC OACI</button>
          </div>
        </Card>
      )}

      <details className="rounded-xl border border-border bg-card p-3">
        <summary className="cursor-pointer text-sm font-semibold text-brand">
          Activité, audit et contrôles techniques (replié pour alléger la page)
        </summary>
        <div className="space-y-4 mt-3">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card title="Activité des inspecteurs et de l’admin" variant="role">
              {(data.activite_inspecteurs ?? []).length === 0 ? <Vide message="Aucune activité enregistrée." /> : (
                <TableSimple colonnes={['Utilisateur', 'Rôle', 'Évaluations', 'Preuves', 'Documents', 'PAC', 'Résultats', 'Contributions', 'Dernière activité']}>
                  {data.activite_inspecteurs.map((u: any) => (
                    <tr key={u.id}>
                      <td className={classesTable.td}>{u.nom}</td>
                      <td className={classesTable.td}><Badge variant={u.role === 'admin' ? 'primary' : 'neutral'}>{u.role}</Badge></td>
                      <td className={classesTable.td}>{u.evaluations}</td>
                      <td className={classesTable.td}>{u.preuves}</td>
                      <td className={classesTable.td}>{u.documents}</td>
                      <td className={classesTable.td}>{u.pacs}</td>
                      <td className={classesTable.td}>{u.resultats}</td>
                      <td className={classesTable.td}>{u.contributions}</td>
                      <td className={classesTable.td}>{formatDateHeure(u.derniere_activite)}</td>
                    </tr>
                  ))}
                </TableSimple>
              )}
            </Card>

            <Card title="Journal d’audit récent" variant="role" badge={<Badge variant="neutral">{data.audit_recent?.length ?? 0}</Badge>}>
              {(data.audit_recent ?? []).length === 0 ? <Vide message="Aucune entrée d’audit." /> : (
                <TableSimple colonnes={['Date', 'Acteur', 'Action', 'Entité', 'Motif']}>
                  {(data.audit_recent ?? []).slice(0, 40).map((a: any) => (
                    <tr key={a.id}>
                      <td className={classesTable.td}>{formatDateHeure(a.created_at)}</td>
                      <td className={classesTable.td}>{a.acteur_nom || a.acteur_role || 'système'}</td>
                      <td className={classesTable.td}>{a.action}</td>
                      <td className={classesTable.td}>{a.entite_type}{a.entite_id ? ` (${String(a.entite_id).slice(0, 8)}…)` : ''}</td>
                      <td className={`${classesTable.td} max-w-[240px]`}>{texteCourt(a.motif, 100)}</td>
                    </tr>
                  ))}
                </TableSimple>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card title="Imports référentiel à valider" variant="role" badge={<Badge variant="neutral">{(data.imports ?? []).length}</Badge>}>
              {(data.imports ?? []).length === 0 ? <Vide message="Aucun import en attente." /> : (
                <TableSimple colonnes={['Fichier', 'Statut', 'Créé le']}>
                  {data.imports.map((i: any) => (
                    <tr key={i.id}>
                      <td className={classesTable.td}>{i.fichier_nom || '—'}</td>
                      <td className={classesTable.td}><Badge variant="warning">{i.statut}</Badge></td>
                      <td className={classesTable.td}>{formatDateHeure(i.created_at)}</td>
                    </tr>
                  ))}
                </TableSimple>
              )}
            </Card>

            <Card title="Jobs en échec" variant="role" badge={<Badge variant={(data.jobs_echec ?? []).length > 0 ? 'danger' : 'neutral'}>{(data.jobs_echec ?? []).length}</Badge>}>
              {(data.jobs_echec ?? []).length === 0 ? <Vide message="Aucun job en échec." /> : (
                <TableSimple colonnes={['Type', 'Tentatives', 'Erreur', 'Créé le']}>
                  {data.jobs_echec.slice(0, 30).map((j: any) => (
                    <tr key={j.id}>
                      <td className={classesTable.td}>{j.type_job}</td>
                      <td className={classesTable.td}>{j.tentatives}/{j.max_tentatives}</td>
                      <td className={`${classesTable.td} max-w-[260px] text-xs`}>{j.erreur || '—'}</td>
                      <td className={classesTable.td}>{formatDateHeure(j.created_at)}</td>
                    </tr>
                  ))}
                </TableSimple>
              )}
            </Card>
          </div>
        </div>
      </details>
    </div>
  )
}

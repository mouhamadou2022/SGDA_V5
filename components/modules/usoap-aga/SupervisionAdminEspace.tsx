'use client'

// components/modules/usoap-aga/SupervisionAdminEspace.tsx
// Vue Administrateur ANACIM — contrôle du travail AERORISQ : file d'attente
// de validation, qualité des preuves/évaluations, contributions, activité des
// inspecteurs, journal d'audit et leçons apprises.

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
import { ImportPreuvesAdmin } from './ImportPreuvesAdmin'

export function SupervisionAdminEspace({ cycleId, cycle, onNaviguer }: EspaceUsoapProps) {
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

  const c = data.compteurs || {}

  return (
    <div className="space-y-4">
      {message && <BlocSucces message={message} />}
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}

      <Card title={`Supervision AERORISQ — cycle ${data.cycle.code || ''}`} subtitle="Contrôle qualité du travail des inspecteurs, validations et traçabilité" variant="role">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {[
            ['Évaluations à valider', c.evaluations_en_attente],
            ['Preuves à valider', c.preuves_a_valider],
            ['Résultats officiels à valider', c.resultats_a_valider],
            ['Étapes PAC 4/5/6 à contrôler', c.etapes_pac_a_controler],
            ['PAC à soumettre', c.pacs_a_soumettre],
            ['PAC en attente OACI', c.pacs_en_attente_oaci],
            ['Contributions ouvertes', c.contributions_ouvertes],
            ['Imports référentiel à valider', c.imports_a_valider],
            ['Jobs en échec', c.jobs_echec],
            ['Leçons apprises', c.lecons_apprises],
            ['Suggestions AERORISQ à examiner', c.suggestions_a_examiner],
          ].map(([libelle, valeur]) => (
            <button
              type="button"
              key={String(libelle)}
              className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40"
              onClick={() => onNaviguer('contributions')}
              title="Voir les contributions et demandes"
            >
              <div className="text-[11px] uppercase tracking-wide text-foreground/60">{String(libelle)}</div>
              <div className="text-xl font-bold text-foreground">{Number(valeur ?? 0)}</div>
            </button>
          ))}
        </div>
      </Card>

      <ImportPreuvesAdmin cycle={cycle} onImporte={charger} />

      {(data.suggestions ?? []).length > 0 && (
        <Card title="Analyses et suggestions AERORISQ à examiner" subtitle="Propositions issues de l’analyse des preuves importées — décision humaine requise" variant="level" levelColor="warning" badge={<Badge variant="warning">{data.suggestions.length}</Badge>}>
          <TableSimple colonnes={['Créée le', 'Cible', 'Type', 'Statut', 'PQ / statut suggéré', 'Justification']}>
            {(data.suggestions ?? []).slice(0, 40).map((s: any) => (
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
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('evaluations')}>Ouvrir les évaluations internes</button>
          </div>
        </Card>
      )}

      <Card title="Évaluations internes en attente de validation admin" variant="role" badge={<Badge variant="warning">{data.evaluations.length}</Badge>}>
        {data.evaluations.length === 0 ? <Vide message="Aucune évaluation en attente." /> : (
          <TableSimple colonnes={['PQ', 'EC', 'Statut proposé', 'État', 'Proposée par', 'Version', 'Action']}>
            {data.evaluations.map((e: any) => (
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
        )}
      </Card>

      <Card title="Preuves à contrôler" variant="role" badge={<Badge variant="warning">{data.preuves.length}</Badge>}>
        {data.preuves.length === 0 ? <Vide message="Aucune preuve en attente." /> : (
          <TableSimple colonnes={['Document', 'Nature / pertinence', 'Extrait', 'Validation', 'Créée par', 'Actions']}>
            {data.preuves.slice(0, 100).map((p: any) => (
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
        )}
      </Card>

      <Card title="Résultats officiels saisis en attente de validation" variant="role" badge={<Badge variant="warning">{data.resultats.length}</Badge>}>
        {data.resultats.length === 0 ? <Vide message="Aucun résultat officiel en attente." /> : (
          <TableSimple colonnes={['PQ', 'EC', 'Statut officiel', 'Date', 'Référence OACI', 'Saisi par', 'Action']}>
            {data.resultats.map((r: any) => (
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
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="PAC à suivre / soumettre" variant="role" badge={<Badge variant="warning">{data.pacs.length}</Badge>}>
          {data.pacs.length === 0 ? <Vide message="Aucun PAC en attente de soumission." /> : (
            <TableSimple colonnes={['Référence', 'EC', 'Soumission OACI', 'Titre', 'Créé par']}>
              {data.pacs.slice(0, 60).map((p: any) => (
                <tr key={p.id}>
                  <td className={classesTable.td}>{p.reference}</td>
                  <td className={classesTable.td}>{p.ec_principal}</td>
                  <td className={classesTable.td}><Badge variant={p.statut_soumission_oaci === 'retourne_complement' ? 'danger' : 'warning'}>{p.statut_soumission_oaci}</Badge></td>
                  <td className={`${classesTable.td} max-w-[220px]`}>{texteCourt(p.titre, 80)}</td>
                  <td className={classesTable.td}>{p.auteur_nom || '—'}</td>
                </tr>
              ))}
            </TableSimple>
          )}
          <div className="mt-2"><button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('pac')}>Ouvrir les PAC</button></div>
        </Card>

        <Card title="Étapes PAC 4/5/6 à contrôler" variant="role" badge={<Badge variant="warning">{data.etapes_pac.length}</Badge>}>
          {data.etapes_pac.length === 0 ? <Vide message="Aucune étape structurante en attente de contrôle." /> : (
            <TableSimple colonnes={['PAC', 'Étape', 'Statut', 'Niveau', 'Déclarée par']}>
              {data.etapes_pac.slice(0, 60).map((e: any) => (
                <tr key={e.id}>
                  <td className={classesTable.td}>{e.pac_reference || e.pac_id}</td>
                  <td className={classesTable.td}>{e.etape}</td>
                  <td className={classesTable.td}><Badge variant="warning">{e.statut}</Badge></td>
                  <td className={classesTable.td}>{e.niveau_validation}</td>
                  <td className={classesTable.td}>{e.auteur_nom || '—'}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Contributions ouvertes (corrections, suggestions, preuves)" variant="role" badge={<Badge variant="warning">{data.contributions_ouvertes}</Badge>}>
          {data.contributions.length === 0 ? <Vide message="Aucune contribution ouverte." /> : (
            <TableSimple colonnes={['Cible', 'Type', 'Priorité', 'Titre', 'Demandeur', 'Créée le']}>
              {data.contributions.slice(0, 50).map((x: any) => (
                <tr key={x.id}>
                  <td className={classesTable.td}>{x.cible_libelle || x.cible_type}</td>
                  <td className={classesTable.td}>{x.type_demande}</td>
                  <td className={classesTable.td}><Badge variant={x.priorite === 'critique' || x.priorite === 'haute' ? 'danger' : 'neutral'}>{x.priorite}</Badge></td>
                  <td className={`${classesTable.td} max-w-[220px]`}>{texteCourt(x.titre, 80)}</td>
                  <td className={classesTable.td}>{x.demandeur_nom || x.demandeur_role || '—'}</td>
                  <td className={classesTable.td}>{formatDateHeure(x.created_at)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
          <div className="mt-2"><button type="button" className="btn btn-primary btn-sm" onClick={() => onNaviguer('contributions')}>Traiter les contributions</button></div>
        </Card>

        <Card title="Activité des inspecteurs et de l’admin" variant="role">
          {data.activite_inspecteurs.length === 0 ? <Vide message="Aucune activité enregistrée." /> : (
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
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Imports référentiel à valider" variant="role" badge={<Badge variant="neutral">{data.imports.length}</Badge>}>
          {data.imports.length === 0 ? <Vide message="Aucun import en attente." /> : (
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

        <Card title="Jobs en échec" variant="role" badge={<Badge variant={data.jobs_echec.length > 0 ? 'danger' : 'neutral'}>{data.jobs_echec.length}</Badge>}>
          {data.jobs_echec.length === 0 ? <Vide message="Aucun job en échec." /> : (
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

      <Card title="Leçons apprises AERORISQ (retour d’expérience validé)" variant="role" badge={<Badge variant="success">{data.lecons?.length ?? 0}</Badge>}>
        {(data.lecons ?? []).length === 0 ? <Vide message="Aucune leçon apprise enregistrée." /> : (
          <TableSimple colonnes={['Cible', 'Contexte', 'Erreur constatée', 'Correction appliquée', 'Règle à appliquer', 'Date']}>
            {(data.lecons ?? []).slice(0, 60).map((l: any) => (
              <tr key={l.id}>
                <td className={classesTable.td}>{l.cible_libelle || l.cible_type || '—'}</td>
                <td className={`${classesTable.td} max-w-[180px]`}>{texteCourt(l.contexte, 90)}</td>
                <td className={`${classesTable.td} max-w-[200px]`}>{texteCourt(l.erreur_constatee, 100)}</td>
                <td className={`${classesTable.td} max-w-[200px]`}>{texteCourt(l.correction_appliquee, 100)}</td>
                <td className={`${classesTable.td} max-w-[220px]`}>{texteCourt(l.regle_a_appliquer, 120)}</td>
                <td className={classesTable.td}>{formatDateHeure(l.created_at)}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>

      <Card title="Journal d’audit récent" variant="role" badge={<Badge variant="neutral">{data.audit_recent?.length ?? 0}</Badge>}>
        {(data.audit_recent ?? []).length === 0 ? <Vide message="Aucune entrée d’audit." /> : (
          <TableSimple colonnes={['Date', 'Acteur', 'Rôle', 'Action', 'Entité', 'Motif']}>
            {(data.audit_recent ?? []).slice(0, 60).map((a: any) => (
              <tr key={a.id}>
                <td className={classesTable.td}>{formatDateHeure(a.created_at)}</td>
                <td className={classesTable.td}>{a.acteur_nom || a.acteur_id || 'système'}</td>
                <td className={classesTable.td}>{a.acteur_role || '—'}</td>
                <td className={classesTable.td}>{a.action}</td>
                <td className={classesTable.td}>{a.entite_type}{a.entite_id ? ` (${String(a.entite_id).slice(0, 8)}…)` : ''}</td>
                <td className={`${classesTable.td} max-w-[240px]`}>{texteCourt(a.motif, 100)}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

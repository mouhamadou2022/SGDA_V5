'use client'

// components/modules/usoap-aga/MonTravailEspace.tsx
// Vue Inspecteur AERORISQ — « Mon travail USOAP » : mes évaluations, preuves,
// PAC, résultats saisis, demandes de preuves à traiter et mes contributions.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  appelApi,
  BlocErreur,
  Chargement,
  EspaceUsoapProps,
  formatDate,
  formatDateHeure,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

export function MonTravailEspace({ cycleId, onNaviguer }: EspaceUsoapProps) {
  const [data, setData] = useState<any>(null)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState('')
  const [afficherToutesDemandes, setAfficherToutesDemandes] = useState(false)

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const q = cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ''
      const r = await appelApi<any>(`mon-travail${q}`)
      setData(r)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId])

  useEffect(() => { charger() }, [charger])

  if (chargement) return <Chargement label="Chargement de votre travail USOAP…" />
  if (erreur) return <BlocErreur message={erreur} onRetry={charger} />
  if (!data?.cycle) return <Card variant="role"><Vide message="Aucun cycle USOAP actif." /></Card>

  const c = data.compteurs || {}
  const demandes = data.demandes_ouvertes ?? []

  return (
    <div className="space-y-4">
      <Card title={`Mon travail USOAP — cycle ${data.cycle.code || ''}`} subtitle="Vos productions AERORISQ, soumises au contrôle de l’administrateur ANACIM" variant="role">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {([
            ['Évaluations en attente admin', c.evaluations_a_valider_admin, 'evaluations'],
            ['Évaluations validées', c.evaluations_validees, 'evaluations'],
            ['Preuves en attente admin', c.preuves_a_valider_admin, 'preuves'],
            ['Preuves validées', c.preuves_validees, 'preuves'],
            ['Mes PAC', c.pacs, 'pac'],
            ['Résultats à valider admin', c.resultats_a_valider_admin, 'cycles'],
            ['Mes contributions ouvertes', c.contributions_ouvertes, 'contributions'],
            ['Demandes de preuves / corrections à traiter', c.demandes_a_traiter, 'contributions'],
          ] as Array<[string, number | undefined, string]>).map(([libelle, valeur, cible]) => (
            <button
              key={libelle}
              type="button"
              onClick={() => onNaviguer(cible)}
              className="text-left rounded-lg border border-border bg-muted/20 px-3 py-2 hover:border-brand/40 transition-colors"
            >
              <div className="text-[11px] uppercase tracking-wide text-foreground/60">{libelle}</div>
              <div className="text-xl font-bold text-foreground">{Number(valeur ?? 0)}</div>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNaviguer('contributions')}>Corrections, preuves & leçons</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('evaluations')}>Évaluations & EI</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('preuves')}>Preuves</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer('pac')}>PAC OACI</button>
        </div>
      </Card>

      <Card title="Demandes de preuves / corrections à traiter" subtitle="Demandes ouvertes de l’équipe ou importées des rapports OACI" variant="role" badge={<Badge variant="warning">{demandes.length}</Badge>}>
        {demandes.length === 0 ? <Vide message="Aucune demande ouverte à traiter." /> : (
          <div className="space-y-2">
            {(afficherToutesDemandes ? demandes : demandes.slice(0, 5)).map((x: any) => (
              <div key={x.id} className="rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={x.priorite === 'critique' || x.priorite === 'haute' ? 'danger' : 'neutral'}>{x.priorite}</Badge>
                  <Badge variant="neutral">{x.type_demande}</Badge>
                  <span className="font-semibold text-foreground">{x.titre}</span>
                  {x.cible_libelle && <span className="text-xs text-foreground/60">— {x.cible_libelle}</span>}
                </div>
                {x.motif && <div className="text-xs text-foreground/70 mt-1">{texteCourt(x.motif, 220)}</div>}
                {Array.isArray(x.proposition?.preuves_attendues) && x.proposition.preuves_attendues.length > 0 && (
                  <ul className="list-disc list-inside text-xs text-foreground/75 mt-1">
                    {x.proposition.preuves_attendues.map((p: string, i: number) => <li key={i}>{p}</li>)}
                  </ul>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-foreground/50">
                    Demandé par {x.demandeur_nom || x.demandeur_role || 'OACI'} • {formatDateHeure(x.created_at)}
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => onNaviguer('contributions')}>
                    Traiter la demande
                  </button>
                </div>
              </div>
            ))}
            {!afficherToutesDemandes && demandes.length > 5 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAfficherToutesDemandes(true)}>
                Afficher les {demandes.length - 5} autre(s) demande(s)
              </button>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Mes évaluations internes" variant="role" badge={<Badge variant="neutral">{data.evaluations.length}</Badge>}>
          {data.evaluations.length === 0 ? <Vide message="Aucune évaluation soumise." /> : (
            <TableSimple colonnes={['PQ', 'EC', 'Statut', 'État', 'Version', 'Mise à jour']}>
              {data.evaluations.slice(0, 60).map((e: any) => (
                <tr key={e.id}>
                  <td className={classesTable.td}>{e.pq_numero || e.pq_id}</td>
                  <td className={classesTable.td}>{e.ec_code || '—'}</td>
                  <td className={classesTable.td}>{e.statut_interne}</td>
                  <td className={classesTable.td}><Badge variant={e.etat_cycle_vie === 'valide' ? 'success' : e.a_reviser ? 'danger' : 'warning'}>{e.a_reviser ? 'À réviser' : e.etat_cycle_vie}</Badge></td>
                  <td className={classesTable.td}>v{e.version}</td>
                  <td className={classesTable.td}>{formatDateHeure(e.updated_at)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>

        <Card title="Mes preuves" variant="role" badge={<Badge variant="neutral">{data.preuves.length}</Badge>}>
          {data.preuves.length === 0 ? <Vide message="Aucune preuve créée." /> : (
            <TableSimple colonnes={['Extrait', 'Nature', 'Validation', 'Créée le']}>
              {data.preuves.slice(0, 60).map((p: any) => (
                <tr key={p.id}>
                  <td className={`${classesTable.td} max-w-[280px]`}>{texteCourt(p.extrait_texte || p.localisation_texte || p.id, 110)}</td>
                  <td className={classesTable.td}>{p.nature}</td>
                  <td className={classesTable.td}><Badge variant={p.etat_validation === 'validee' ? 'success' : p.etat_validation === 'rejetee' ? 'danger' : 'warning'}>{p.etat_validation}</Badge></td>
                  <td className={classesTable.td}>{formatDateHeure(p.created_at)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>

        <Card title="Mes PAC" variant="role" badge={<Badge variant="neutral">{data.pacs.length}</Badge>}>
          {data.pacs.length === 0 ? <Vide message="Aucun PAC dont vous êtes responsable." /> : (
            <TableSimple colonnes={['Référence', 'EC', 'Soumission OACI', 'Mise en œuvre', 'Échéance']}>
              {data.pacs.slice(0, 60).map((p: any) => (
                <tr key={p.id}>
                  <td className={classesTable.td}>{p.reference}</td>
                  <td className={classesTable.td}>{p.ec_principal}</td>
                  <td className={classesTable.td}>{p.statut_soumission_oaci}</td>
                  <td className={classesTable.td}>{p.statut_mise_en_oeuvre}</td>
                  <td className={classesTable.td}>{formatDate(p.echeance_cible)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>

        <Card title="Mes résultats officiels saisis" variant="role" badge={<Badge variant="neutral">{data.resultats.length}</Badge>}>
          {data.resultats.length === 0 ? <Vide message="Aucun résultat officiel saisi." /> : (
            <TableSimple colonnes={['PQ', 'EC', 'Statut officiel', 'Enregistrement', 'Date']}>
              {data.resultats.slice(0, 60).map((r: any) => (
                <tr key={r.id}>
                  <td className={classesTable.td}>{r.pq_numero || r.pq_id}</td>
                  <td className={classesTable.td}>{r.ec_code || '—'}</td>
                  <td className={classesTable.td}>{r.statut_officiel}</td>
                  <td className={classesTable.td}><Badge variant={r.statut_enregistrement === 'valide' ? 'success' : 'warning'}>{r.statut_enregistrement}</Badge></td>
                  <td className={classesTable.td}>{formatDate(r.date_resultat)}</td>
                </tr>
              ))}
            </TableSimple>
          )}
        </Card>
      </div>

      <Card title="Mes contributions (corrections, suggestions, demandes)" variant="role" badge={<Badge variant="neutral">{data.mes_contributions.length}</Badge>}>
        {data.mes_contributions.length === 0 ? <Vide message="Aucune contribution créée. Utilisez l’espace « Corrections, preuves & leçons »." /> : (
          <TableSimple colonnes={['Cible', 'Type', 'Priorité', 'Titre', 'Statut', 'Créée le']}>
            {data.mes_contributions.slice(0, 80).map((x: any) => (
              <tr key={x.id}>
                <td className={classesTable.td}>{x.cible_libelle || x.cible_type}</td>
                <td className={classesTable.td}>{x.type_demande}</td>
                <td className={classesTable.td}><Badge variant={x.priorite === 'critique' || x.priorite === 'haute' ? 'danger' : 'neutral'}>{x.priorite}</Badge></td>
                <td className={classesTable.td}>{texteCourt(x.titre, 90)}</td>
                <td className={classesTable.td}><Badge variant={x.statut === 'appliquee' ? 'success' : x.statut === 'refusee' ? 'danger' : 'warning'}>{x.statut}</Badge></td>
                <td className={classesTable.td}>{formatDateHeure(x.created_at)}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

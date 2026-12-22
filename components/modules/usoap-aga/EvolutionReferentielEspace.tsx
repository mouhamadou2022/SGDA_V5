'use client'

// components/modules/usoap-aga/EvolutionReferentielEspace.tsx
// Espace 3 — Évolution du référentiel : import DOCX, contrôle de complétude,
// comparaison inter-éditions, décisions humaines d'impact et activation.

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
  envoyerJson,
  envoyerMultipart,
  EspaceUsoapProps,
  formatDate,
  formatDateHeure,
  TableSimple,
  classesTable,
  Vide,
} from './helpers'

export function EvolutionReferentielEspace({ estAdmin, rafraichirCycles }: EspaceUsoapProps) {
  const [editions, setEditions] = useState<any[]>([])
  const [controles, setControles] = useState<any[]>([])
  const [impacts, setImpacts] = useState<any[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')
  const [rapportImport, setRapportImport] = useState<any>(null)
  const [envoi, setEnvoi] = useState(false)

  const [fichier, setFichier] = useState<File | null>(null)
  const [codeEdition, setCodeEdition] = useState('2024')
  const [revision, setRevision] = useState('Révision 2')
  const [libelle, setLibelle] = useState('')
  const [dateEdition, setDateEdition] = useState('')

  const [sourceId, setSourceId] = useState('')
  const [cibleId, setCibleId] = useState('')
  const [comparaison, setComparaison] = useState<any>(null)

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const [e, c, i] = await Promise.all([
        appelApi<any>('referentiel/editions'),
        appelApi<any>('referentiel/controle'),
        appelApi<any>('referentiel/impact'),
      ])
      const items = e?.items ?? []
      setEditions(items)
      setControles(Array.isArray(c?.items) ? c.items : [])
      setImpacts(i?.items ?? [])
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { charger() }, [charger])

  const importer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fichier) { setErreur('Sélectionnez le fichier DOCX du référentiel OACI AGA.'); return }
    setEnvoi(true)
    setErreur('')
    setMessage('')
    setRapportImport(null)
    try {
      const fd = new FormData()
      fd.append('fichier', fichier)
      fd.append('code_edition', codeEdition)
      fd.append('revision', revision)
      if (libelle.trim()) fd.append('libelle', libelle.trim())
      if (dateEdition) fd.append('date_edition', dateEdition)
      const r = await envoyerMultipart<any>('referentiel/import', fd)
      setRapportImport(r?.rapport ?? null)
      if (r?.valide === false || r?.rapport?.valide === false) {
        const erreurs = (r?.rapport?.erreurs ?? []).join(' • ')
        setErreur(`Import rejeté par le contrôle de complétude : ${erreurs || 'voir le rapport de contrôle ci-dessous.'}`)
        await charger()
        return
      }
      setMessage(`Import réussi : ${r?.edition?.code_edition || codeEdition} — ${r?.edition?.nb_pq_importees ?? r?.rapport?.nb_pq_trouvees ?? '?'} PQ importées (statut brouillon, à activer par l’admin).`)
      setFichier(null)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const comparer = async () => {
    if (!sourceId || !cibleId) { setErreur('Sélectionnez une édition source et une édition cible.'); return }
    setEnvoi(true)
    setErreur('')
    setMessage('')
    try {
      const r = await envoyerJson<any>('referentiel/compare', 'POST', { source_id: sourceId, cible_id: cibleId, enregistrer: true })
      setComparaison(r)
      setMessage('Comparaison terminée et analyse d’impact enregistrée.')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const activer = async (editionId: string) => {
    setEnvoi(true)
    setErreur('')
    setMessage('')
    try {
      await envoyerJson<any>('referentiel/activate', 'POST', { edition_id: editionId })
      setMessage('Édition activée. Les nouveaux cycles et calculs utiliseront cette édition.')
      await charger()
      rafraichirCycles?.()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const decider = async (ligneId: string, decision: string) => {
    setEnvoi(true)
    setErreur('')
    try {
      await envoyerJson<any>('referentiel/impact', 'POST', { ligne_id: ligneId, decision })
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

      <Card title="Importer une édition du référentiel OACI AGA (DOCX)" subtitle="Parseur XML des tableaux — textes verbatim, contrôle de complétude des 153 PQ" variant="role">
        <form onSubmit={importer} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
          <Champ label="Fichier DOCX officiel" aide="DOCX original avec tableaux Word (pas un PDF ni un DOCX converti) — 153 PQ AGA attendues.">
            <input type="file" accept=".docx" className={classesInput} onChange={e => setFichier(e.target.files?.[0] || null)} />
          </Champ>
          <Champ label="Code édition">
            <input className={classesInput} value={codeEdition} onChange={e => setCodeEdition(e.target.value)} placeholder="2024" />
          </Champ>
          <Champ label="Révision">
            <input className={classesInput} value={revision} onChange={e => setRevision(e.target.value)} placeholder="Révision 2" />
          </Champ>
          <Champ label="Libellé (optionnel)">
            <input className={classesInput} value={libelle} onChange={e => setLibelle(e.target.value)} />
          </Champ>
          <Champ label="Date d’édition (optionnel)">
            <input type="date" className={classesInput} value={dateEdition} onChange={e => setDateEdition(e.target.value)} />
          </Champ>
          <div>
            <button type="submit" className="btn btn-primary" disabled={envoi || !fichier}>
              {envoi ? 'Import en cours…' : 'Importer et contrôler'}
            </button>
          </div>
        </form>
      </Card>

      {rapportImport && (
        <Card
          title="Rapport de contrôle de l’import"
          subtitle={rapportImport.valide ? 'Contrôle de complétude validé — édition créée en brouillon' : 'Contrôle de complétude rejeté — corrigez le fichier source'}
          variant="level"
          levelColor={rapportImport.valide ? 'success' : 'danger'}
          badge={<Badge variant={rapportImport.valide ? 'success' : 'danger'}>{rapportImport.valide ? 'Valide' : 'Rejeté'}</Badge>}
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm mb-3">
            <div><div className="text-xs text-foreground/60">Tableaux détectés</div><div className="font-bold">{rapportImport.tableaux_trouves ?? '—'} / 3</div></div>
            <div><div className="text-xs text-foreground/60">PQ attendues</div><div className="font-bold">{rapportImport.nb_pq_attendues ?? 153}</div></div>
            <div><div className="text-xs text-foreground/60">PQ trouvées</div><div className="font-bold">{rapportImport.nb_pq_trouvees ?? '—'}</div></div>
            <div><div className="text-xs text-foreground/60">PQ uniques / PPQ</div><div className="font-bold">{rapportImport.nb_pq_uniques ?? '—'} / {rapportImport.nb_ppq ?? '—'}</div></div>
          </div>
          {(rapportImport.erreurs ?? []).length > 0 && (
            <div className="rounded border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger mb-2">
              <strong>Erreurs :</strong> {(rapportImport.erreurs ?? []).join(' • ')}
            </div>
          )}
          {(rapportImport.avertissements ?? []).length > 0 && (
            <div className="rounded border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-foreground/80">
              <strong>Avertissements :</strong> {(rapportImport.avertissements ?? []).join(' • ')}
            </div>
          )}
        </Card>
      )}

      <Card title="Éditions du référentiel" variant="role" badge={<Badge variant="neutral">{editions.length}</Badge>}>
        {chargement ? <Chargement /> : editions.length === 0 ? <Vide message="Aucune édition importée." /> : (
          <TableSimple colonnes={['Édition', 'Révision', 'Statut', 'PQ importées / attendues', 'Date édition', 'Importée le', 'Action']}>
            {editions.map((e: any) => (
              <tr key={e.id}>
                <td className={classesTable.td}>{e.code_edition}<div className="text-xs text-foreground/60">{e.libelle}</div></td>
                <td className={classesTable.td}>{e.revision || '—'}</td>
                <td className={classesTable.td}>
                  <Badge variant={e.statut === 'active' ? 'success' : e.statut === 'brouillon' ? 'warning' : 'neutral'}>{e.statut}</Badge>
                </td>
                <td className={classesTable.td}>{e.nb_pq_importees ?? 0} / {e.nb_pq_attendu ?? 153}</td>
                <td className={classesTable.td}>{formatDate(e.date_edition)}</td>
                <td className={classesTable.td}>{formatDateHeure(e.created_at)}</td>
                <td className={classesTable.td}>
                  {e.statut !== 'active' && e.statut !== 'archivee' && estAdmin && (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={() => activer(e.id)}>
                      Activer
                    </button>
                  )}
                  {e.statut !== 'active' && e.statut !== 'archivee' && !estAdmin && (
                    <span className="text-[11px] text-warning font-medium">Activation réservée admin</span>
                  )}
                  {e.empreinte_source && <div className="text-[10px] font-mono text-foreground/45 mt-1">SHA-256 {String(e.empreinte_source).slice(0, 12)}…</div>}
                </td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>

      <Card title="Comparer deux éditions (lignage et impacts)" variant="role">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Édition source">
            <select className={classesInput} value={sourceId} onChange={e => setSourceId(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {editions.map((e: any) => <option key={e.id} value={e.id}>{e.code_edition} {e.revision || ''}</option>)}
            </select>
          </Champ>
          <Champ label="Édition cible">
            <select className={classesInput} value={cibleId} onChange={e => setCibleId(e.target.value)}>
              <option value="">— Sélectionner —</option>
              {editions.map((e: any) => <option key={e.id} value={e.id}>{e.code_edition} {e.revision || ''}</option>)}
            </select>
          </Champ>
          <div>
            <button type="button" className="btn btn-primary" disabled={envoi || !sourceId || !cibleId} onClick={comparer}>Comparer</button>
          </div>
        </div>

        {comparaison && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge variant="neutral">Inchangées : {comparaison.resume?.inchangees ?? 0}</Badge>
              <Badge variant="warning">Révisées : {comparaison.resume?.revisees ?? 0}</Badge>
              <Badge variant="primary">Reclassées : {comparaison.resume?.reclassees ?? 0}</Badge>
              <Badge variant="success">Ajoutées : {comparaison.resume?.ajoutees ?? 0}</Badge>
              <Badge variant="danger">Supprimées : {comparaison.resume?.supprimees ?? 0}</Badge>
            </div>
            <TableSimple colonnes={['Code canonique', 'N° source', 'N° cible', 'Changement', 'EC source → cible', 'PPQ source → cible']}>
              {(comparaison.lignes ?? []).filter((l: any) => l.type_changement !== 'inchangee').slice(0, 200).map((l: any) => (
                <tr key={l.code_canonique}>
                  <td className={classesTable.td}>{l.code_canonique}</td>
                  <td className={classesTable.td}>{l.numero_source || '—'}</td>
                  <td className={classesTable.td}>{l.numero_cible || '—'}</td>
                  <td className={classesTable.td}><Badge variant={l.type_changement === 'reclassee' ? 'primary' : l.type_changement === 'supprimee' ? 'danger' : l.type_changement === 'ajoutee' ? 'success' : 'warning'}>{l.type_changement}</Badge></td>
                  <td className={classesTable.td}>{l.ec_source || '—'} → {l.ec_cible || '—'}</td>
                  <td className={classesTable.td}>{String(l.ppq_source)} → {String(l.ppq_cible)}</td>
                </tr>
              ))}
            </TableSimple>
          </div>
        )}
      </Card>

      <Card title="Analyses d’impact — décisions humaines" variant="role" badge={<Badge variant="neutral">{impacts.length}</Badge>}>
        {impacts.length === 0 ? <Vide message="Aucune analyse d’impact enregistrée." /> : impacts.map((a: any) => (
          <div key={a.id} className="mb-4 rounded-lg border border-border p-3">
            <div className="text-sm font-semibold text-foreground mb-2">
              Analyse du {formatDateHeure(a.created_at)} — {a.lignes?.length ?? 0} ligne(s)
            </div>
            <TableSimple colonnes={['PQ', 'Changement', 'Décision humaine', 'Actions']}>
              {(a.lignes ?? []).map((l: any) => (
                <tr key={l.id}>
                  <td className={classesTable.td}>{l.pq_id || l.pq_version_cible_id || '—'}</td>
                  <td className={classesTable.td}>{l.type_changement}</td>
                  <td className={classesTable.td}><Badge variant={l.decision_humaine === 'a_revoir' ? 'warning' : 'neutral'}>{l.decision_humaine}</Badge></td>
                  <td className={classesTable.td}>
                    {estAdmin ? (
                      <div className="flex flex-wrap gap-1">
                        {['maintenir', 'reclasser', 'invalider', 'a_revoir'].map(d => (
                          <button key={d} type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={() => decider(l.id, d)}>{d}</button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[11px] text-warning font-medium">Décision réservée admin</span>
                    )}
                  </td>
                </tr>
              ))}
            </TableSimple>
          </div>
        ))}
      </Card>

      <Card title="Contrôles d’import" variant="role" badge={<Badge variant="neutral">{controles.length}</Badge>}>
        {controles.length === 0 ? <Vide message="Aucun contrôle d’import disponible." /> : (
          <TableSimple colonnes={['Fichier', 'Statut', 'SHA-256', 'Rapport', 'Date']}>
            {controles.map((c: any, i: number) => (
              <tr key={c.id || i}>
                <td className={classesTable.td}>{c.fichier_nom || c.nom || '—'}</td>
                <td className={classesTable.td}>{c.statut || '—'}</td>
                <td className={`${classesTable.td} font-mono text-xs`}>{c.sha256 ? `${String(c.sha256).slice(0, 16)}…` : '—'}</td>
                <td className={`${classesTable.td} text-xs max-w-[420px]`}>
                  {c.rapport_controle ? <pre className="whitespace-pre-wrap font-mono text-[11px]">{JSON.stringify(c.rapport_controle, null, 2).slice(0, 900)}</pre> : JSON.stringify(c).slice(0, 300)}
                </td>
                <td className={classesTable.td}>{formatDateHeure(c.created_at)}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>
    </div>
  )
}

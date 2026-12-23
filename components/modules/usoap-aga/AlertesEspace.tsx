'use client'

// components/modules/usoap-aga/AlertesEspace.tsx
// Espace 10 — Surveillance continue & alertes déterministes : évaluation des
// règles paramétrées, création manuelle, traitement humain et seuils.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES } from '@/lib/usoap/constantes'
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

export function AlertesEspace({ cycleId, estAdmin }: EspaceUsoapProps) {
  const [alertes, setAlertes] = useState<any[]>([])
  const [seuils, setSeuils] = useState<any>({ ei_ec_bas: 60, baisse_ei_points: 5, jours_retard: 0, couverture_min: 50 })
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [filtreStatut, setFiltreStatut] = useState('')
  const [filtreGravite, setFiltreGravite] = useState('')
  const [afficherToutes, setAfficherToutes] = useState(false)

  const [titre, setTitre] = useState('')
  const [detail, setDetail] = useState('')
  const [gravite, setGravite] = useState('avertissement')
  const [typeAlerte, setTypeAlerte] = useState('autre')
  const [ecCode, setEcCode] = useState('')
  const [strategique, setStrategique] = useState(true)

  const charger = useCallback(async () => {
    if (!cycleId) { setChargement(false); return }
    setChargement(true)
    setErreur('')
    try {
      const params = new URLSearchParams({ cycle_id: cycleId })
      if (filtreStatut) params.set('statut', filtreStatut)
      if (filtreGravite) params.set('gravite', filtreGravite)
      const [a, s] = await Promise.all([
        appelApi<any>(`alertes?${params.toString()}`),
        appelApi<any>('alertes/seuils'),
      ])
      setAlertes(a?.items ?? [])
      if (s) setSeuils(s)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, filtreStatut, filtreGravite])

  useEffect(() => { charger() }, [charger])

  const evaluer = async () => {
    if (!cycleId) return
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('alertes/evaluer', 'POST', { cycle_id: cycleId })
      setMessage(`Évaluation terminée : ${r?.nb_creees ?? 0} alerte(s) créée(s), ${r?.nb_resolues ?? 0} résolue(s) automatiquement, ${r?.nb_ignorees_doublons ?? 0} doublon(s) ignoré(s).`)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const enregistrerSeuils = async (e: React.FormEvent) => {
    e.preventDefault()
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>('alertes/seuils', 'PATCH', {
        ei_ec_bas: Number(seuils.ei_ec_bas),
        baisse_ei_points: Number(seuils.baisse_ei_points),
        jours_retard: Number(seuils.jours_retard),
        couverture_min: Number(seuils.couverture_min),
      })
      setMessage('Seuils d’alerte enregistrés.')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const creerManuelle = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cycleId || !titre.trim()) { setErreur('Titre et cycle requis.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>('alertes', 'POST', {
        cycle_id: cycleId,
        type_alerte: typeAlerte,
        gravite,
        niveau_strategique: strategique,
        titre: titre.trim(),
        detail: detail || null,
        ec_code: ecCode || null,
      })
      setMessage('Alerte manuelle créée.')
      setTitre(''); setDetail(''); setEcCode('')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const traiter = async (id: string, statut: 'en_revue' | 'resolue' | 'ignoree') => {
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      await envoyerJson<any>(`alertes/${id}/traiter`, 'POST', { statut })
      setMessage(`Alerte mise à jour : ${statut}.`)
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  if (!cycleId) return <Card variant="role"><Vide message="Aucun cycle sélectionné." /></Card>

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="Évaluation déterministe des alertes" subtitle="Règles sur les données réelles : retards, non-acceptations, déficiences persistantes, EC sous seuil, PPQ non satisfaisantes, preuves manquantes, baisse d’EI" variant="role">
        <div className="flex flex-wrap gap-2 items-end">
          {estAdmin ? (
            <button type="button" className="btn btn-primary" disabled={envoi} onClick={evaluer}>
              {envoi ? 'Évaluation…' : 'Évaluer les règles maintenant'}
            </button>
          ) : (
            <span className="text-xs text-foreground/60">Les règles sont évaluées automatiquement (cron) et par l’administrateur.</span>
          )}
          <span className="text-xs text-foreground/60">Les alertes stratégiques alimentent l’espace DG (niveau_strategique).</span>
        </div>
      </Card>

      <Card title="Seuils d’alerte" variant="role">
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand">Configurer les seuils</summary>
          <form onSubmit={enregistrerSeuils} className="mt-3 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <Champ label="EI par EC bas (≤ %)">
            <input type="number" className={classesInput} disabled={!estAdmin} value={seuils.ei_ec_bas ?? 60} onChange={e => setSeuils({ ...seuils, ei_ec_bas: e.target.value })} />
          </Champ>
          <Champ label="Baisse EI (points)">
            <input type="number" step="0.1" className={classesInput} disabled={!estAdmin} value={seuils.baisse_ei_points ?? 5} onChange={e => setSeuils({ ...seuils, baisse_ei_points: e.target.value })} />
          </Champ>
          <Champ label="Jours de retard">
            <input type="number" className={classesInput} disabled={!estAdmin} value={seuils.jours_retard ?? 0} onChange={e => setSeuils({ ...seuils, jours_retard: e.target.value })} />
          </Champ>
          <Champ label="Couverture minimale (%)">
            <input type="number" className={classesInput} disabled={!estAdmin} value={seuils.couverture_min ?? 50} onChange={e => setSeuils({ ...seuils, couverture_min: e.target.value })} />
          </Champ>
          <div>
            {estAdmin
              ? <button type="submit" className="btn btn-secondary" disabled={envoi}>Enregistrer</button>
              : <span className="text-[11px] text-warning font-medium">Seuils réservés à l’admin</span>}
          </div>
          </form>
        </details>
      </Card>

      <Card title="Créer une alerte manuelle" variant="role">
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand">Ouvrir le formulaire d’alerte manuelle</summary>
          <form onSubmit={creerManuelle} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Titre *">
            <input className={classesInput} value={titre} onChange={e => setTitre(e.target.value)} required />
          </Champ>
          <Champ label="Gravité">
            <select className={classesInput} value={gravite} onChange={e => setGravite(e.target.value)}>
              <option value="info">Info</option>
              <option value="avertissement">Avertissement</option>
              <option value="majeure">Majeure</option>
              <option value="critique">Critique</option>
            </select>
          </Champ>
          <Champ label="Type">
            <select className={classesInput} value={typeAlerte} onChange={e => setTypeAlerte(e.target.value)}>
              <option value="autre">Autre</option>
              <option value="pac_retard">PAC en retard</option>
              <option value="pac_non_accepte">PAC non accepté</option>
              <option value="deficience_persistante">Déficience persistante</option>
              <option value="ec_difficulte">EC en difficulté</option>
              <option value="ppq_non_satisfaisante">PPQ non satisfaisante</option>
              <option value="preuve_efficacite_manquante">Preuve d’efficacité manquante</option>
              <option value="evolution_ei_defavorable">Évolution défavorable de l’EI</option>
            </select>
          </Champ>
          <Champ label="EC (optionnel)">
            <select className={classesInput} value={ecCode} onChange={e => setEcCode(e.target.value)}>
              <option value="">— Aucun —</option>
              {EC_CODES.map(ec => <option key={ec} value={ec}>{ec}</option>)}
            </select>
          </Champ>
          <div className="md:col-span-3">
            <Champ label="Détail">
              <textarea className={classesTextarea} value={detail} onChange={e => setDetail(e.target.value)} />
            </Champ>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={strategique} onChange={e => setStrategique(e.target.checked)} />
            Alerte stratégique (visible DG)
          </label>
          <div className="md:col-span-4">
            <button type="submit" className="btn btn-primary" disabled={envoi || !titre.trim()}>Créer l’alerte</button>
          </div>
          </form>
        </details>
      </Card>

      <Card title="Alertes du cycle" variant="role" badge={<Badge variant="neutral">{alertes.length}</Badge>}>
        <div className="flex flex-wrap gap-2 mb-3">
          <select className={classesInput} style={{ maxWidth: 200 }} value={filtreStatut} onChange={e => setFiltreStatut(e.target.value)} aria-label="Filtrer les alertes par statut">
            <option value="">Tous statuts</option>
            <option value="nouvelle">Nouvelle</option>
            <option value="en_revue">En revue</option>
            <option value="resolue">Résolue</option>
            <option value="ignoree">Ignorée</option>
          </select>
          <select className={classesInput} style={{ maxWidth: 200 }} value={filtreGravite} onChange={e => setFiltreGravite(e.target.value)} aria-label="Filtrer les alertes par gravité">
            <option value="">Toutes gravités</option>
            <option value="info">Info</option>
            <option value="avertissement">Avertissement</option>
            <option value="majeure">Majeure</option>
            <option value="critique">Critique</option>
          </select>
        </div>
        {chargement ? <Chargement /> : alertes.length === 0 ? <Vide message="Aucune alerte pour ce filtre." /> : (
          <>
          <TableSimple colonnes={['Créée le', 'Gravité', 'Type', 'EC', 'Titre / détail', 'Statut', 'Stratégique', 'Actions']}>
            {(afficherToutes ? alertes : alertes.slice(0, 10)).map((a: any) => (
              <tr key={a.id}>
                <td className={classesTable.td}>{formatDateHeure(a.created_at)}</td>
                <td className={classesTable.td}><Badge variant={a.gravite === 'critique' ? 'danger' : a.gravite === 'majeure' ? 'warning' : 'neutral'}>{a.gravite}</Badge></td>
                <td className={classesTable.td}>{a.type_alerte}</td>
                <td className={classesTable.td}>{a.ec_code || '—'}</td>
                <td className={`${classesTable.td} max-w-[360px]`}>
                  <div className="font-medium">{a.titre}</div>
                  <div className="text-xs text-foreground/60">{texteCourt(a.detail, 180)}</div>
                </td>
                <td className={classesTable.td}><Badge variant={a.statut === 'nouvelle' ? 'danger' : a.statut === 'en_revue' ? 'warning' : a.statut === 'resolue' ? 'success' : 'neutral'}>{a.statut}</Badge></td>
                <td className={classesTable.td}>{a.niveau_strategique ? 'Oui' : 'Non'}</td>
                <td className={classesTable.td}>
                  {estAdmin ? (
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className="btn btn-secondary btn-sm" disabled={envoi} onClick={() => traiter(a.id, 'en_revue')}>En revue</button>
                      <button type="button" className="btn btn-success btn-sm" disabled={envoi} onClick={() => traiter(a.id, 'resolue')}>Résoudre</button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={envoi} onClick={() => traiter(a.id, 'ignoree')}>Ignorer</button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-warning font-medium">Traitement réservé à l’admin</span>
                  )}
                </td>
              </tr>
            ))}
          </TableSimple>
          {!afficherToutes && alertes.length > 10 && (
            <div className="mt-3">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAfficherToutes(true)}>
                Afficher les {alertes.length - 10} autre(s) alerte(s)
              </button>
            </div>
          )}
          </>
        )}
      </Card>
    </div>
  )
}

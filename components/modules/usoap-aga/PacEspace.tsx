'use client'

// components/modules/usoap-aga/PacEspace.tsx
// Espace 8 — PAC OACI : couverture multi-PQ / multi-déficiences / multi-
// structures, soumission OACI distincte de la mise en œuvre, 6 étapes
// ordonnées avec preuves validées, historique humain.

import React, { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { EC_CODES, EC_LIBELLES, ETAPES_PAC, ETAPES_PAC_LIBELLES, STATUTS_SOUMISSION_PAC_LIBELLES } from '@/lib/usoap/constantes'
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
  SelecteurMultiplePq,
  TableSimple,
  classesTable,
  texteCourt,
  Vide,
} from './helpers'

function CartePac({
  pac,
  preuves,
  structures,
  pq,
  estAdmin,
  onRafraichir,
  setErreur,
  setMessage,
}: {
  pac: any
  preuves: any[]
  structures: any[]
  pq: any[]
  estAdmin: boolean
  onRafraichir: () => Promise<void> | void
  setErreur: (s: string) => void
  setMessage: (s: string) => void
}) {
  const [occupe, setOccupe] = useState(false)
  const [preuveId, setPreuveId] = useState('')
  const [etapePreuve, setEtapePreuve] = useState('mise_en_oeuvre_demontree')
  const [evenements, setEvenements] = useState<any[] | null>(null)
  const [actionLibelle, setActionLibelle] = useState('')
  const [actionDescription, setActionDescription] = useState('')
  const [actionStructure, setActionStructure] = useState('')
  const [actionDebut, setActionDebut] = useState('')
  const [actionFin, setActionFin] = useState('')
  const [actionStatut, setActionStatut] = useState('planifiee')
  const [actionEnCours, setActionEnCours] = useState(false)

  const executer = async (fn: () => Promise<any>, succes?: string) => {
    setOccupe(true); setErreur(''); setMessage('')
    try {
      await fn()
      if (succes) setMessage(succes)
      await onRafraichir()
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setOccupe(false)
    }
  }

  const soumettre = () => executer(
    () => envoyerJson<any>(`pac/${pac.id}/soumettre`, 'POST', { date_soumission: new Date().toISOString().slice(0, 10) }),
    `PAC ${pac.reference} soumis à l’OACI (en attente d’évaluation).`,
  )

  const decision = (decision: 'accepte' | 'retourne_complement' | 'rejete') => {
    let reference: string | null = pac.reference_oaci || null
    if (decision === 'accepte') {
      reference = typeof window !== 'undefined' ? window.prompt('Référence OACI d’acceptation :', pac.reference_oaci || '') : null
      if (!reference) { setErreur('L’acceptation OACI exige une référence OACI.'); return }
    }
    const commentaire = typeof window !== 'undefined' ? window.prompt('Commentaire (optionnel) :', '') : ''
    return executer(
      () => envoyerJson<any>(`pac/${pac.id}/decision-oaci`, 'POST', {
        decision,
        reference_oaci: reference,
        commentaire: commentaire || null,
        date_evaluation: new Date().toISOString().slice(0, 10),
      }),
      `Décision OACI enregistrée : ${decision}.`,
    )
  }

  const atteindre = (etape: string, ordre: number) => {
    let niveau = 'interne'
    let reference: string | null = null
    if (['mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue'].includes(etape)) {
      const choix = typeof window !== 'undefined'
        ? window.prompt('Niveau de validation de cette étape (interne / officielle_oaci) :', 'interne')
        : 'interne'
      if (choix === null) return
      niveau = choix === 'officielle_oaci' ? 'officielle_oaci' : 'interne'
      if (niveau === 'officielle_oaci') {
        reference = typeof window !== 'undefined' ? window.prompt('Référence OACI :', pac.reference_oaci || '') : null
        if (!reference) { setErreur('La validation officielle OACI exige une référence OACI.'); return }
      }
    }
    const commentaire = typeof window !== 'undefined' ? window.prompt('Commentaire (optionnel) :', '') : ''
    return executer(
      () => envoyerJson<any>(`pac/${pac.id}/etapes/${etape}`, 'POST', {
        statut: 'atteinte',
        commentaire: commentaire || null,
        niveau_validation: niveau,
        reference_oaci: reference,
        date_atteinte: new Date().toISOString().slice(0, 10),
      }),
      `Étape « ${ETAPES_PAC_LIBELLES[etape as keyof typeof ETAPES_PAC_LIBELLES] || etape} » atteinte (ordre ${ordre}).`,
    )
  }

  const nonApplicable = (etape: string) => {
    const motif = typeof window !== 'undefined' ? window.prompt('Motif obligatoire (non applicable) :', '') : null
    if (!motif) { setErreur('Le statut non applicable exige un motif.'); return }
    return executer(
      () => envoyerJson<any>(`pac/${pac.id}/etapes/${etape}`, 'POST', { statut: 'non_applicable', commentaire: motif }),
      `Étape « ${etape} » marquée non applicable.`,
    )
  }

  const lierPreuve = () => {
    if (!preuveId) { setErreur('Sélectionnez une preuve validée.'); return }
    return executer(
      () => envoyerJson<any>(`pac/${pac.id}/preuves`, 'POST', { etape: etapePreuve, preuve_id: preuveId, role: 'preuve_principale' }),
      `Preuve liée à l’étape ${etapePreuve}.`,
    )
  }

  const voirHistorique = async () => {
    setOccupe(true); setErreur('')
    try {
      const r = await appelApi<any>(`pac/${pac.id}/historique`)
      setEvenements(r?.evenements ?? [])
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setOccupe(false)
    }
  }

  const ajouterAction = (e: React.FormEvent) => {
    e.preventDefault()
    if (!actionLibelle.trim()) { setErreur('Le libellé de l’action est obligatoire.'); return }
    setActionEnCours(true)
    executer(
      () => envoyerJson<any>(`pac/${pac.id}/actions`, 'POST', {
        libelle: actionLibelle.trim(),
        description: actionDescription.trim() || null,
        structure_id: actionStructure || null,
        date_debut_prevue: actionDebut || null,
        date_fin_prevue: actionFin || null,
        statut: actionStatut,
      }),
      'Action correctrice ajoutée au PAC.',
    ).then(() => {
      setActionLibelle(''); setActionDescription(''); setActionDebut(''); setActionFin(''); setActionStatut('planifiee')
    }).finally(() => setActionEnCours(false))
  }

  const changerStatutAction = (actionId: string, statut: string) => {
    setActionEnCours(true)
    executer(
      () => envoyerJson<any>(`pac/${pac.id}/actions/${actionId}`, 'PATCH', { statut }),
      'Statut de l’action correctrice mis à jour.',
    ).finally(() => setActionEnCours(false))
  }

  const etapes = [...(pac.etapes ?? [])].sort((a: any, b: any) => (a.ordre || 0) - (b.ordre || 0))
  const actions = [...(pac.actions ?? [])].sort((a: any, b: any) => (a.ordre || 0) - (b.ordre || 0))
  const statutSoumission = pac.statut_soumission_oaci
  const preuveParId = new Map(preuves.map((p: any) => [p.id, p]))
  const structureParId = new Map(structures.map((s: any) => [s.id, s.nom]))
  const pqParId = new Map(pq.map((p: any) => [p.pq_id, p]))
  const libellePq = (pac.pq_ids ?? []).map((id: string) => {
    const p = pqParId.get(id) as any
    return p?.numero_affiche || id
  }).join(', ')

  return (
    <Card
      title={`${pac.reference} — ${pac.titre}`}
      subtitle={`EC principal ${pac.ec_principal} • Échéance ${formatDate(pac.echeance_cible)} • Structure ${pac.structure?.nom || 'non affectée'}`}
      variant="level"
      levelColor={pac.statut_mise_en_oeuvre === 'annule' ? 'danger' : etapes.some((e: any) => e.etape === 'deficience_resolue' && e.statut === 'atteinte') ? 'success' : statutSoumission === 'accepte' ? 'primary' : 'warning'}
      badge={<Badge variant={statutSoumission === 'accepte' ? 'success' : statutSoumission === 'rejete' || statutSoumission === 'retourne_complement' ? 'warning' : 'neutral'}>{STATUTS_SOUMISSION_PAC_LIBELLES[statutSoumission as keyof typeof STATUTS_SOUMISSION_PAC_LIBELLES] || statutSoumission}</Badge>}
    >
      <details className="group">
        <summary className="cursor-pointer list-none rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm font-medium text-brand hover:border-brand/40">
          Ouvrir le PAC — {etapes.filter((e: any) => e.statut === 'atteinte').length}/6 étape(s) atteinte(s), {actions.length} action(s), {pac.preuves?.length ?? 0} preuve(s) liée(s)
        </summary>
        <div className="space-y-4 mt-3">
        {pac.description && <p className="text-sm text-foreground/80 whitespace-pre-wrap">{pac.description}</p>}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
          <div className="rounded border border-border p-2"><span className="text-foreground/55">Origine :</span> {pac.origine}</div>
          <div className="rounded border border-border p-2"><span className="text-foreground/55">PQ couverte(s) :</span> {pac.pq_ids?.length ?? 0}{libellePq ? ` — ${libellePq}` : ''}</div>
          <div className="rounded border border-border p-2"><span className="text-foreground/55">Déficiences :</span> {pac.liens_deficiences?.length ?? 0}</div>
          <div className="rounded border border-border p-2"><span className="text-foreground/55">Mise en œuvre :</span> {pac.statut_mise_en_oeuvre}</div>
          <div className="rounded border border-border p-2"><span className="text-foreground/55">Soumis le :</span> {formatDate(pac.date_soumission)}</div>
          <div className="rounded border border-border p-2"><span className="text-foreground/55">Accepté le :</span> {formatDate(pac.date_acceptation)}</div>
          <div className="rounded border border-border p-2 col-span-2"><span className="text-foreground/55">Référence OACI :</span> {pac.reference_oaci || '—'}</div>
        </div>

        <div>
          <h4 className="text-sm font-semibold mb-2">6 étapes de mise en œuvre (ordonnées)</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {ETAPES_PAC.map((etape, index) => {
              const e = etapes.find((x: any) => x.etape === etape)
              const statut = e?.statut || 'a_faire'
              const precedente = index > 0 ? etapes.find((x: any) => x.etape === ETAPES_PAC[index - 1]) : null
              const precedenteOk = index === 0 || ['atteinte', 'non_applicable'].includes(precedente?.statut)
              return (
                <div key={etape} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2">
                  <div>
                    <div className="text-sm font-medium">{index + 1}. {ETAPES_PAC_LIBELLES[etape]}</div>
                    <div className="text-[11px] text-foreground/55">
                      Statut : {statut}
                      {e?.date_atteinte ? ` • atteinte le ${formatDate(e.date_atteinte)}` : ''}
                      {e?.niveau_validation ? ` • ${e.niveau_validation}` : ''}
                    </div>
                  </div>
                  {statut !== 'atteinte' && statut !== 'non_applicable' && (
                    ['mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue'].includes(etape) && !estAdmin
                      ? <span className="text-[11px] text-warning font-medium">Validation admin requise</span>
                      : (
                        <div className="flex gap-1">
                          <button type="button" className="btn btn-success btn-sm" disabled={occupe || !precedenteOk} onClick={() => atteindre(etape, index + 1)}>
                            Atteindre
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={occupe} onClick={() => nonApplicable(etape)}>
                            N/A
                          </button>
                        </div>
                      )
                  )}
                  {statut === 'atteinte' && <Badge variant="success">Atteinte</Badge>}
                  {statut === 'non_applicable' && <Badge variant="neutral">Non applicable</Badge>}
                </div>
              )
            })}
          </div>
        </div>

        <div className="rounded-lg border border-border p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">Plan d’actions correctrices ({actions.length})</h4>
            <Badge variant={actions.some((a: any) => a.statut === 'verifiee') ? 'success' : actions.some((a: any) => a.statut === 'en_cours') ? 'warning' : 'neutral'}>
              {actions.filter((a: any) => ['realisee', 'verifiee'].includes(a.statut)).length}/{actions.length} réalisée(s)
            </Badge>
          </div>
          {actions.length === 0 ? (
            <div className="text-xs text-foreground/55">Aucune action correctrice détaillée pour ce PAC.</div>
          ) : (
            <div className="space-y-1">
              {actions.map((a: any, index: number) => (
                <div key={a.id} className="rounded border border-border px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-foreground">
                        <span className="text-foreground/50 mr-1">{a.ordre ?? index + 1}.</span>{a.libelle}
                      </div>
                      {a.description && <div className="text-xs text-foreground/65 mt-0.5 whitespace-pre-wrap">{a.description}</div>}
                      <div className="text-[11px] text-foreground/55 mt-1 flex flex-wrap gap-3">
                        <span>Bureau : {a.structure_id ? (structureParId.get(a.structure_id) || '—') : '—'}</span>
                        <span>Début prévu : {formatDate(a.date_debut_prevue)}</span>
                        <span>Fin prévue : {formatDate(a.date_fin_prevue)}</span>
                        <span>Fin réelle : {formatDate(a.date_fin_reelle)}</span>
                      </div>
                    </div>
                    <select
                      className={classesInput}
                      style={{ maxWidth: 160 }}
                      value={a.statut}
                      disabled={actionEnCours}
                      onChange={e => changerStatutAction(a.id, e.target.value)}
                      aria-label={`Statut de l’action ${a.ordre ?? index + 1}`}
                    >
                      <option value="planifiee">Planifiée</option>
                      <option value="en_cours">En cours</option>
                      <option value="realisee">Réalisée</option>
                      <option value="verifiee">Vérifiée</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer text-brand font-medium">Ajouter une action correctrice</summary>
            <form onSubmit={ajouterAction} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
              <div className="md:col-span-2">
                <Champ label="Libellé *">
                  <input className={classesInput} value={actionLibelle} onChange={e => setActionLibelle(e.target.value)} placeholder="Action à mettre en œuvre…" required />
                </Champ>
              </div>
              <Champ label="Bureau / structure">
                <select className={classesInput} value={actionStructure} onChange={e => setActionStructure(e.target.value)}>
                  <option value="">— Aucune —</option>
                  {structures.map((s: any) => <option key={s.id} value={s.id}>{s.nom}</option>)}
                </select>
              </Champ>
              <Champ label="Statut">
                <select className={classesInput} value={actionStatut} onChange={e => setActionStatut(e.target.value)}>
                  <option value="planifiee">Planifiée</option>
                  <option value="en_cours">En cours</option>
                  <option value="realisee">Réalisée</option>
                  <option value="verifiee">Vérifiée</option>
                </select>
              </Champ>
              <Champ label="Début prévu">
                <input type="date" className={classesInput} value={actionDebut} onChange={e => setActionDebut(e.target.value)} />
              </Champ>
              <Champ label="Fin prévue">
                <input type="date" className={classesInput} value={actionFin} onChange={e => setActionFin(e.target.value)} />
              </Champ>
              <div className="md:col-span-2">
                <Champ label="Description / preuves attendues">
                  <input className={classesInput} value={actionDescription} onChange={e => setActionDescription(e.target.value)} />
                </Champ>
              </div>
              <div className="md:col-span-4">
                <button type="submit" className="btn btn-secondary btn-sm" disabled={actionEnCours || !actionLibelle.trim()}>
                  {actionEnCours ? 'Enregistrement…' : 'Ajouter l’action'}
                </button>
              </div>
            </form>
          </details>
        </div>

        <div className="rounded-lg border border-border p-3 space-y-2">
          <h4 className="text-sm font-semibold">Preuves liées aux étapes</h4>
          {(pac.preuves ?? []).length === 0 ? <div className="text-xs text-foreground/55">Aucune preuve liée.</div> : (
            <ul className="text-xs space-y-1">
              {(pac.preuves ?? []).map((pp: any) => (
                <li key={pp.id || `${pp.etape}-${pp.preuve_id}`}>
                  <Badge variant="neutral">{pp.etape}</Badge>{' '}
                  {preuveParId.get(pp.preuve_id)?.document?.titre || preuveParId.get(pp.preuve_id)?.extrait_texte?.slice(0, 60) || `Preuve ${String(pp.preuve_id).slice(0, 8)}`}
                  {' '}({preuveParId.get(pp.preuve_id)?.etat_validation || 'état inconnu'})
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
            <Champ label="Preuve validée">
              <select className={classesInput} value={preuveId} onChange={e => setPreuveId(e.target.value)}>
                <option value="">— Sélectionner —</option>
                {preuves.map((p: any) => <option key={p.id} value={p.id}>{texteCourt(p.document?.titre || p.extrait_texte || p.id, 70)}</option>)}
              </select>
            </Champ>
            <Champ label="Étape">
              <select className={classesInput} value={etapePreuve} onChange={e => setEtapePreuve(e.target.value)}>
                {ETAPES_PAC.map(et => <option key={et} value={et}>{ETAPES_PAC_LIBELLES[et]}</option>)}
              </select>
            </Champ>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" disabled={occupe || !preuveId} onClick={lierPreuve}>Lier la preuve</button>
            </div>
          </div>
          <p className="text-[11px] text-foreground/55">Les étapes 4, 5 et 6 exigent au moins une preuve validée liée à l’étape.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {estAdmin && (statutSoumission === 'non_soumis' || statutSoumission === 'retourne_complement') && (
            <button type="button" className="btn btn-primary btn-sm" disabled={occupe} onClick={soumettre}>Soumettre à l’OACI</button>
          )}
          {estAdmin && statutSoumission === 'soumis_en_attente' && (
            <>
              <button type="button" className="btn btn-success btn-sm" disabled={occupe} onClick={() => decision('accepte')}>Accepté par l’OACI</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={occupe} onClick={() => decision('retourne_complement')}>Retourné pour complément</button>
              <button type="button" className="btn btn-danger btn-sm" disabled={occupe} onClick={() => decision('rejete')}>Rejeté</button>
            </>
          )}
          {!estAdmin && statutSoumission !== 'accepte' && (
            <span className="text-[11px] text-warning font-medium">Soumission/décision OACI réservée à l’administrateur ANACIM.</span>
          )}
          <button type="button" className="btn btn-secondary btn-sm" disabled={occupe} onClick={voirHistorique}>Historique</button>
        </div>

        {evenements && (
          <div className="rounded-lg border border-border p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold">Historique du PAC</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEvenements(null)}>Fermer</button>
            </div>
            {evenements.length === 0 ? <div className="text-xs text-foreground/55">Aucun événement.</div> : (
              <ul className="text-xs space-y-1 max-h-60 overflow-y-auto">
                {evenements.map((ev: any) => (
                  <li key={ev.id} className="border-b border-border/50 pb-1">
                    <span className="font-semibold">{ev.type_evenement}</span> — {formatDateHeure(ev.created_at)}
                    {ev.motif ? ` — ${ev.motif}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        </div>
      </details>
    </Card>
  )
}

export function PacEspace({ cycleId, cycle, estAdmin }: EspaceUsoapProps) {
  const editionId = cycle?.edition_id || ''
  const [pacs, setPacs] = useState<any[]>([])
  const [structures, setStructures] = useState<any[]>([])
  const [deficiences, setDeficiences] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [preuves, setPreuves] = useState<any[]>([])
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [reference, setReference] = useState('')
  const [titre, setTitre] = useState('')
  const [description, setDescription] = useState('')
  const [origine, setOrigine] = useState('audit_oaci')
  const [ecPrincipal, setEcPrincipal] = useState('EC-1')
  const [echeance, setEcheance] = useState('')
  const [structureId, setStructureId] = useState('')
  const [pqSelection, setPqSelection] = useState<string[]>([])
  const [recherchePq, setRecherchePq] = useState('')
  const [defSelection, setDefSelection] = useState<string[]>([])
  const [filtrePac, setFiltrePac] = useState('')
  const [filtreEcPac, setFiltreEcPac] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const [st, pr] = await Promise.all([
        appelApi<any>('structures'),
        appelApi<any>('preuves?etat=validee'),
      ])
      setStructures(st?.items ?? [])
      setPreuves(pr?.items ?? [])
      if (cycleId) {
        const [pa, de, p] = await Promise.all([
          appelApi<any>(`pac?cycle_id=${encodeURIComponent(cycleId)}`),
          appelApi<any>(`deficiences?cycle_id=${encodeURIComponent(cycleId)}`),
          editionId ? appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`) : Promise.resolve({ items: [] }),
        ])
        setPacs(pa?.items ?? [])
        setDeficiences(de?.items ?? [])
        setPq(p?.items ?? [])
      } else {
        setPacs([]); setDeficiences([]); setPq([])
      }
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, editionId])

  useEffect(() => { charger() }, [charger])

  const creer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cycleId) { setErreur('Sélectionnez un cycle.'); return }
    if (!titre.trim()) { setErreur('Le titre du PAC est obligatoire.'); return }
    if (pqSelection.length === 0 && defSelection.length === 0) { setErreur('Un PAC doit couvrir au moins une PQ ou une déficience.'); return }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const r = await envoyerJson<any>('pac', 'POST', {
        cycle_id: cycleId,
        reference: reference.trim() || null,
        titre: titre.trim(),
        description: description || null,
        origine,
        ec_principal: ecPrincipal,
        echeance_cible: echeance || null,
        responsable_structure_id: structureId || null,
        pq_ids: pqSelection,
        deficience_ids: defSelection,
        structures: structureId ? [{ structureId, role: 'responsable' }] : [],
      })
      setMessage(`PAC ${r?.reference || ''} créé avec ses 6 étapes.`)
      setReference(''); setTitre(''); setDescription(''); setEcheance(''); setPqSelection([]); setDefSelection([])
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  if (!cycleId) return <Card variant="role"><Vide message="Aucun cycle sélectionné." /></Card>

  const pacsFiltres = pacs.filter((p: any) => {
    if (filtreEcPac && p.ec_principal !== filtreEcPac) return false
    const q = filtrePac.toLowerCase().trim()
    if (!q) return true
    return `${p.reference || ''} ${p.titre || ''} ${p.ec_principal || ''}`.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-4">
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}
      {message && <BlocSucces message={message} />}

      <Card title="Créer un PAC OACI" subtitle="Plan d’actions correctives multi-PQ, multi-déficiences et multi-structures" variant="role">
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand">Déplier le formulaire de création de PAC</summary>
          <form onSubmit={creer} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Référence (auto si vide)">
            <input className={classesInput} value={reference} onChange={e => setReference(e.target.value)} placeholder="PAC-AGA-001" />
          </Champ>
          <div className="md:col-span-2">
            <Champ label="Titre *">
              <input className={classesInput} value={titre} onChange={e => setTitre(e.target.value)} required />
            </Champ>
          </div>
          <Champ label="EC principal">
            <select className={classesInput} value={ecPrincipal} onChange={e => setEcPrincipal(e.target.value)}>
              {EC_CODES.map(ec => <option key={ec} value={ec}>{ec} — {EC_LIBELLES[ec]}</option>)}
            </select>
          </Champ>
          <Champ label="Origine">
            <select className={classesInput} value={origine} onChange={e => setOrigine(e.target.value)}>
              <option value="audit_oaci">Audit OACI</option>
              <option value="mission_icvm">Mission ICVM</option>
              <option value="evaluation_interne">Évaluation interne</option>
              <option value="revue_documentaire">Revue documentaire</option>
              <option value="autre">Autre</option>
            </select>
          </Champ>
          <Champ label="Échéance cible">
            <input type="date" className={classesInput} value={echeance} onChange={e => setEcheance(e.target.value)} />
          </Champ>
          <Champ label="Structure responsable">
            <select className={classesInput} value={structureId} onChange={e => setStructureId(e.target.value)}>
              <option value="">— Aucune —</option>
              {structures.map((s: any) => <option key={s.id} value={s.id}>{s.nom}</option>)}
            </select>
          </Champ>
          <div className="md:col-span-4">
            <Champ label="Description">
              <textarea className={classesTextarea} value={description} onChange={e => setDescription(e.target.value)} />
            </Champ>
          </div>
          <div className="md:col-span-2">
            <Champ label={`PQ couvertes (${pqSelection.length})`}>
              <input className={classesInput} placeholder="Filtrer les PQ…" value={recherchePq} onChange={e => setRecherchePq(e.target.value)} />
              <div className="mt-2">
                <SelecteurMultiplePq pq={pq} selection={pqSelection} onChange={setPqSelection} recherche={recherchePq} />
              </div>
            </Champ>
          </div>
          <div className="md:col-span-2">
            <Champ label={`Déficiences couvertes (${defSelection.length})`}>
              <div className="rounded-lg border border-border max-h-64 overflow-y-auto divide-y divide-border/60">
                {deficiences.length === 0 && <div className="px-3 py-2 text-xs text-foreground/55">Aucune déficience dans ce cycle.</div>}
                {deficiences.map((d: any) => (
                  <label key={d.id} className="flex items-start gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/30">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={defSelection.includes(d.id)}
                      onChange={() => setDefSelection(prev => prev.includes(d.id) ? prev.filter(x => x !== d.id) : [...prev, d.id])}
                    />
                    <span>
                      <span className="font-semibold text-foreground">{d.ec_code}</span> — {texteCourt(d.libelle, 110)}
                    </span>
                  </label>
                ))}
              </div>
            </Champ>
          </div>
          <div className="md:col-span-4">
            <button type="submit" className="btn btn-primary" disabled={envoi}>{envoi ? 'Création…' : 'Créer le PAC'}</button>
          </div>
          </form>
        </details>
      </Card>

      {chargement ? <Chargement /> : pacs.length === 0 ? (
        <Card variant="role"><Vide message="Aucun PAC enregistré pour ce cycle." /></Card>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input className={classesInput} style={{ maxWidth: 280 }} placeholder="Rechercher un PAC (référence, titre…)" value={filtrePac} onChange={e => setFiltrePac(e.target.value)} aria-label="Rechercher un PAC" />
            <select className={classesInput} style={{ maxWidth: 190 }} value={filtreEcPac} onChange={e => setFiltreEcPac(e.target.value)} aria-label="Filtrer par EC">
              <option value="">Tous les EC</option>
              {EC_CODES.map(ec => <option key={ec} value={ec}>{ec}</option>)}
            </select>
            <span className="text-sm text-foreground/60">{pacsFiltres.length} / {pacs.length} PAC affiché(s) — cliquez sur un PAC pour ouvrir son détail.</span>
          </div>
          {pacsFiltres.length === 0 ? <Vide message="Aucun PAC ne correspond aux filtres." /> : pacsFiltres.map((p: any) => (
            <CartePac
              key={p.id}
              pac={p}
              preuves={preuves}
              structures={structures}
              pq={pq}
              estAdmin={estAdmin}
              onRafraichir={charger}
              setErreur={setErreur}
              setMessage={setMessage}
            />
          ))}
        </div>
      )}
    </div>
  )
}

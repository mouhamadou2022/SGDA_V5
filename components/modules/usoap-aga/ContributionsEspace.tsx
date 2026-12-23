'use client'

// components/modules/usoap-aga/ContributionsEspace.tsx
// Espace transversal admin + inspecteur : demandes de correction, suggestions,
// demandes de preuves ciblées (par PQ, preuve, évaluation, PAC…), traçabilité
// complète et leçons apprises AERORISQ.

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  CIBLES_CONTRIBUTION,
  LIBELLES_STATUTS_CONTRIBUTION,
  LIBELLES_TYPES_DEMANDE_CONTRIBUTION,
  PRIORITES_CONTRIBUTION,
  TYPES_DEMANDE_CONTRIBUTION,
  type CibleContribution,
  type PrioriteContribution,
  type StatutContribution,
  type TypeDemandeContribution,
} from '@/lib/usoap/constantes'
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

const LIBELLES_CIBLES: Record<CibleContribution, string> = {
  pq: 'PQ / preuve attendue',
  preuve: 'Preuve',
  evaluation: 'Évaluation interne',
  document: 'Document',
  pac: 'PAC OACI',
  resultat_officiel: 'Résultat officiel',
  deficience: 'Déficience',
  referentiel: 'Référentiel',
  autre: 'Autre',
}

const ESPACE_CIBLE: Record<CibleContribution, string> = {
  pq: 'preuves',
  preuve: 'preuves',
  evaluation: 'evaluations',
  document: 'documents',
  pac: 'pac',
  resultat_officiel: 'cycles',
  deficience: 'cycles',
  referentiel: 'evolution',
  autre: 'gouvernance',
}

function badgePriorite(p: string) {
  return p === 'critique' || p === 'haute' ? 'danger' : p === 'moyenne' ? 'warning' : 'neutral'
}

function badgeStatut(s: string) {
  return s === 'appliquee' ? 'success' : s === 'refusee' ? 'danger' : s === 'cloturee' ? 'neutral' : 'warning'
}

function ContributionCard({
  item,
  estAdmin,
  utilisateurId,
  onRefresh,
  onErreur,
  onMessage,
  onNaviguer,
}: {
  item: any
  estAdmin: boolean
  utilisateurId: string
  onRefresh: () => Promise<void> | void
  onErreur: (s: string) => void
  onMessage: (s: string) => void
  onNaviguer: (espace: string) => void
}) {
  const [occupe, setOccupe] = useState(false)
  const [motifDecision, setMotifDecision] = useState('')
  const [lecon, setLecon] = useState(item.lecon_apprise || '')
  const [noteApplication, setNoteApplication] = useState('')
  const [commentaire, setCommentaire] = useState('')

  const executer = async (fn: () => Promise<any>, succes?: string) => {
    setOccupe(true); onErreur(''); onMessage('')
    try {
      await fn()
      if (succes) onMessage(succes)
      await onRefresh()
    } catch (e) {
      onErreur((e as Error).message)
    } finally {
      setOccupe(false)
    }
  }

  const decider = (decision: 'en_revue' | 'acceptee' | 'refusee' | 'cloturee') => executer(
    () => envoyerJson<any>(`contributions/${item.id}/decider`, 'POST', {
      decision,
      motif: motifDecision || null,
      lecon_apprise: (decision === 'acceptee' || decision === 'cloturee') ? (lecon || null) : null,
    }),
    `Contribution mise à jour : ${LIBELLES_STATUTS_CONTRIBUTION[decision as StatutContribution] || decision}.`,
  )

  const appliquer = () => executer(
    () => envoyerJson<any>(`contributions/${item.id}/appliquer`, 'POST', {
      note_application: noteApplication || null,
      lecon_apprise: lecon || null,
      correction_appliquee: noteApplication || null,
      regle_a_appliquer: lecon || null,
    }),
    'Contribution marquée appliquée. La leçon apprise est disponible pour AERORISQ.',
  )

  const commenter = () => {
    if (!commentaire.trim()) { onErreur('Saisissez un suivi avant de l’ajouter.'); return }
    return executer(
      () => envoyerJson<any>(`contributions/${item.id}/commenter`, 'POST', { message: commentaire.trim() }),
      'Suivi ajouté au journal de la contribution.',
    ).then(() => setCommentaire(''))
  }

  const peutAppliquer = ['ouverte', 'en_revue', 'acceptee'].includes(item.statut) && (estAdmin || item.demandeur_id === utilisateurId)
  const preuvesAttendues: string[] = Array.isArray(item.proposition?.preuves_attendues) ? item.proposition.preuves_attendues : []
  const actionsCap: any[] = Array.isArray(item.proposition?.actions_cap) ? item.proposition.actions_cap : []
  const propositionTexte: string = typeof item.proposition?.texte === 'string' ? item.proposition.texte : ''

  return (
    <Card
      title={`${item.titre}`}
      subtitle={`${LIBELLES_TYPES_DEMANDE_CONTRIBUTION[item.type_demande as TypeDemandeContribution] || item.type_demande} • ${item.cible_libelle || LIBELLES_CIBLES[item.cible_type as CibleContribution] || item.cible_type}${item.source_reference ? ` • Source : ${item.source_reference}` : ''}`}
      variant="level"
      levelColor={item.statut === 'refusee' ? 'danger' : item.statut === 'appliquee' ? 'success' : item.priorite === 'critique' || item.priorite === 'haute' ? 'warning' : 'primary'}
      badge={<Badge variant={badgeStatut(item.statut) as any}>{LIBELLES_STATUTS_CONTRIBUTION[item.statut as StatutContribution] || item.statut}</Badge>}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant={badgePriorite(item.priorite) as any}>Priorité {item.priorite}</Badge>
        {item.echeance && <Badge variant="neutral">Échéance {formatDate(item.echeance)}</Badge>}
        <span className="text-foreground/60">Demandeur : {item.demandeur_nom || item.demandeur_role || 'OACI / système'}</span>
        <span className="text-foreground/60">Créée le {formatDateHeure(item.created_at)}</span>
      </div>
      {(item.motif || propositionTexte) && (
        <p className="text-xs text-foreground/70 mt-1.5">{texteCourt(item.motif || propositionTexte, 220)}</p>
      )}
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-medium text-brand">Voir le détail, le journal et les actions</summary>
      <div className="space-y-3 text-sm mt-3">
        {item.motif && <p className="text-foreground/85 whitespace-pre-wrap">{item.motif}</p>}
        {preuvesAttendues.length > 0 && (
          <div>
            <div className="text-xs font-semibold uppercase text-foreground/60 mb-1">Preuves attendues</div>
            <ul className="list-disc list-inside text-sm text-foreground space-y-0.5">
              {preuvesAttendues.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          </div>
        )}
        {actionsCap.length > 0 && (
          <div>
            <div className="text-xs font-semibold uppercase text-foreground/60 mb-1">
              Actions correctrices du PAC ({actionsCap.length})
            </div>
            <ol className="space-y-1 text-xs text-foreground/85">
              {actionsCap.map((a: any, i: number) => (
                <li key={`${a.etape}-${i}`} className="rounded border border-border/70 px-2 py-1.5">
                  <span className="font-semibold">Étape {a.etape} :</span> {a.action}
                  <div className="text-[11px] text-foreground/60 mt-0.5">
                    {a.bureau ? `Bureau : ${a.bureau} • ` : ''}
                    {a.date_prevue ? `Échéance : ${a.date_prevue} • ` : ''}
                    {a.avancement ? `Avancement déclaré : ${a.avancement}` : ''}
                    {a.references_preuves ? ` • Preuves : ${texteCourt(a.references_preuves, 140)}` : ''}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
        {propositionTexte && (
          <div>
            <div className="text-xs font-semibold uppercase text-foreground/60 mb-1">Proposition / correction attendue</div>
            <p className="whitespace-pre-wrap text-foreground">{propositionTexte}</p>
          </div>
        )}
        {item.decision_motif && <div className="text-xs text-foreground/70"><strong>Motif de décision :</strong> {item.decision_motif}</div>}
        {item.note_application && <div className="text-xs text-foreground/70"><strong>Application :</strong> {item.note_application}</div>}
        {item.lecon_apprise && <div className="text-xs text-foreground/80"><strong>Leçon apprise :</strong> {item.lecon_apprise}</div>}

        {(item.evenements ?? []).length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-brand font-medium">Journal de traçabilité ({item.evenements.length} événement(s))</summary>
            <ol className="mt-2 border-l border-border pl-4 space-y-1">
              {item.evenements.map((e: any) => (
                <li key={e.id}>
                  <span className="font-mono text-foreground/55">{formatDateHeure(e.created_at)}</span>{' '}
                  <strong>{e.type_evenement}</strong> — {e.acteur_nom || e.acteur_role || 'système'}
                  {e.message ? ` : ${e.message}` : ''}
                </li>
              ))}
            </ol>
          </details>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNaviguer(ESPACE_CIBLE[item.cible_type as CibleContribution] || 'tableau-bord')}>
            Ouvrir l’espace concerné
          </button>
        </div>

        {estAdmin && ['ouverte', 'en_revue'].includes(item.statut) && (
          <div className="rounded-lg border border-brand/25 bg-brand/5 p-3 space-y-2">
            <div className="text-xs font-semibold text-foreground">Décision administrateur (traçée)</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <Champ label="Motif / consigne à l’inspecteur">
                <input className={classesInput} value={motifDecision} onChange={e => setMotifDecision(e.target.value)} placeholder="ex. Preuve insuffisante, joindre le plan approuvé…" />
              </Champ>
              <Champ label="Leçon apprise / règle AERORISQ">
                <input className={classesInput} value={lecon} onChange={e => setLecon(e.target.value)} placeholder="ex. Toujours joindre la preuve d’approbation" />
              </Champ>
            </div>
            <div className="flex flex-wrap gap-1">
              {item.statut === 'ouverte' && <button type="button" className="btn btn-secondary btn-sm" disabled={occupe} onClick={() => decider('en_revue')}>Prendre en revue</button>}
              <button type="button" className="btn btn-success btn-sm" disabled={occupe} onClick={() => decider('acceptee')}>Accepter</button>
              <button type="button" className="btn btn-danger btn-sm" disabled={occupe} onClick={() => decider('refusee')}>Refuser</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={occupe} onClick={() => decider('cloturee')}>Clôturer</button>
            </div>
          </div>
        )}

        {peutAppliquer && (
          <div className="rounded-lg border border-border p-3 space-y-2">
            <div className="text-xs font-semibold text-foreground">Application de la correction</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <Champ label="Note d’application (ce qui a été corrigé)">
                <input className={classesInput} value={noteApplication} onChange={e => setNoteApplication(e.target.value)} />
              </Champ>
              <Champ label="Leçon apprise / règle à retenir">
                <input className={classesInput} value={lecon} onChange={e => setLecon(e.target.value)} />
              </Champ>
            </div>
            <button type="button" className="btn btn-primary btn-sm" disabled={occupe} onClick={appliquer}>Marquer appliquée</button>
          </div>
        )}

        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[220px]">
            <Champ label="Ajouter un suivi (traçabilité)">
              <input className={classesInput} value={commentaire} onChange={e => setCommentaire(e.target.value)} placeholder="Message ou précision…" />
            </Champ>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={occupe || !commentaire.trim()} onClick={commenter}>Ajouter le suivi</button>
        </div>
      </div>
      </details>
    </Card>
  )
}

export function ContributionsEspace({ cycleId, cycle, estAdmin, utilisateurId, onNaviguer }: EspaceUsoapProps) {
  const [contributions, setContributions] = useState<any[]>([])
  const [lecons, setLecons] = useState<any[]>([])
  const [pq, setPq] = useState<any[]>([])
  const [preuves, setPreuves] = useState<any[]>([])
  const [evaluations, setEvaluations] = useState<any[]>([])
  const [documents, setDocuments] = useState<any[]>([])
  const [pacs, setPacs] = useState<any[]>([])
  const [deficiences, setDeficiences] = useState<any[]>([])
  const [resultats, setResultats] = useState<any[]>([])
  const [filtreStatut, setFiltreStatut] = useState('')
  const [filtreType, setFiltreType] = useState('')
  const [recherche, setRecherche] = useState('')
  const [afficherTout, setAfficherTout] = useState(false)
  const [chargement, setChargement] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')

  const [typeDemande, setTypeDemande] = useState<TypeDemandeContribution>('demande_preuve')
  const [cibleType, setCibleType] = useState<CibleContribution>('pq')
  const [cibleId, setCibleId] = useState('')
  const [cibleLibelleManuel, setCibleLibelleManuel] = useState('')
  const [titre, setTitre] = useState('')
  const [motif, setMotif] = useState('')
  const [propositionTexte, setPropositionTexte] = useState('')
  const [preuvesTexte, setPreuvesTexte] = useState('')
  const [priorite, setPriorite] = useState<PrioriteContribution>('haute')
  const [echeance, setEcheance] = useState('')

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur('')
    try {
      const editionId = cycle?.edition_id || ''
      const cycleQ = cycleId ? `cycle_id=${encodeURIComponent(cycleId)}` : ''
      const [c, l] = await Promise.all([
        appelApi<any>('contributions?limite=200'),
        appelApi<any>('contributions/lecons?limite=100'),
      ])
      setContributions(c?.items ?? [])
      setLecons(l?.items ?? [])
      if (cycleId) {
        const [p, pr, ev, docs, pa, de, re] = await Promise.all([
          editionId ? appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
          appelApi<any>('preuves?limite=200').catch(() => ({ items: [] })),
          appelApi<any>(`evaluations?${cycleQ}`).catch(() => ({ items: [] })),
          appelApi<any>('documents').catch(() => ({ items: [] })),
          appelApi<any>(`pac?${cycleQ}`).catch(() => ({ items: [] })),
          appelApi<any>(`deficiences?${cycleQ}`).catch(() => ({ items: [] })),
          appelApi<any>(`resultats-officiels?${cycleQ}`).catch(() => ({ items: [] })),
        ])
        setPq(p?.items ?? [])
        setPreuves(pr?.items ?? [])
        setEvaluations(ev?.items ?? [])
        setDocuments(docs?.items ?? [])
        setPacs(pa?.items ?? [])
        setDeficiences(de?.items ?? [])
        setResultats(re?.items ?? [])
      }
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setChargement(false)
    }
  }, [cycleId, cycle])

  useEffect(() => { charger() }, [charger])

  const optionsCible = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = []
    if (cibleType === 'pq') {
      for (const p of pq) opts.push({ value: p.pq_id, label: `PQ ${p.numero_affiche} — ${p.ec_code}${p.ppq ? ' (PPQ)' : ''} — ${texteCourt(p.question_texte, 90)}` })
    } else if (cibleType === 'preuve') {
      for (const p of preuves) opts.push({ value: p.id, label: `${p.document?.titre || 'Preuve'} — ${p.etat_validation} — ${texteCourt(p.extrait_texte || p.localisation_texte || '', 70)}` })
    } else if (cibleType === 'evaluation') {
      for (const e of evaluations) {
        const p = pq.find((x: any) => x.pq_id === e.pq_id)
        opts.push({ value: e.id, label: `Évaluation ${p?.numero_affiche || e.pq_id} — ${e.statut_interne} (${e.etat_cycle_vie})` })
      }
    } else if (cibleType === 'document') {
      for (const d of documents) opts.push({ value: d.id, label: `${d.titre}${d.reference ? ` — ${d.reference}` : ''}` })
    } else if (cibleType === 'pac') {
      for (const p of pacs) opts.push({ value: p.id, label: `${p.reference} — ${texteCourt(p.titre, 80)}` })
    } else if (cibleType === 'deficience') {
      for (const d of deficiences) opts.push({ value: d.id, label: `${d.ec_code} — ${texteCourt(d.libelle, 90)}` })
    } else if (cibleType === 'resultat_officiel') {
      for (const r of resultats) {
        const p = pq.find((x: any) => x.pq_id === r.pq_id)
        opts.push({ value: r.id, label: `Résultat ${p?.numero_affiche || r.pq_id} — ${r.statut_officiel} (${r.statut_enregistrement})` })
      }
    }
    return opts
  }, [cibleType, pq, preuves, evaluations, documents, pacs, deficiences, resultats])

  useEffect(() => { setCibleId(''); setCibleLibelleManuel('') }, [cibleType])

  const cibleManuelle = cibleType === 'referentiel' || cibleType === 'autre' || optionsCible.length === 0

  const libelleCible = useMemo(() => {
    if (cibleManuelle) return cibleLibelleManuel.trim()
    return optionsCible.find(o => o.value === cibleId)?.label || cibleLibelleManuel.trim()
  }, [cibleManuelle, cibleLibelleManuel, optionsCible, cibleId])

  const creer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!titre.trim()) { setErreur('Le titre est obligatoire.'); return }
    if (typeDemande === 'demande_preuve' && !preuvesTexte.trim() && !motif.trim()) {
      setErreur('Précisez au moins une preuve attendue ou un motif.')
      return
    }
    setEnvoi(true); setErreur(''); setMessage('')
    try {
      const proposition: Record<string, unknown> = {}
      if (typeDemande === 'demande_preuve') {
        proposition.preuves_attendues = preuvesTexte.split('\n').map(x => x.trim()).filter(Boolean)
        if (cibleType === 'pq') proposition.pq_numero = pq.find((p: any) => p.pq_id === cibleId)?.numero_affiche || null
      } else if (propositionTexte.trim()) {
        proposition.texte = propositionTexte.trim()
      }
      await envoyerJson<any>('contributions', 'POST', {
        cycle_id: cycleId,
        cible_type: cibleType,
        cible_id: cibleManuelle ? null : (cibleId || null),
        cible_libelle: libelleCible || null,
        type_demande: typeDemande,
        titre: titre.trim(),
        motif: motif.trim() || null,
        proposition,
        priorite,
        echeance: echeance || null,
      })
      setMessage('Contribution créée et tracée. L’administrateur ANACIM sera chargé de la contrôler.')
      setTitre(''); setMotif(''); setPropositionTexte(''); setPreuvesTexte(''); setEcheance(''); setCibleId(''); setCibleLibelleManuel('')
      await charger()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  const filtrees = useMemo(() => contributions.filter(c => {
    if (filtreStatut && c.statut !== filtreStatut) return false
    if (filtreType && c.type_demande !== filtreType) return false
    if (recherche.trim()) {
      const q = recherche.toLowerCase()
      return `${c.titre} ${c.motif || ''} ${c.cible_libelle || ''} ${c.demandeur_nom || ''}`.toLowerCase().includes(q)
    }
    return true
  }), [contributions, filtreStatut, filtreType, recherche])

  return (
    <div className="space-y-4">
      {message && <BlocSucces message={message} />}
      {erreur && <BlocErreur message={erreur} onRetry={charger} />}

      <Card
        title="Demander une correction, une preuve ou proposer une amélioration"
        subtitle="Traçabilité complète : chaque contribution et chaque Transition est horodatée avec acteur et journal d’audit"
        variant="role"
      >
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand">Ouvrir le formulaire de contribution</summary>
          <form onSubmit={creer} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Champ label="Type de demande *">
            <select className={classesInput} value={typeDemande} onChange={e => setTypeDemande(e.target.value as TypeDemandeContribution)}>
              {TYPES_DEMANDE_CONTRIBUTION.map(t => <option key={t} value={t}>{LIBELLES_TYPES_DEMANDE_CONTRIBUTION[t]}</option>)}
            </select>
          </Champ>
          <Champ label="Cible *">
            <select className={classesInput} value={cibleType} onChange={e => setCibleType(e.target.value as CibleContribution)}>
              {CIBLES_CONTRIBUTION.map(c => <option key={c} value={c}>{LIBELLES_CIBLES[c]}</option>)}
            </select>
          </Champ>
          {!cibleManuelle ? (
            <div className="md:col-span-2">
              <Champ label="Élément ciblé">
                <select className={classesInput} value={cibleId} onChange={e => setCibleId(e.target.value)}>
                  <option value="">— Sélectionner —</option>
                  {optionsCible.map(o => <option key={o.value} value={o.value}>{texteCourt(o.label, 140)}</option>)}
                </select>
              </Champ>
            </div>
          ) : (
            <div className="md:col-span-2">
              <Champ label="Libellé de la cible">
                <input className={classesInput} value={cibleLibelleManuel} onChange={e => setCibleLibelleManuel(e.target.value)} placeholder="ex. PQ 8.163, Référentiel AGA 2024 — R2…" />
              </Champ>
            </div>
          )}
          <div className="md:col-span-2">
            <Champ label="Titre *">
              <input className={classesInput} value={titre} onChange={e => setTitre(e.target.value)} placeholder="ex. Preuves manquantes pour la PQ 8.163" required />
            </Champ>
          </div>
          <Champ label="Priorité">
            <select className={classesInput} value={priorite} onChange={e => setPriorite(e.target.value as PrioriteContribution)}>
              {PRIORITES_CONTRIBUTION.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </Champ>
          <Champ label="Échéance">
            <input type="date" className={classesInput} value={echeance} onChange={e => setEcheance(e.target.value)} />
          </Champ>
          <div className="md:col-span-2">
            <Champ label="Motif / contexte">
              <textarea className={classesTextarea} value={motif} onChange={e => setMotif(e.target.value)} />
            </Champ>
          </div>
          {typeDemande === 'demande_preuve' ? (
            <div className="md:col-span-2">
              <Champ label="Preuves attendues (une par ligne)">
                <textarea className={classesTextarea} value={preuvesTexte} onChange={e => setPreuvesTexte(e.target.value)} placeholder={"Plan approuvé\nChecklist renseignée\nPhotos de conformité"} />
              </Champ>
            </div>
          ) : (
            <div className="md:col-span-2">
              <Champ label="Proposition / correction attendue">
                <textarea className={classesTextarea} value={propositionTexte} onChange={e => setPropositionTexte(e.target.value)} />
              </Champ>
            </div>
          )}
          <div className="md:col-span-4">
            <button type="submit" className="btn btn-primary" disabled={envoi || !titre.trim()}>{envoi ? 'Enregistrement…' : 'Créer la contribution tracée'}</button>
          </div>
          </form>
        </details>
      </Card>

      <Card title="Leçons apprises AERORISQ (alimentent l’assistant)" subtitle="Règles issues des corrections validées — retour d’expérience conservé et consultable par AERORISQ" variant="level" levelColor="success" badge={<Badge variant="success">{lecons.length}</Badge>}>
        {lecons.length === 0 ? <Vide message="Aucune leçon apprise enregistrée pour l’instant." /> : (
          <TableSimple colonnes={['Cible', 'Contexte', 'Erreur constatée', 'Correction appliquée', 'Règle à appliquer', 'Date']}>
            {lecons.slice(0, 60).map((l: any) => (
              <tr key={l.id}>
                <td className={classesTable.td}>{l.cible_libelle || l.cible_type || '—'}</td>
                <td className={`${classesTable.td} max-w-[160px]`}>{texteCourt(l.contexte, 80)}</td>
                <td className={`${classesTable.td} max-w-[200px]`}>{texteCourt(l.erreur_constatee, 100)}</td>
                <td className={`${classesTable.td} max-w-[200px]`}>{texteCourt(l.correction_appliquee, 100)}</td>
                <td className={`${classesTable.td} max-w-[220px]`}>{texteCourt(l.regle_a_appliquer, 120)}</td>
                <td className={classesTable.td}>{formatDateHeure(l.created_at)}</td>
              </tr>
            ))}
          </TableSimple>
        )}
      </Card>

      <Card
        title={estAdmin ? 'Toutes les contributions — contrôle administrateur' : 'Contributions et demandes de l’équipe'}
        subtitle="Historique complet et actions de suivi"
        variant="role"
        badge={<Badge variant="neutral">{filtrees.length} / {contributions.length}</Badge>}
      >
        <div className="flex flex-wrap gap-2 mb-3">
          <select className={classesInput} style={{ maxWidth: 180 }} value={filtreStatut} onChange={e => setFiltreStatut(e.target.value)} aria-label="Filtrer les contributions par statut">
            <option value="">Tous statuts</option>
            {Object.entries(LIBELLES_STATUTS_CONTRIBUTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className={classesInput} style={{ maxWidth: 200 }} value={filtreType} onChange={e => setFiltreType(e.target.value)} aria-label="Filtrer les contributions par type">
            <option value="">Tous types</option>
            {Object.entries(LIBELLES_TYPES_DEMANDE_CONTRIBUTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input className={classesInput} style={{ maxWidth: 280 }} placeholder="Rechercher (titre, cible, demandeur…)" value={recherche} onChange={e => setRecherche(e.target.value)} aria-label="Rechercher une contribution" />
        </div>
        {chargement ? <Chargement /> : filtrees.length === 0 ? <Vide message="Aucune contribution ne correspond aux filtres." /> : (
          <div className="space-y-3">
            {(afficherTout ? filtrees : filtrees.slice(0, 8)).map(item => (
              <ContributionCard
                key={item.id}
                item={item}
                estAdmin={estAdmin}
                utilisateurId={utilisateurId}
                onRefresh={charger}
                onErreur={setErreur}
                onMessage={setMessage}
                onNaviguer={onNaviguer}
              />
            ))}
            {!afficherTout && filtrees.length > 8 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAfficherTout(true)}>
                Afficher les {filtrees.length - 8} autre(s) contribution(s)
              </button>
            )}
          </div>
        )}
      </Card>
    </div>
  )
}

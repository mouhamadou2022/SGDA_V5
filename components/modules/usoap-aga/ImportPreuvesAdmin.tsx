'use client'

// components/modules/usoap-aga/ImportPreuvesAdmin.tsx
// Import administrateur de preuves multi-formats (PDF, DOCX, XLSX, TXT, images…)
// avec extraction, validation, analyse AERORISQ et alimentation du cycle
// d'évaluation continue (proposition d'évaluation en attente de validation).

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { NATURES_PREUVE, PERTINENCES_PREUVE } from '@/lib/usoap/constantes'
import {
  appelApi,
  BlocErreur,
  BlocSucces,
  Champ,
  classesInput,
  classesTextarea,
  envoyerMultipart,
  EspaceUsoapProps,
  formatDateHeure,
  SelecteurMultiplePq,
  texteCourt,
  Vide,
} from './helpers'

const FORMATS_ACCEPTES = '.pdf,.docx,.doc,.xlsx,.xls,.pptx,.txt,.csv,.md,.json,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff,.tif'

function tailleLisible(octets: number): string {
  if (octets < 1024) return `${octets} o`
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`
  return `${(octets / (1024 * 1024)).toFixed(1)} Mo`
}

export function ImportPreuvesAdmin({ cycle, onImporte }: Pick<EspaceUsoapProps, 'cycle' | 'onImporte'> & { onImporte?: () => void }) {
  const [pq, setPq] = useState<any[]>([])
  const [rubriques, setRubriques] = useState<any[]>([])
  const [pqSelection, setPqSelection] = useState<string[]>([])
  const [recherchePq, setRecherchePq] = useState('')
  const [fichiers, setFichiers] = useState<File[]>([])
  const [titre, setTitre] = useState('')
  const [rubriqueId, setRubriqueId] = useState('')
  const [nature, setNature] = useState('documentaire')
  const [pertinence, setPertinence] = useState('directe')
  const [datePreuve, setDatePreuve] = useState('')
  const [commentaire, setCommentaire] = useState('')
  const [valider, setValider] = useState(true)
  const [analyser, setAnalyser] = useState(true)
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [resultat, setResultat] = useState<any>(null)
  const [survol, setSurvol] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const editionId = cycle?.edition_id || ''
    Promise.all([
      editionId ? appelApi<any>(`referentiel/pq?edition_id=${encodeURIComponent(editionId)}`).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      appelApi<any>('preuves/rubriques').catch(() => ({ items: [] })),
    ]).then(([p, r]) => {
      setPq(p?.items ?? [])
      const rub = r?.items ?? []
      setRubriques(rub)
      setRubriqueId(prev => prev || rub[0]?.id || '')
    }).catch(() => {})
  }, [cycle])

  const ajouterFichiers = useCallback((liste: FileList | File[]) => {
    const nouveaux = Array.from(liste)
    setFichiers(prev => {
      const map = new Map(prev.map(f => [`${f.name}:${f.size}`, f]))
      for (const f of nouveaux) map.set(`${f.name}:${f.size}`, f)
      return Array.from(map.values()).slice(0, 20)
    })
    setResultat(null)
    setErreur('')
  }, [])

  const retirerFichier = (index: number) => {
    setFichiers(prev => prev.filter((_, i) => i !== index))
  }

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault()
    setErreur('')
    setResultat(null)
    if (fichiers.length === 0) { setErreur('Sélectionnez au moins un fichier (PDF, DOCX, image, etc.).'); return }
    if (pqSelection.length === 0) { setErreur('Sélectionnez au moins une PQ cible pour alimenter le cycle d’évaluation continue.'); return }
    setEnvoi(true)
    try {
      const fd = new FormData()
      for (const f of fichiers) fd.append('fichiers', f, f.name)
      fd.append('pq_ids', JSON.stringify(pqSelection))
      if (cycle?.id) fd.append('cycle_id', String(cycle.id))
      if (rubriqueId) fd.append('rubrique_id', rubriqueId)
      fd.append('nature', nature)
      fd.append('pertinence', pertinence)
      if (datePreuve) fd.append('date_preuve', datePreuve)
      if (commentaire.trim()) fd.append('commentaire', commentaire.trim())
      if (titre.trim()) fd.append('titre', titre.trim())
      fd.append('valider', valider ? 'true' : 'false')
      fd.append('analyser', analyser ? 'true' : 'false')
      const r = await envoyerMultipart<any>('preuves/import', fd)
      setResultat(r)
      setFichiers([])
      setTitre('')
      setCommentaire('')
      if (inputRef.current) inputRef.current.value = ''
      onImporte?.()
    } catch (err) {
      setErreur((err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Card
      title="Importer des preuves et les analyser avec AERORISQ"
      subtitle="Import administrateur multi-formats : PDF, DOCX, XLSX, TXT, images… — stockage privé immuable, extraction, analyse déterministe et proposition d’évaluation continue"
      variant="role"
      badge={<Badge variant="primary">Admin</Badge>}
    >
      <form onSubmit={envoyer} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-foreground mb-1">1. Fichiers de preuve (jusqu’à 20, 50 Mo max/fichier)</legend>
          <div
            className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${survol ? 'border-brand bg-brand/5' : 'border-border bg-muted/20'}`}
            onDragOver={e => { e.preventDefault(); setSurvol(true) }}
            onDragLeave={() => setSurvol(false)}
            onDrop={e => { e.preventDefault(); setSurvol(false); if (e.dataTransfer.files?.length) ajouterFichiers(e.dataTransfer.files) }}
          >
            <input
              ref={inputRef}
              id="usoap-import-preuves-fichiers"
              type="file"
              multiple
              accept={FORMATS_ACCEPTES}
              className="sr-only"
              onChange={e => { if (e.target.files) ajouterFichiers(e.target.files) }}
              aria-describedby="usoap-import-preuves-aide"
            />
            <label htmlFor="usoap-import-preuves-fichiers" className="btn btn-secondary btn-sm cursor-pointer">
              Choisir des fichiers
            </label>
            <span className="block text-xs text-foreground/60 mt-2">ou glissez-déposez ici vos PDF, DOCX, images…</span>
            <span id="usoap-import-preuves-aide" className="block text-[11px] text-foreground/50 mt-1">
              Les originaux sont conservés sans écrasement (SHA-256). Les images sont analysées via leurs métadonnées et votre commentaire ; PDF/DOCX/XLSX/TXT sont extraits automatiquement.
            </span>
          </div>
          {fichiers.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Fichiers sélectionnés">
              {fichiers.map((f, i) => (
                <li key={`${f.name}:${f.size}`} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium text-foreground break-all">{f.name}</span>
                    <span className="ml-2 text-xs text-foreground/55">{tailleLisible(f.size)} · {f.type || 'type inconnu'}</span>
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => retirerFichier(i)} aria-label={`Retirer ${f.name}`}>
                    Retirer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-foreground mb-1">2. Rattachement à la PQ et à la rubrique</legend>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Champ label={`PQ cible(s) — ${pqSelection.length} sélectionnée(s)`} aide="Les preuves seront liées à chaque PQ sélectionnée et analysées pour proposer une évaluation interne.">
                <input className={classesInput} placeholder="Rechercher une PQ (numéro, texte, EC…)" value={recherchePq} onChange={e => setRecherchePq(e.target.value)} aria-label="Filtrer les PQ" />
              </Champ>
              <div className="mt-2">
                {pq.length === 0 ? (
                  <div className="text-xs text-foreground/60 rounded-lg border border-warning/30 bg-warning/5 p-3">
                    Aucune PQ disponible : importez et activez d’abord le référentiel AGA 2024.
                  </div>
                ) : (
                  <SelecteurMultiplePq pq={pq} selection={pqSelection} onChange={setPqSelection} recherche={recherchePq} />
                )}
              </div>
              {pqSelection.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm mt-1" onClick={() => setPqSelection([])}>Tout désélectionner</button>
              )}
            </div>
            <div className="space-y-3">
              <Champ label="Rubrique de preuve">
                <select className={classesInput} value={rubriqueId} onChange={e => setRubriqueId(e.target.value)}>
                  {rubriques.map((r: any) => <option key={r.id} value={r.id}>{r.code} — {r.libelle}</option>)}
                </select>
              </Champ>
              <div className="grid grid-cols-2 gap-2">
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
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Champ label="Date de la preuve">
                  <input type="date" className={classesInput} value={datePreuve} onChange={e => setDatePreuve(e.target.value)} />
                </Champ>
                <Champ label="Titre du lot (optionnel)">
                  <input className={classesInput} value={titre} onChange={e => setTitre(e.target.value)} placeholder="ex. Preuves PAC ICVM 2026" />
                </Champ>
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-foreground mb-1">3. Contexte et options d’analyse</legend>
          <Champ label="Commentaire / description (utile pour l’analyse, surtout pour les images)">
            <textarea className={classesTextarea} value={commentaire} onChange={e => setCommentaire(e.target.value)} placeholder="Décrivez ce que prouve le document et pour quelle(s) exigence(s)…" />
          </Champ>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={valider} onChange={e => setValider(e.target.checked)} />
              Valider les preuves en tant qu’administrateur (recommandé pour le cycle d’évaluation continue)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={analyser} onChange={e => setAnalyser(e.target.checked)} />
              Lancer l’analyse AERORISQ et proposer une évaluation interne (validation humaine obligatoire)
            </label>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="btn btn-primary" disabled={envoi || fichiers.length === 0 || pqSelection.length === 0 || !rubriqueId}>
            {envoi ? 'Import et analyse en cours…' : `Importer ${fichiers.length || ''} fichier(s) et analyser`}
          </button>
          <span className="text-xs text-foreground/55">Chaque import est tracé dans le journal d’audit et les événements USOAP.</span>
        </div>
      </form>

      {erreur && <div className="mt-3"><BlocErreur message={erreur} /></div>}

      {resultat && (
        <div className="mt-4 space-y-3" aria-live="polite">
          <BlocSucces message={`Import terminé : ${resultat.importees ?? 0} preuve(s) créée(s), ${resultat.validees ?? 0} validée(s), ${resultat.analysees ?? 0} analysée(s), ${resultat.evaluations_proposees?.length ?? 0} proposition(s) d’évaluation en attente de validation admin.`} />
          {(resultat.erreurs ?? []).length > 0 && (
            <BlocErreur message={`Anomalies : ${resultat.erreurs.join(' | ')}`} />
          )}
          {(resultat.evaluations_proposees ?? []).length > 0 && (
            <div className="rounded-lg border border-brand/25 bg-brand/5 p-3 text-sm">
              <div className="font-semibold text-foreground mb-1">Cycle d’évaluation continue — propositions AERORISQ</div>
              <ul className="space-y-1 text-xs">
                {resultat.evaluations_proposees.map((e: any, i: number) => (
                  <li key={`${e.pq_id}-${i}`}>
                    <strong>PQ {e.pq_numero || e.pq_id}</strong> — statut suggéré : <Badge variant="warning">{e.statut_suggere}</Badge>
                    {' '}· action : {e.action} · à valider par l’administrateur dans la file « Évaluations internes en attente ».
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(resultat.items ?? []).length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border text-xs">
              {(resultat.items ?? []).map((it: any, i: number) => (
                <li key={`${it.fichier}-${i}`} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{it.fichier}</span>
                    {it.erreur ? <Badge variant="danger">Échec</Badge> : <Badge variant={it.statut_preuve === 'validee' ? 'success' : 'warning'}>{it.statut_preuve || 'créée'}</Badge>}
                    {it.methode_extraction && <Badge variant="neutral">{it.methode_extraction}</Badge>}
                    {it.nb_chunks ? <span className="text-foreground/55">{it.nb_chunks} chunk(s)</span> : null}
                  </div>
                  {it.erreur && <div className="text-danger mt-1">{it.erreur}</div>}
                  {it.erreur_extraction && !it.erreur && <div className="text-foreground/60 mt-1">Extraction : {texteCourt(it.erreur_extraction, 180)}</div>}
                  {(it.analyse ?? []).map((a: any) => (
                    <div key={a.pq_id} className="mt-1 text-foreground/75">
                      Analyse PQ {a.pq_numero} : score {a.score_correspondance}% — {texteCourt(a.resume, 180)}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!resultat && <Vide message="Aucun import effectué pour l’instant." />}
    </Card>
  )
}

'use client'

// components/modules/kit-inspecteur/MisesAJourReglementairesAdmin.tsx
// Journal / preuve documentaire des mises à jour du Kit Inspecteur.
// Alimenté automatiquement par l'action « Amender / Nouvelle version »
// de l'onglet Documents (aucune double saisie). Sert de preuve USOAP CMA :
// traçabilité du processus CARAS, versions, diffusion et suivi exploitants,
// classée EC 2 (RAS) / EC 5 (guides, procédures, processus).

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Archive, CheckCircle2, Download, ExternalLink, FileText, GraduationCap,
  History, RefreshCw, ShieldCheck,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { useAppStore } from '@/lib/store'
import { formatDateCourte } from '@/lib/utils'
import {
  badgeImpact,
  extraireJournal,
  LIBELLES_ORIGINE_AMENDEMENT,
  partiesAmendeesAffichees,
  type MiseAJourReglementaire,
  type OrigineAmendement,
  type SuiviMiseAJourReglementaire,
} from '@/lib/reglementaire/misesAJour'
import type { SourcePreuveEC2 } from '@/lib/reglementaire/preuveEC2'
import {
  classerElementCritiqueDocument,
  LIBELLES_COURTS_ELEMENT_CRITIQUE_USOAP,
} from '@/lib/reglementaire/elementsCritiques'
import {
  exporterPreuveEC2Csv,
  exporterPreuveEC2Pdf,
  exporterPreuveEC2Word,
} from '@/lib/services/exportPreuveEC2'
import {
  listerRegulatoryUpdates,
  listerSuivisRegulatoryUpdates,
  mettreAJourRegulatoryUpdate,
} from '@/lib/datastore/regulatoryUpdates'

interface Props {
  userRole: string
}

function dateJour(v?: string | null): string {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('fr-FR') : v
}

export default function MisesAJourReglementairesAdmin({ userRole }: Props) {
  const kitDocuments = useAppStore(s => s.kitDocuments || [])
  const aerodromes = useAppStore(s => s.aerodromes || [])
  const utilisateurs = useAppStore(s => s.utilisateurs || [])
  const addNotification = useAppStore(s => s.addNotification)

  const [updates, setUpdates] = useState<MiseAJourReglementaire[]>([])
  const [suivis, setSuivis] = useState<SuiviMiseAJourReglementaire[]>([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [exportEnCours, setExportEnCours] = useState<'pdf' | 'word' | 'csv' | null>(null)

  const peutGerer = ['admin', 'inspector'].includes(userRole)

  const charger = useCallback(async () => {
    setChargement(true)
    setErreur(null)
    try {
      const [resUpdates, resSuivis] = await Promise.all([
        listerRegulatoryUpdates({ includeArchives: true }),
        listerSuivisRegulatoryUpdates(),
      ])
      if (resUpdates.data) setUpdates(resUpdates.data)
      if (resSuivis.data) setSuivis(resSuivis.data)
      const err = resUpdates.error || resSuivis.error
      setErreur(err === 'TABLE_ABSENTE' ? 'Migration SQL 25 requise pour les mises à jour réglementaires.' : err)
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { void charger() }, [charger])

  const docById = useMemo(() => new Map(kitDocuments.map(d => [d.id, d])), [kitDocuments])
  const userById = useMemo(() => new Map(utilisateurs.map(u => [u.id, u])), [utilisateurs])
  const aeroById = useMemo(() => new Map(aerodromes.map(a => [a.id, a])), [aerodromes])
  const suiviParUpdate = useMemo(() => {
    const m = new Map<string, SuiviMiseAJourReglementaire[]>()
    for (const s of suivis) {
      const arr = m.get(s.update_id) || []
      arr.push(s)
      m.set(s.update_id, arr)
    }
    return m
  }, [suivis])

  const statistiques = useMemo(() => {
    const publies = updates.filter(u => u.statut === 'publie')
    const documents = new Set(publies.map(u => u.document_id))
    const appliques = suivis.filter(s => s.statut === 'amendements_appliques').length
    const formations = suivis.filter(s => s.formation_statut === 'realisee').length
    return {
      total: updates.length,
      publies: publies.length,
      documents: documents.size,
      appliques,
      formations,
    }
  }, [updates, suivis])

  const archiver = async (id: string) => {
    if (!peutGerer) return
    setEnCours(true)
    setErreur(null)
    setMessage(null)
    try {
      const res = await mettreAJourRegulatoryUpdate(id, { statut: 'archive' })
      if (res.error) throw new Error(res.error)
      setMessage('Entrée du journal archivée.')
      await charger()
    } catch (e) {
      setErreur((e as Error).message || 'Archivage impossible')
    } finally {
      setEnCours(false)
    }
  }

  const sourcePreuve = (): SourcePreuveEC2 => ({
    misesAJour: updates,
    documents: kitDocuments.map(d => ({
      id: d.id,
      nom: d.nom,
      version: d.version,
      type_document: d.type_document,
      type_document_oaci: d.type_document_oaci || null,
      reference_base: d.reference_base || null,
      fichier_nom: d.fichier_nom,
      fichier_url: d.fichier_url,
      domaines: d.domaines,
    })),
    suivis,
    aerodromes: aerodromes.map(a => ({ id: a.id, code_oaci: a.code_oaci, nom: a.nom })),
    utilisateurs: utilisateurs.map(u => ({
      id: u.id,
      nom: u.nom,
      prenom: u.prenom,
      email: u.email,
    })),
  })

  const exporterPreuveEC2 = async (format: 'pdf' | 'word' | 'csv') => {
    if (exportEnCours) return
    setExportEnCours(format)
    setErreur(null)
    setMessage(null)
    try {
      const fichier = format === 'pdf'
        ? await exporterPreuveEC2Pdf(sourcePreuve())
        : format === 'word'
          ? await exporterPreuveEC2Word(sourcePreuve())
          : await exporterPreuveEC2Csv(sourcePreuve())
      setMessage(`Preuve USOAP CMA exportée : ${fichier}`)
      addNotification({
        user_id: '',
        type: 'success',
        title: 'Preuve USOAP CMA exportée',
        message: `Le journal des mises à jour documentaires (classées EC 2 / EC 5) a été téléchargé au format ${format === 'pdf' ? 'PDF' : format === 'word' ? 'Word' : 'CSV'}.`,
        canal: 'in_app',
      })
    } catch (e) {
      setErreur((e as Error).message || 'Export de la preuve impossible')
    } finally {
      setExportEnCours(null)
    }
  }

  const nomAuteur = (u: MiseAJourReglementaire): string => {
    const journal = extraireJournal(u)
    if (journal?.auteur_nom) return journal.auteur_nom
    const auteur = userById.get(String(u.created_by || ''))
    if (!auteur) return '—'
    return [auteur.prenom, auteur.nom].filter(Boolean).join(' ').trim() || auteur.email || '—'
  }

  const diffusionLabel = (u: MiseAJourReglementaire): string => {
    const cibles = u.shared_aerodrome_ids || []
    if (cibles.length === 0) return 'Tous exploitants du document'
    if (cibles.length <= 2) {
      return cibles.map(id => {
        const a = aeroById.get(id)
        return a ? `${a.code_oaci || ''}${a.nom ? ` — ${a.nom}` : ''}`.trim() || id : id
      }).join(', ')
    }
    return `${cibles.length} aérodrome(s) ciblé(s)`
  }

  return (
    <div className="space-y-4" data-module="mises-a-jour-reglementaires-admin">
      <Card
        icon={<ShieldCheck className="w-4 h-4 text-brand" />}
        title="Journal des mises à jour documentaires"
        badge={<span className="badge outline text-[11px]">{updates.length}</span>}
      >
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Journal alimenté automatiquement depuis <strong>Documents → Amender / Nouvelle version</strong>.
            Chaque entrée trace le remplacement du document complet (motif, origine CARAS, versions, dates, auteur),
            la diffusion aux exploitants et leur suivi. Les entrées sont classées pour la collecte de preuves
            <strong> USOAP CMA</strong> : <strong>EC 2</strong> pour les RAS et <strong>EC 5</strong> pour les guides,
            procédures et processus.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm btn-secondary gap-1.5" onClick={() => void charger()} disabled={chargement}>
              <RefreshCw className={`w-3.5 h-3.5 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" /> Actualiser
            </button>
            <button type="button" className="btn btn-sm btn-primary gap-1.5" onClick={() => void exporterPreuveEC2('pdf')} disabled={updates.length === 0 || exportEnCours !== null}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> {exportEnCours === 'pdf' ? 'Génération…' : 'Preuve USOAP — PDF'}
            </button>
            <button type="button" className="btn btn-sm btn-secondary gap-1.5" onClick={() => void exporterPreuveEC2('word')} disabled={updates.length === 0 || exportEnCours !== null}>
              <FileText className="w-3.5 h-3.5" aria-hidden="true" /> {exportEnCours === 'word' ? 'Génération…' : 'Preuve USOAP — Word'}
            </button>
            <button type="button" className="btn btn-sm btn-secondary gap-1.5" onClick={() => void exporterPreuveEC2('csv')} disabled={updates.length === 0 || exportEnCours !== null}>
              <FileText className="w-3.5 h-3.5" aria-hidden="true" /> {exportEnCours === 'csv' ? 'Génération…' : 'Preuve USOAP — CSV'}
            </button>
            <span className="text-[11px] text-muted-foreground">
              Export PDF/Word/CSV signé (moteur ANACIM), classé EC 2 / EC 5. Chaque amendement dépose aussi automatiquement
              une preuve PDF en brouillon dans USOAP CMA → Preuves (rattachement aux PQ et validation par l’administrateur).
            </span>
          </div>
          {erreur && (
            <p role="alert" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">{erreur}</p>
          )}
          {message && (
            <p role="status" className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">{message}</p>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
        <div className="rounded-lg border border-border p-2 text-center">
          <p className="text-[11px] text-muted-foreground">Mises à jour</p>
          <p className="font-bold text-foreground">{statistiques.total}</p>
        </div>
        <div className="rounded-lg border border-border p-2 text-center">
          <p className="text-[11px] text-muted-foreground">Publiées</p>
          <p className="font-bold text-foreground">{statistiques.publies}</p>
        </div>
        <div className="rounded-lg border border-border p-2 text-center">
          <p className="text-[11px] text-muted-foreground">Documents amendés</p>
          <p className="font-bold text-foreground">{statistiques.documents}</p>
        </div>
        <div className="rounded-lg border border-success/30 bg-success/5 p-2 text-center">
          <p className="text-[11px] text-muted-foreground">Amendements appliqués</p>
          <p className="font-bold text-foreground">{statistiques.appliques}</p>
        </div>
        <div className="rounded-lg border border-brand/20 bg-brand-soft/20 p-2 text-center">
          <p className="text-[11px] text-muted-foreground">Formations réalisées</p>
          <p className="font-bold text-foreground">{statistiques.formations}</p>
        </div>
      </div>

      {chargement && updates.length === 0 ? (
        <p className="text-xs text-muted-foreground">Chargement du journal des mises à jour…</p>
      ) : updates.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Aucune mise à jour documentaire enregistrée. Utilisez « Amender / Nouvelle version » dans l’onglet Documents.
        </p>
      ) : (
        <div className="space-y-2">
          {updates.map(u => {
            const doc = docById.get(u.document_id)
            const journal = extraireJournal(u)
            const parties = partiesAmendeesAffichees(u)
            const suivisU = suiviParUpdate.get(u.id) || []
            const appliques = suivisU.filter(s => s.statut === 'amendements_appliques').length
            const formationsRealisees = suivisU.filter(s => s.formation_statut === 'realisee').length
            const origine = journal?.origine
              ? (LIBELLES_ORIGINE_AMENDEMENT[journal.origine as OrigineAmendement] || journal.origine)
              : null
            const refAmendement = [
              journal?.numero_amendement ? `N° ${journal.numero_amendement}` : '',
              journal?.reference ? `Réf. ${journal.reference}` : '',
            ].filter(Boolean).join(' — ')
            const elementCritique = journal?.element_critique || classerElementCritiqueDocument({
              type_document: doc?.type_document || journal?.document_type,
              type_document_oaci: doc?.type_document_oaci,
              nom: doc?.nom || journal?.document_nom,
              reference_base: doc?.reference_base,
            })
            return (
              <article key={u.id} className={`rounded-xl border p-3 space-y-2 ${u.statut === 'archive' ? 'border-border bg-muted/10 opacity-75' : 'border-border'}`}>
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {journal && (
                        <span className="badge primary text-[11px] inline-flex items-center gap-1">
                          <History className="w-3 h-3" aria-hidden="true" /> Amendement documentaire
                        </span>
                      )}
                      <span className="badge outline text-[11px]" title={LIBELLES_COURTS_ELEMENT_CRITIQUE_USOAP[elementCritique]}>
                        {LIBELLES_COURTS_ELEMENT_CRITIQUE_USOAP[elementCritique]}
                      </span>
                      <span className={`badge ${badgeImpact(u.impact)} text-[11px]`}>{u.impact === 'majeur' ? 'Impact majeur' : u.impact === 'modere' ? 'Impact modéré' : 'Impact mineur'}</span>
                      {u.statut === 'archive' && <span className="badge neutral text-[11px]">Archivée</span>}
                      <p className="text-sm font-semibold text-foreground">{u.titre}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {doc?.nom || journal?.document_nom || 'Document supprimé'}
                      {u.version_precedente || u.version_nouvelle
                        ? ` · ${u.version_precedente || '—'} → ${u.version_nouvelle || '—'}`
                        : ''}
                      {' · '}publiée le {formatDateCourte(u.date_publication)}
                      {u.echeance ? ` · échéance ${formatDateCourte(u.echeance)}` : ''}
                      {' · '}par {nomAuteur(u)}
                    </p>
                  </div>
                  {peutGerer && u.statut === 'publie' && (
                    <button type="button" className="btn btn-sm btn-ghost gap-1" disabled={enCours} onClick={() => void archiver(u.id)}>
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" /> Archiver
                    </button>
                  )}
                </div>

                {(journal?.motif || u.resume) && (
                  <p className="text-xs text-foreground whitespace-pre-wrap">
                    <span className="font-medium">Motif : </span>{journal?.motif || u.resume}
                  </p>
                )}

                {journal && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 rounded-lg border border-border bg-muted/5 p-2.5 text-[11px]">
                    <div>
                      <p className="text-muted-foreground">Origine (CARAS)</p>
                      <p className="font-medium text-foreground">{origine || '—'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">N° / référence</p>
                      <p className="font-medium text-foreground">{refAmendement || '—'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Entrée en vigueur</p>
                      <p className="font-medium text-foreground">{dateJour(journal.date_entree_vigueur)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Application</p>
                      <p className="font-medium text-foreground">{dateJour(journal.date_application)}</p>
                    </div>
                    {(journal.ccefod || journal.differences_significatives) && (
                      <div className="sm:col-span-2 lg:col-span-4">
                        <p className="text-muted-foreground">CCEFOD / différences significatives</p>
                        <p className="font-medium text-foreground whitespace-pre-wrap">
                          {[journal.ccefod ? 'Fichier CCEFOD renseigné' : '', journal.differences_significatives || ''].filter(Boolean).join(' — ')}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {doc?.fichier_url ? (
                    <a href={doc.fichier_url} target="_blank" rel="noreferrer" className="btn btn-sm btn-secondary gap-1">
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Voir le document complet
                    </a>
                  ) : (
                    <span className="badge outline inline-flex items-center gap-1"><FileText className="w-3 h-3" aria-hidden="true" /> Document complet indisponible</span>
                  )}
                  {journal && (
                    <span className="badge outline inline-flex items-center gap-1"><FileText className="w-3 h-3" aria-hidden="true" /> Document complet publié</span>
                  )}
                  {!journal && parties.length > 0 && (
                    <span className="badge outline inline-flex items-center gap-1"><FileText className="w-3 h-3" aria-hidden="true" /> {parties.length} partie(s) amendée(s) (historique)</span>
                  )}
                  {u.formation_requise && (
                    <span className="badge primary inline-flex items-center gap-1">
                      <GraduationCap className="w-3 h-3" aria-hidden="true" /> {u.formation_titre || 'Formation requise'}
                    </span>
                  )}
                  <span className="badge outline inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> {appliques} appliqué(s)
                  </span>
                  {u.formation_requise && (
                    <span className="badge outline inline-flex items-center gap-1">
                      <GraduationCap className="w-3 h-3" aria-hidden="true" /> {formationsRealisees} formation(s) réalisée(s)
                    </span>
                  )}
                  <span className="badge outline">{u.shared_aerodrome_ids?.length > 0 ? diffusionLabel(u) : 'Tous exploitants du document'}</span>
                </div>

                {!journal && parties.length > 0 && (
                  <details className="text-[11px]">
                    <summary className="cursor-pointer text-brand hover:underline">Détail des parties amendées (historique)</summary>
                    <div className="mt-1.5 space-y-1.5">
                      {parties.map((p, idx) => (
                        <div key={idx} className="rounded-lg border border-border bg-card p-2">
                          <div className="flex items-center gap-1.5 flex-wrap mb-1">
                            <span className="badge outline text-[11px]">{p.type}</span>
                            {p.reference && <span className="font-mono text-muted-foreground">{p.reference}</span>}
                            {p.titre && <span className="font-medium text-foreground">{p.titre}</span>}
                          </div>
                          <p className="text-foreground whitespace-pre-wrap">{p.contenu}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

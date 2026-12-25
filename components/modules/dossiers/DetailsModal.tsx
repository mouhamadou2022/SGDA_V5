// components/modules/dossiers/DetailsModal.tsx
'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, memo, useEffect } from 'react'
import { FolderOpen, User, Send, Clock, FileText, Download, CheckCircle2, Upload, X, Eye, ListChecks, Loader2, Trash2, ShieldCheck, RotateCcw } from 'lucide-react'
import { FormShell } from '@/components/ui/FormShell'
import { useAppStore, type Dossier, type DossierAnalyseResult } from '@/lib/store'
import { uploadPreuveFile, uploadDossierFile } from '@/lib/dossierFileUpload'
import { kitDocAgent } from '@/lib/ia/agents/kitDocAgent'
import { infoStatutAssignment, statutEffectifDossier } from '@/lib/dossiersStatuts'
import { DemanderAvisModal } from '@/components/ui/DemanderAvisModal'

const CATEGORIES_DOSSIERS = [
  { id: 'reglementaire', label: 'Réglementaire' },
  { id: 'technique', label: 'Technique' },
  { id: 'operationnel', label: 'Opérationnel' },
  { id: 'surveillance', label: 'Surveillance' },
  { id: 'formation', label: 'Formation' },
  { id: 'financier', label: 'Financier' },
]

function getCouleurStatut(statut: string): string {
  const couleurs: Record<string, string> = {
    'en_cours': 'badge primary',
    'en_validation': 'badge warning',
    'en_attente': 'badge warning',
    'termine': 'badge success',
    'archive': 'badge neutral'
  }
  return couleurs[statut] || 'badge neutral'
}

function getLibelleStatut(statut: string): string {
  const libelles: Record<string, string> = {
    'en_cours': 'En cours',
    'en_validation': 'En validation',
    'en_attente': 'En attente',
    'termine': 'Terminé',
    'archive': 'Archivé'
  }
  return libelles[statut] || statut
}

function getCouleurScore(score: number): string {
  if (score >= 75) return 'badge success'
  if (score >= 50) return 'badge warning'
  return 'badge danger'
}

function AnalyseResultPanel({ analyse }: { analyse: DossierAnalyseResult }) {
  return (
    <div className="space-y-2 p-2 bg-brand-soft/40 rounded-lg border border-border">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-brand flex items-center gap-1">
          <AerorisqMark className="w-3.5 h-3.5" /> Avis IA — {analyse.nom_fichier}
        </p>
        <div className="flex items-center gap-2">
          <span className={`${getCouleurScore(analyse.score_global)} text-xs`}>{analyse.score_global}/100</span>
          <span className="text-[11px] text-muted-foreground">confiance {analyse.confiance}%</span>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {analyse.criteres.map(c => (
          <div key={c.nom} className="bg-background rounded p-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium">{c.nom}</span>
              <span className={`text-[11px] font-bold ${c.satisfait ? 'text-success' : 'text-danger'}`}>{c.score}</span>
            </div>
            {c.commentaire && <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">{c.commentaire}</p>}
          </div>
        ))}
      </div>
      {analyse.references_reglementaires.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold text-foreground">Références réglementaires détectées</p>
          <div className="flex flex-wrap gap-1">
            {analyse.references_reglementaires.map((r, i) => (
              <span key={i} className="badge outline text-[11px]">{r}</span>
            ))}
          </div>
        </div>
      )}
      {analyse.reserves.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold text-danger">Réserves</p>
          {analyse.reserves.map((r, i) => <p key={i} className="text-[11px] text-foreground">• {r}</p>)}
        </div>
      )}
      {analyse.recommandations.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold text-success">Recommandations</p>
          {analyse.recommandations.map((r, i) => <p key={i} className="text-[11px] text-foreground">• {r}</p>)}
        </div>
      )}
    </div>
  )
}

const RESULTATS = ['SA', 'NS', 'NA', 'NV'] as const
const RESULTATS_LABELS: Record<string, { label: string; cls: string }> = {
  SA: { label: 'Satisfaisant', cls: 'badge success' },
  NS: { label: 'Non satisfaisant', cls: 'badge danger' },
  NA: { label: 'Non applicable', cls: 'badge neutral' },
  NV: { label: 'Non vérifié', cls: 'badge warning' },
}

interface ChecklistTraitementSectionProps {
  dossier: Dossier
  canProcess: boolean
}

function ChecklistTraitementSection({ dossier, canProcess }: ChecklistTraitementSectionProps) {
  const setChecklistTraitement = useAppStore(s => s.setChecklistTraitement)
  const mettreAJourItemChecklist = useAppStore(s => s.mettreAJourItemChecklist)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const items = dossier.checklist_traitement || []

  const handleGenerate = async () => {
    setLoading(true)
    setError('')
    try {
      const generated = await kitDocAgent.genererChecklistTraitement({
        titre: dossier.titre,
        categorie: dossier.categorie,
        instructions: dossier.instructions,
        aerodromeId: dossier.aerodrome_id,
      })
      if (generated.length > 0) {
        await setChecklistTraitement(dossier.id, generated)
      } else {
        setError('La génération IA n\'a retourné aucun élément — réessayez.')
      }
    } catch (e) {
      setError('Erreur lors de la génération de la checklist.')
      console.error('Erreur génération checklist traitement:', e)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-brand uppercase flex items-center gap-1">
          <ListChecks className="w-3.5 h-3.5" /> Checklist de traitement
          {dossier.checklist_generee_le && (
            <span className="text-[11px] text-muted-foreground font-normal normal-case">
              générée le {new Date(dossier.checklist_generee_le).toLocaleDateString('fr-FR')}
            </span>
          )}
        </p>
        {canProcess && (
        <button
          onClick={handleGenerate}
          disabled={loading}
          className="btn btn-primary btn-xs gap-1"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <AerorisqMark className="w-3 h-3" />}
          {items.length > 0 ? 'Régénérer' : 'Générer par IA'}
        </button>
        )}
      </div>
      {error && <p className="text-[11px] text-danger">{error}</p>}
      {items.length > 0 && (
        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
          {items.map(item => (
            <div key={item.id} className="border border-border rounded-lg p-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold flex items-center gap-1">
                  <span className="font-mono text-[11px] text-muted-foreground">{item.numero}</span>
                  {item.point_verification}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {RESULTATS.map(r => (
                  <button
                    key={r}
                    onClick={() => mettreAJourItemChecklist(dossier.id, item.id, r)}
                    disabled={!canProcess}
                    className={`text-[11px] px-1.5 py-0.5 rounded font-medium transition-all ${
                      (item.resultat || item.prediction) === r ? RESULTATS_LABELS[r].cls : 'btn-secondary'
                    }`}
                    title={canProcess ? RESULTATS_LABELS[r].label : 'Lecture seule'}
                  >
                    {r}
                  </button>
                ))}
                {!item.resultat && (
                  <span className="text-[11px] text-muted-foreground ml-auto">prédiction IA : {item.prediction} ({item.confiance}%)</span>
                )}
              </div>
              {item.reference_reglementaire && (
                <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <FileText className="w-2.5 h-2.5" /> {item.reference_reglementaire}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface FormulairesSectionProps {
  dossier: Dossier
  canManage: boolean
}

function FormulairesSection({ dossier, canManage }: FormulairesSectionProps) {
  const ajouterFormulaireDossier = useAppStore(s => s.ajouterFormulaireDossier)
  const retirerFormulaireDossier = useAppStore(s => s.retirerFormulaireDossier)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return
    setFiles(prev => [...prev, ...Array.from(e.target.files!)])
  }

  const handleUpload = async () => {
    if (files.length === 0) return
    setUploading(true)
    setError('')
    try {
      const uploaded = await Promise.all(files.map(async f => ({
        nom: f.name,
        url: await uploadDossierFile(f, dossier.id),
        taille: f.size,
        type: f.type,
      })))
      for (const u of uploaded) {
        await ajouterFormulaireDossier(dossier.id, u)
      }
      setFiles([])
    } catch (e) {
      setError('Erreur lors de l\'upload des formulaires.')
      console.error('Erreur upload formulaire:', e)
    } finally {
      setUploading(false)
    }
  }

  const formulaires = dossier.formulaires || []

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-brand uppercase flex items-center gap-1">
        <Upload className="w-3.5 h-3.5" /> Formulaires ({formulaires.length})
      </p>
      {formulaires.length > 0 && (
        <div className="space-y-1">
          {formulaires.map(f => (
            <div key={f.id} className="flex items-center gap-2 p-2 border border-border rounded-lg text-xs">
              <FileText className="w-3.5 h-3.5 text-brand shrink-0" />
              <span className="flex-1 truncate">{f.nom}</span>
              <span className="text-muted-foreground shrink-0 text-[11px]">{new Date(f.date_upload).toLocaleDateString('fr-FR')}</span>
              <a href={f.url} download={f.nom} className="btn btn-ghost btn-xs p-0 shrink-0" title="Télécharger" aria-label={`Télécharger ${f.nom}`}><Download className="w-3 h-3" /></a>
              {canManage && (
                <button onClick={() => retirerFormulaireDossier(dossier.id, f.id)} className="btn btn-ghost btn-xs p-0 text-danger shrink-0" aria-label="Retirer" title="Retirer"><Trash2 className="w-3 h-3" /></button>
              )}
            </div>
          ))}
        </div>
      )}
      {canManage ? (
        <div className="border border-dashed border-border rounded-lg p-2">
          <input type="file" aria-label="Ajouter des formulaires (checklist signée, avis, rapport)" multiple onChange={handleFiles} className="hidden" id={`formulaires-${dossier.id}`}
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" />
          <label htmlFor={`formulaires-${dossier.id}`} className="cursor-pointer flex items-center gap-2 text-xs text-muted-foreground">
            <Upload className="w-4 h-4" /> Ajouter des formulaires (checklist signée, avis, rapport…)
          </label>
          {files.length > 0 && (
            <div className="space-y-1 mt-2">
              {files.map((f, i) => (
                <div key={i} className="flex items-center justify-between bg-brand-soft rounded px-2 py-1 text-[11px]">
                  <span className="truncate flex-1">{f.name}</span>
                  <button type="button" onClick={() => setFiles(prev => prev.filter((_, j) => j !== i))} className="btn btn-ghost btn-xs text-danger p-0" aria-label={`Retirer ${f.name}`}><X className="w-3 h-3" /></button>
                </div>
              ))}
              <button type="button" onClick={handleUpload} disabled={uploading} className="btn btn-primary btn-xs w-full gap-1">
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                Associer {files.length} fichier(s)
              </button>
            </div>
          )}
          {error && <p className="text-[11px] text-danger mt-1" role="alert">{error}</p>}
        </div>
      ) : formulaires.length === 0 ? (
        <p className="text-[11px] text-foreground/55">Aucun formulaire associé pour l&apos;instant.</p>
      ) : null}
    </div>
  )
}

interface AssignmentCardProps {
  assignment: any
  dossierId: string
  dossierStatut: string
  userRole: string
  user: { id: string; nom?: string } | null
  utilisateurs: { id: string; role: string; prenom: string; nom: string }[]
  isAdmin: boolean
  isInspector: boolean
  canManage: boolean
  canFeedback: boolean
  onFeedback: (assignmentId: string, message: string) => void
  onReassignStart: (assignmentId: string) => void
  onReassignConfirm: () => void
  onReassignCancel: () => void
  reassignTarget: { id: string; nom: string } | null
  reassignMotif: string
  setReassignTarget: (t: { id: string; nom: string } | null) => void
  setReassignMotif: (m: string) => void
  isReassigning: boolean
  onEvaluer: (assignmentId: string, decision: 'valide' | 'retour', commentaire: string) => void
}

const AssignmentCard = memo(function AssignmentCard({
  assignment: a, dossierId, dossierStatut, userRole, user, utilisateurs,
  isAdmin, isInspector, canManage, canFeedback,
  onFeedback, onReassignStart, onReassignConfirm, onReassignCancel,
  reassignTarget, reassignMotif, setReassignTarget, setReassignMotif, isReassigning,
  onEvaluer,
}: AssignmentCardProps) {
  const updateAssignment = useAppStore(s => s.updateAssignment)
  const accuserReceptionAssignment = useAppStore(s => s.accuserReceptionAssignment)

  const [localProgression, setLocalProgression] = useState<number>(a.progression)
  const [showAccuseId, setShowAccuseId] = useState(false)
  const [commentaireAccuse, setCommentaireAccuse] = useState('')
  const [preuvesFiles, setPreuvesFiles] = useState<File[]>([])
  const [preuveError, setPreuveError] = useState('')
  const [fbText, setFbText] = useState('')
  const [evalComment, setEvalComment] = useState('')

  const isOwn = user?.id === a.inspecteur_id && userRole === 'inspector'

  useEffect(() => {
    setLocalProgression(a.progression)
    // Réinitialise l'erreur de preuve quand le statut change (réassignation, retour…).
    setPreuveError('')
  }, [a.progression, a.statut])

  const handleAccuserReception = () => {
    accuserReceptionAssignment(dossierId, a.id, commentaireAccuse)
    setShowAccuseId(false)
    setCommentaireAccuse('')
  }

  const persisterProgression = (val: number) => {
    const statut = val === 100 ? 'termine' as const : (val > 0 ? 'en_cours' as const : a.statut)
    updateAssignment(dossierId, a.id, {
      progression: val as 0 | 25 | 50 | 75 | 100,
      statut: val === 100 && a.statut !== 'termine' ? 'en_validation' : statut,
      historique: [...a.historique, {
        date: new Date().toISOString(),
        action: val === 100 ? 'Travail terminé, en attente de validation' : `Progression: ${val}%`,
        details: '',
      }],
    })
  }

  const handleProgressionChange = (val: number) => {
    setPreuveError('')
    setLocalProgression(val)
    if (val === 100) {
      // Sans preuve on n'enregistre pas 100 % : on affiche l'upload et on
      // attend la soumission (sinon l'UI de preuve ne s'affiche jamais).
      if (a.preuves.length === 0) {
        setPreuveError('Joignez au moins un fichier, puis soumettez-le pour terminer.')
        return
      }
      persisterProgression(100)
      return
    }
    persisterProgression(val)
  }

  const handlePreuvesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return
    setPreuvesFiles(prev => [...prev, ...Array.from(e.target.files!)])
  }

  const handleRemovePreuve = (index: number) => {
    setPreuvesFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handleSubmitPreuves = async () => {
    if (preuvesFiles.length === 0) return
    setPreuveError('')
    try {
      const newPreuves = await Promise.all(preuvesFiles.map(async f => ({
        nom: f.name,
        url: await uploadPreuveFile(f, dossierId, a.id),
        taille: f.size,
        type: f.type,
        date_upload: new Date().toISOString(),
      })))
      const terminer = localProgression === 100
      updateAssignment(dossierId, a.id, {
        preuves: [...a.preuves, ...newPreuves],
        ...(terminer ? { progression: 100 as const, statut: 'en_validation' as const } : {}),
        historique: [...a.historique, {
          date: new Date().toISOString(),
          action: terminer
            ? `${preuvesFiles.length} preuve(s) soumise(s) — travail terminé`
            : `${preuvesFiles.length} preuve(s) soumise(s)`,
          details: preuvesFiles.map(f => f.name).join(', '),
        }],
      })
      setPreuvesFiles([])
    } catch (err) {
      console.error('[dossiers] Échec envoi preuves:', err)
      setPreuveError("Échec de l'envoi des preuves. Réessayez.")
    }
  }

  const isTerminated = dossierStatut === 'termine' || dossierStatut === 'archive'

  return (
    <div key={a.id} className="border border-border rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-brand text-brand-foreground flex items-center justify-center text-[11px] font-bold">
            {String(a.inspecteur_nom).split(' ').map((n: string) => n[0]).join('').slice(0, 2)}
          </div>
          <span className="font-medium text-sm">{a.inspecteur_nom}</span>
        </div>
        <span className={`${infoStatutAssignment(a.statut).className} text-xs`}>
          {infoStatutAssignment(a.statut).label}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <div className="progress flex-1 h-1.5">
          <div className="progress-bar" style={{ width: `${localProgression}%` }} />
        </div>
        <span className="text-xs font-medium">{localProgression}%</span>
      </div>

      {isOwn && a.statut === 'attribue' && !isTerminated && (
        showAccuseId ? (
          <div className="space-y-1 p-2 bg-brand-soft rounded-lg">
            <p className="text-xs font-medium">Accuser réception du dossier</p>
            <textarea aria-label="Commentaire (optionnel)..." value={commentaireAccuse}
              onChange={e => setCommentaireAccuse(e.target.value)}
              placeholder="Commentaire (optionnel)..." className="form-textarea text-xs" rows={2} />
            <div className="flex gap-1">
              <button type="button" onClick={() => { setShowAccuseId(false); setCommentaireAccuse('') }} className="btn btn-ghost btn-xs">Annuler</button>
              <button type="button" onClick={handleAccuserReception} className="btn btn-primary btn-xs">Confirmer</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setShowAccuseId(true)} className="btn btn-primary btn-xs w-full gap-1">
            <CheckCircle2 className="w-3 h-3" /> Accuser réception
          </button>
        )
      )}

      {isOwn && a.statut !== 'attribue' && a.statut !== 'termine' && a.statut !== 'valide' && !isTerminated && (
        <div className="space-y-1">
          <div className="flex justify-between gap-1" role="group" aria-label="Progression du traitement">
            {[0, 25, 50, 75, 100].map(val => (
              <button key={val} type="button"
                onClick={() => handleProgressionChange(val)}
                aria-pressed={localProgression === val}
                className={`flex-1 text-[11px] py-1 rounded font-medium transition-all ${
                  localProgression === val ? 'btn-primary shadow-md' : 'btn-secondary'
                }`}
              >
                {val}%
              </button>
            ))}
          </div>
          {preuveError && <p className="text-[11px] text-danger">{preuveError}</p>}
          {localProgression === 100 && (
            <>
              {a.preuves.length === 0 && preuvesFiles.length === 0 ? (
                <div className="border border-dashed border-border rounded-lg p-2">
                  <input type="file" aria-label="Importer des fichiers de preuve" multiple onChange={handlePreuvesUpload}
                    className="hidden" id={`preuves-${a.id}`}
                    accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" />
                  <label htmlFor={`preuves-${a.id}`} className="cursor-pointer flex items-center gap-2 text-xs text-muted-foreground">
                    <Upload className="w-4 h-4" /> Ajouter des fichiers
                  </label>
                </div>
              ) : null}
              {preuvesFiles.length > 0 && (
                <div className="space-y-1">
                  {preuvesFiles.map((f, i) => (
                    <div key={i} className="flex items-center justify-between bg-brand-soft rounded px-2 py-1 text-[11px]">
                      <span className="truncate flex-1">{f.name}</span>
                      <button type="button" onClick={() => handleRemovePreuve(i)} className="btn btn-ghost btn-xs text-danger p-0" aria-label={`Retirer ${f.name}`}>
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  <button onClick={handleSubmitPreuves} className="btn btn-primary btn-xs w-full gap-1">
                    <Upload className="w-3 h-3" /> Soumettre {preuvesFiles.length} fichier(s)
                  </button>
                </div>
              )}
              {a.preuves.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-success">Preuves ({a.preuves.length})</p>
                  {a.preuves.map((p: any, i: number) => (
                    <div key={i} className="flex items-center gap-1 text-[11px]">
                      <FileText className="w-3 h-3 text-success shrink-0" />
                      <span className="flex-1 truncate">{p.nom}</span>
                      <a href={p.url} download={p.nom} className="btn btn-ghost btn-xs p-0" aria-label={`Télécharger la preuve ${p.nom}`}>
                        <Download className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {canFeedback && (
        <div className="flex gap-1">
          <input aria-label={`Feedback pour ${a.inspecteur_nom}...`} value={fbText}
            onChange={e => setFbText(e.target.value)}
            placeholder={`Feedback pour ${a.inspecteur_nom}...`}
            className="form-input text-xs flex-1" />
          <button onClick={() => { if (fbText.trim()) { onFeedback(a.id, fbText); setFbText('') } }}
            disabled={!fbText.trim()}
            className="btn btn-primary btn-xs gap-1">
            <Send className="w-3 h-3" /> Envoyer
          </button>
        </div>
      )}

      {canManage && a.statut === 'en_validation' && a.progression === 100 && !isTerminated && a.inspecteur_id === user?.id && (
        <p className="text-xs text-muted-foreground p-2 bg-warning-soft/40 rounded-lg border border-warning/30">
          Vous êtes l&apos;inspecteur assigné : la validation du travail doit être faite par un autre administrateur.
        </p>
      )}

      {canManage && a.inspecteur_id !== user?.id && a.statut === 'en_validation' && a.progression === 100 && !isTerminated && (
        <div className="space-y-1 p-2 bg-success-soft/50 rounded-lg border border-success/30">
          <p className="text-xs font-semibold flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-success" /> Évaluation du travail inspecteur
          </p>
          <textarea aria-label="Avis du chef (optionnel)..." value={evalComment}
            onChange={e => setEvalComment(e.target.value)}
            placeholder="Avis du chef (optionnel)..."
            className="form-textarea text-xs" rows={2} />
          <div className="flex gap-1">
            <button onClick={() => { onEvaluer(a.id, 'valide', evalComment); setEvalComment('') }}
              className="btn btn-success btn-xs flex-1 gap-1">
              <CheckCircle2 className="w-3 h-3" /> Valider
            </button>
            <button onClick={() => { onEvaluer(a.id, 'retour', evalComment); setEvalComment('') }}
              className="btn btn-warning btn-xs flex-1 gap-1">
              <RotateCcw className="w-3 h-3" /> Retourner
            </button>
          </div>
        </div>
      )}

      {canManage && a.statut !== 'termine' && a.statut !== 'valide' && !isTerminated && (
        <div className="pt-1">
          {isReassigning ? (
            <div className="flex gap-1 items-center">
              <select aria-label="Sélectionner le nouvel inspecteur" value={reassignTarget?.id || ''}
                onChange={e => {
                  const u = utilisateurs?.find(u => u.id === e.target.value)
                  setReassignTarget(u ? { id: u.id, nom: `${u.prenom} ${u.nom}` } : null)
                }}
                className="form-select text-xs flex-1" style={{ backgroundPosition: 'right 0.4rem center' }}>
                <option value="">Nouvel inspecteur...</option>
                {utilisateurs?.filter(u => u.role === 'inspector' && u.id !== a.inspecteur_id).map(u => (
                  <option key={u.id} value={u.id}>{u.prenom} {u.nom}</option>
                ))}
              </select>
              <input aria-label="Motif..." value={reassignMotif}
                onChange={e => setReassignMotif(e.target.value)}
                placeholder="Motif..." className="form-input text-xs flex-1" />
              <button onClick={onReassignConfirm} disabled={!reassignTarget || !reassignMotif.trim()}
                className="btn btn-warning btn-xs gap-1">
                <User className="w-3 h-3" /> Réassigner
              </button>
              <button onClick={onReassignCancel} className="btn btn-ghost btn-xs">Annuler</button>
            </div>
          ) : (
            <button onClick={() => onReassignStart(a.id)}
              className="btn btn-ghost btn-xs text-warning gap-1">
              <User className="w-3 h-3" /> Réassigner
            </button>
          )}
        </div>
      )}

      {(canManage || isInspector) && a.feedbacks.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-border">
          {a.feedbacks.map((fb: any, i: number) => (
            <div key={i} className={`text-xs p-2 rounded-lg ${fb.role === 'chef' ? 'bg-brand-soft' : 'bg-brand-soft/50'}`}>
              <span className="font-semibold">{fb.auteur_nom}</span>
              <span className="text-muted-foreground"> — {fb.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
})

interface DetailsModalProps {
  dossier: Dossier | null
  open: boolean
  onClose: () => void
  userRole: string
  user: { id: string; nom?: string } | null
  utilisateurs: { id: string; role: string; prenom: string; nom: string; statut?: string }[]
  onRequestExtend: () => void
  onTraiterExtension?: (dossierId: string, extensionIndex: number, statut: 'approuve' | 'refuse') => void
  onAddFeedback: (dossierId: string, assignmentId: string, feedback: {
    auteur_id: string
    auteur_nom: string
    role: 'chef'
    type: 'info'
    message: string
  }) => void
  onReassign: (dossierId: string, assignmentId: string, newInspectorId: string, newInspectorNom: string, motif: string) => void
}

export default function DetailsModal({
  dossier: d,
  open,
  onClose,
  userRole,
  user,
  utilisateurs,
  onRequestExtend,
  onTraiterExtension,
  onAddFeedback,
  onReassign,
}: DetailsModalProps) {
  const [reassignTarget, setReassignTarget] = useState<{ id: string; nom: string } | null>(null)
  const [reassignMotif, setReassignMotif] = useState('')
  const [reassignDossierId, setReassignDossierId] = useState('')
  const [reassignAssignmentId, setReassignAssignmentId] = useState('')
  const [analysingFile, setAnalysingFile] = useState<string | null>(null)
  const [newAssigneeId, setNewAssigneeId] = useState('')
  const [assigning, setAssigning] = useState(false)
  const [assignError, setAssignError] = useState('')
  const [showDemanderAvis, setShowDemanderAvis] = useState(false)
  const enregistrerAnalyseIA = useAppStore(s => s.enregistrerAnalyseIA)
  const evaluerTravailInspecteur = useAppStore(s => s.evaluerTravailInspecteur)
  const addAssignment = useAppStore(s => s.addAssignment)

  const inspecteursDisponibles = (utilisateurs || []).filter(u =>
    u.role === 'inspector' &&
    u.statut !== 'inactif' &&
    !(d?.assignments || []).some(a => a.inspecteur_id === u.id),
  )
  const aExtensionEnAttente = Boolean(d?.extensions?.some(e => e.statut === 'en_attente'))

  const handleAssigner = async () => {
    if (!d || !newAssigneeId || assigning) return
    const u = utilisateurs.find(x => x.id === newAssigneeId)
    if (!u) return
    setAssigning(true)
    setAssignError('')
    try {
      await addAssignment(d.id, {
        inspecteur_id: u.id,
        inspecteur_nom: `${u.prenom} ${u.nom}`.trim(),
        statut: 'attribue',
        progression: 0,
      })
      setNewAssigneeId('')
    } catch (error) {
      console.error('[dossiers] Échec assignation:', error)
      setAssignError("Échec de l'assignation. Réessayez.")
    } finally {
      setAssigning(false)
    }
  }

  const handleAnalyserFichier = async (f: { nom: string; url: string }) => {
    if (!d || analysingFile) return
    setAnalysingFile(f.nom)
    try {
      const analyse = await kitDocAgent.analyserDocumentDossier({
        nomFichier: f.nom,
        titre: d.titre,
        categorie: d.categorie,
        instructions: d.instructions,
        fichierUrl: f.url,
        aerodromeId: d.aerodrome_id,
      })
      await enregistrerAnalyseIA(d.id, f.nom, analyse)
    } catch (e) {
      console.error('Erreur analyse IA document:', e)
    } finally {
      setAnalysingFile(null)
    }
  }

  const handleEvaluer = (assignmentId: string, decision: 'valide' | 'retour', commentaire: string) => {
    if (!d) return
    evaluerTravailInspecteur(d.id, assignmentId, decision, commentaire)
  }

  const handleReassign = () => {
    if (!reassignTarget || !reassignMotif.trim() || !reassignDossierId || !reassignAssignmentId) return
    onReassign(reassignDossierId, reassignAssignmentId, reassignTarget.id, reassignTarget.nom, reassignMotif)
    setReassignTarget(null)
    setReassignMotif('')
    setReassignDossierId('')
    setReassignAssignmentId('')
  }

  const handleFeedback = (assignmentId: string, message: string) => {
    if (!d || !message.trim()) return
    onAddFeedback(d.id, assignmentId, {
      auteur_id: user?.id || '',
      auteur_nom: user?.nom || 'Chef',
      role: 'chef',
      type: 'info',
      message,
    })
  }

  const isAdmin = userRole === 'admin'
  const isInspector = userRole === 'inspector'
  const canManage = isAdmin
  const canFeedback = isAdmin
  const estAssigne = !!user?.id && (
    d?.inspecteur_id === user.id ||
    (d?.assignments ?? []).some(a => a.inspecteur_id === user.id)
  )
  const canProcess = isInspector && estAssigne
  const canRequestExtend = isInspector && estAssigne

  return (
    <FormShell
      open={open}
      onClose={onClose}
      title={`Détails — ${d?.reference || ''}`}
      icon={FolderOpen}
      size="4xl"
      dataRole={userRole}
      progress={d?.progression ?? 0}
      footer={
        <div className="flex items-center justify-between gap-3 w-full flex-wrap">
          <span className="text-xs text-foreground/55">
            {d ? `Progression du dossier : ${d.progression}%` : ''}
          </span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Référence', value: d?.reference },
            { label: 'Catégorie', value: CATEGORIES_DOSSIERS.find(c => c.id === d?.categorie)?.label },
            { label: 'Date création', value: d?.created_at && new Date(d.created_at).toLocaleDateString('fr-FR') },
            { label: 'Date limite', value: d?.date_limite && new Date(d.date_limite).toLocaleDateString('fr-FR') },
          ].map(row => (
            <div key={row.label}>
              <p className="text-xs text-muted-foreground">{row.label}</p>
              <p className="font-medium">{row.value || '—'}</p>
            </div>
          ))}
          <div className="col-span-2">
            <p className="text-xs text-muted-foreground">Titre</p>
            <p className="font-medium">{d?.titre}</p>
          </div>
          <div className="col-span-2">
            <p className="text-xs text-muted-foreground">Statut</p>
            <span className={getCouleurStatut(d ? statutEffectifDossier(d) : '')}>
              {getLibelleStatut(d ? statutEffectifDossier(d) : '')}
            </span>
          </div>
        </div>

        {d?.instructions && (
          <div>
            <p className="text-xs font-semibold text-brand uppercase mb-1">Instructions</p>
            <p className="text-sm bg-brand-soft/30 p-3 rounded-lg">{d.instructions}</p>
          </div>
        )}

        {d && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm gap-1.5"
              onClick={() => setShowDemanderAvis(true)}
              title="Demander l'avis d'un collègue ANACIM ou d'un exploitant sur un point précis"
            >
              <Send className="w-3.5 h-3.5" />
              Demander un avis
            </button>
          </div>
        )}

        {d?.fichiers && d.fichiers.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-brand uppercase flex items-center gap-1 mb-2">
              <FileText className="w-3 h-3" /> Fichiers joints ({d.fichiers.length})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {d.fichiers.map((f, i) => {
                const analyse = d.analyses_ia?.[f.nom]
                return (
                  <div key={i} className="border border-border rounded-lg p-2 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs">
                      <FileText className="w-4 h-4 shrink-0 text-brand" />
                      <span className="flex-1 truncate">{f.nom}</span>
                      <span className="text-muted-foreground shrink-0">{(f.taille / 1024).toFixed(0)} Ko</span>
                      <a href={f.url} target="_blank" rel="noopener noreferrer"
                        className="btn btn-ghost btn-xs shrink-0" title="Visualiser" aria-label={`Visualiser ${f.nom}`}>
                        <Eye className="w-3 h-3" />
                      </a>
                      <a href={f.url} download={f.nom}
                        className="btn btn-ghost btn-xs shrink-0" title="Télécharger" aria-label={`Télécharger ${f.nom}`}>
                        <Download className="w-3 h-3" />
                      </a>
                    </div>
                    {canProcess && (
                    <button
                      onClick={() => handleAnalyserFichier(f)}
                      disabled={!!analysingFile}
                      className="btn btn-ghost btn-xs gap-1 border border-border w-full"
                      title="Évaluer le document par l'agent AERORISQ (score, critères, réserves)"
                    >
                      {analysingFile === f.nom
                        ? <Loader2 className="w-3 h-3 animate-spin" />
                        : <AerorisqMark className="w-3 h-3 text-brand" />}
                      {analysingFile === f.nom ? 'Analyse en cours...' : 'Analyser par IA'}
                    </button>
                    )}
                    {analyse && <AnalyseResultPanel analyse={analyse} />}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {d && (
          <ChecklistTraitementSection dossier={d} canProcess={canProcess} />
        )}

        {d && (
          <FormulairesSection dossier={d} canManage={canManage} />
        )}

        {(canManage || (d?.assignments && d.assignments.length > 0)) && d && (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-brand uppercase flex items-center gap-1">
              <User className="w-3 h-3" /> Assignations ({d.assignments?.length || 0})
            </p>

            {canManage && d.statut !== 'termine' && d.statut !== 'archive' && (
              <div className="p-3 rounded-xl border border-dashed border-border bg-background/40 space-y-2">
                <label htmlFor="assign-inspector-select" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-brand" /> Assigner un inspecteur
                </label>
                {inspecteursDisponibles.length === 0 ? (
                  <p className="text-xs text-foreground/55">
                    Tous les inspecteurs actifs sont déjà assignés à ce dossier.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      id="assign-inspector-select"
                      aria-label="Choisir l'inspecteur à assigner"
                      value={newAssigneeId}
                      onChange={e => setNewAssigneeId(e.target.value)}
                      disabled={assigning}
                      className="form-select text-sm flex-1 min-w-[200px]"
                    >
                      <option value="">Sélectionner un inspecteur…</option>
                      {inspecteursDisponibles.map(u => (
                        <option key={u.id} value={u.id}>{u.prenom} {u.nom}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAssigner()}
                      disabled={!newAssigneeId || assigning}
                      className="btn btn-primary btn-sm gap-1.5"
                    >
                      {assigning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <User className="w-3.5 h-3.5" />}
                      {assigning ? 'Assignation…' : 'Assigner'}
                    </button>
                  </div>
                )}
                {assignError && <p role="alert" className="text-xs text-danger">{assignError}</p>}
              </div>
            )}

            {(!d.assignments || d.assignments.length === 0) && !canManage && (
              <p className="text-xs text-foreground/55">Aucun inspecteur n&apos;est encore assigné à ce dossier.</p>
            )}

            {(d.assignments || []).map(a => (
              <AssignmentCard
                key={a.id}
                assignment={a}
                dossierId={d.id}
                dossierStatut={d.statut}
                userRole={userRole}
                user={user}
                utilisateurs={utilisateurs}
                isAdmin={isAdmin}
                isInspector={isInspector}
                canManage={canManage}
                canFeedback={canFeedback}
                onFeedback={handleFeedback}
                onReassignStart={(aid) => { setReassignAssignmentId(aid); setReassignDossierId(d.id) }}
                onReassignConfirm={handleReassign}
                onReassignCancel={() => { setReassignAssignmentId(''); setReassignDossierId('') }}
                reassignTarget={reassignTarget}
                reassignMotif={reassignMotif}
                setReassignTarget={setReassignTarget}
                setReassignMotif={setReassignMotif}
                isReassigning={reassignAssignmentId === a.id && reassignDossierId === d.id}
                onEvaluer={handleEvaluer}
              />
            ))}
          </div>
        )}

        {((canRequestExtend) || (canManage && d && d.statut !== 'termine' && d.statut !== 'archive')) && d && d.statut !== 'termine' && d.statut !== 'archive' && (
          <div className="pt-2 space-y-1.5">
            <button
              type="button"
              onClick={onRequestExtend}
              disabled={aExtensionEnAttente}
              className="btn btn-primary btn-sm gap-1.5"
              title={aExtensionEnAttente ? 'Une demande d’extension est déjà en attente de traitement' : undefined}
            >
              <Clock className="w-3.5 h-3.5" />
              {canManage ? 'Prolonger le délai' : 'Demander une extension de délai'}
            </button>
            {aExtensionEnAttente && (
              <p className="text-xs text-warning">
                Une demande d&apos;extension est en attente de traitement par l&apos;administrateur.
              </p>
            )}
          </div>
        )}
        {d?.extensions && d.extensions.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-brand uppercase flex items-center gap-1">
              <Clock className="w-3 h-3" /> Extensions de délai ({d.extensions.length})
            </p>
            {d.date_limite_initiale && (
              <p className="text-xs text-foreground/55">
                Délai initial : {new Date(d.date_limite_initiale).toLocaleDateString('fr-FR')} · Délai actuel :{' '}
                <strong className="text-foreground">{d.date_limite ? new Date(d.date_limite).toLocaleDateString('fr-FR') : '—'}</strong>
              </p>
            )}
            {d.extensions.map((ext, i) => {
              const statutLabel = ext.statut === 'approuve' ? 'Approuvée' : ext.statut === 'refuse' ? 'Refusée' : 'En attente'
              const statutClass = ext.statut === 'approuve' ? 'badge success' : ext.statut === 'refuse' ? 'badge danger' : 'badge warning'
              return (
                <div key={i} className="flex flex-wrap items-start justify-between gap-2 p-2.5 border border-border rounded-xl bg-background/60 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">+{ext.jours} jours</span>
                      <span className={statutClass}>{statutLabel}</span>
                    </div>
                    <p className="text-xs text-foreground/65 break-words">{ext.motif}</p>
                    <p className="text-[11px] text-foreground/45">
                      Demandée le {new Date(ext.date).toLocaleDateString('fr-FR')}
                      {ext.superieur_approbation && ext.statut !== 'en_attente' ? ` · ${ext.statut === 'approuve' ? 'approuvée' : 'refusée'} par ${ext.superieur_approbation}` : ''}
                    </p>
                  </div>
                  {canManage && ext.statut === 'en_attente' && d && d.statut !== 'termine' && d.statut !== 'archive' && (
                    <div className="flex gap-1 shrink-0">
                      <button type="button" onClick={() => onTraiterExtension?.(d.id, i, 'approuve')}
                        className="btn btn-success btn-xs gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Approuver
                      </button>
                      <button type="button" onClick={() => onTraiterExtension?.(d.id, i, 'refuse')}
                        className="btn btn-danger btn-xs gap-1">
                        <X className="w-3 h-3" /> Refuser
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {d && (
        <DemanderAvisModal
          open={showDemanderAvis}
          onClose={() => setShowDemanderAvis(false)}
          contexte={{
            type: 'dossier',
            id: d.id,
            reference: d.reference,
            titre: d.titre,
            aerodromeId: d.aerodrome_id,
            extrait: d.instructions || undefined,
          }}
          userRole={userRole}
        />
      )}
    </FormShell>
  )
}

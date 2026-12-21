// components/modules/parametres/skills/SkillsEvaluationPanel.tsx
// SGDA Studio — L1-Éval : jeux de tests inspecteurs et scoring 5 critères.
// Le scoring est déterministe et auditable (aucun juge IA supplémentaire).
// L'exécution réelle passe par l'AI Gateway et exige IA_SKILLS_ENABLED=true.

'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, Eye, History, Info,
  Play, Plus, RefreshCw, Save, Trash2, XCircle,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import {
  CRITERES_EVALUATION,
  DESCRIPTIONS_CRITERES_EVALUATION,
  LIBELLES_CRITERES_EVALUATION,
  MAX_CAS_PAR_EXECUTION,
} from '@/lib/ia/skills/evalTypes'
import type {
  CasEvaluation,
  DetailExecutionEvaluation,
  DetailJeuEvaluation,
  JeuEvaluationAvecStats,
  ResultatCasEvaluation,
} from '@/lib/ia/skills/evalTypes'
import type { StatutSkill } from '@/lib/ia/skills/types'

interface FlagsEval {
  runtimeActives: boolean
  validationDuale: boolean
}

interface SkillResumeEval {
  id: string
  nom: string
  statut: StatutSkill
  versionActive: number | null
  versions: Array<{ version: number; statut: StatutSkill }>
}

class ErreurEvalUi extends Error {
  code?: string
  details?: unknown
  constructor(message: string, code?: string, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

async function appelEval<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) {
    const details = Array.isArray(data.details) ? data.details : undefined
    throw new ErreurEvalUi(
      typeof data.error === 'string' ? data.error : `Erreur ${res.status}`,
      typeof data.code === 'string' ? data.code : undefined,
      details,
    )
  }
  return data as T
}

function ErreurBloc({ erreur }: { erreur: unknown }) {
  if (!erreur) return null
  const message = erreur instanceof Error ? erreur.message : String(erreur)
  const details = erreur instanceof ErreurEvalUi && Array.isArray(erreur.details)
    ? erreur.details as unknown[]
    : []
  return (
    <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 space-y-1" role="alert">
      <p className="flex items-start gap-1.5 text-xs font-medium text-foreground">
        <AlertTriangle className="w-4 h-4 text-danger mt-0.5 shrink-0" aria-hidden="true" />
        {message}
      </p>
      {details.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-foreground/80 space-y-0.5">
          {details.slice(0, 10).map((d, i) => <li key={i}>{String(d)}</li>)}
        </ul>
      )}
    </div>
  )
}

function lignes(texte: string): string[] {
  return texte.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR')
}

interface CasFormulaire {
  titre: string
  demande: string
  contexte: string
  attendus: string
  referencesAttendues: string
  interdits: string
  sectionsAttendues: string
  motsClesSujet: string
  actif: boolean
  ordre: string
}

const CAS_VIDE: CasFormulaire = {
  titre: '',
  demande: '',
  contexte: '',
  attendus: '',
  referencesAttendues: '',
  interdits: '',
  sectionsAttendues: '',
  motsClesSujet: '',
  actif: true,
  ordre: '0',
}

function casVersFormulaire(cas: CasEvaluation): CasFormulaire {
  return {
    titre: cas.titre,
    demande: cas.demande,
    contexte: cas.contexte,
    attendus: cas.attendus.join('\n'),
    referencesAttendues: cas.referencesAttendues.join('\n'),
    interdits: cas.interdits.join('\n'),
    sectionsAttendues: cas.sectionsAttendues.join('\n'),
    motsClesSujet: cas.motsClesSujet.join('\n'),
    actif: cas.actif,
    ordre: String(cas.ordre),
  }
}

function formulaireVersPayload(f: CasFormulaire) {
  return {
    titre: f.titre.trim(),
    demande: f.demande.trim(),
    contexte: f.contexte.trim(),
    attendus: lignes(f.attendus),
    referencesAttendues: lignes(f.referencesAttendues),
    interdits: lignes(f.interdits),
    sectionsAttendues: lignes(f.sectionsAttendues),
    motsClesSujet: lignes(f.motsClesSujet),
    actif: f.actif,
    ordre: Math.max(0, Math.floor(Number(f.ordre) || 0)),
  }
}

function scoreTone(score: number | null): string {
  if (score === null) return 'text-foreground/70'
  if (score >= 80) return 'text-success'
  if (score >= 60) return 'text-warning'
  return 'text-danger'
}

function ResultatExecution({
  execution,
  cas,
}: {
  execution: DetailExecutionEvaluation
  cas: CasEvaluation[]
}) {
  const titreCas = (caseId: string) => cas.find(c => c.id === caseId)?.titre ?? caseId.slice(0, 8)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-muted/10 p-3">
          <p className="text-[11px] text-foreground/70">Score global</p>
          <p className={`text-2xl font-semibold ${scoreTone(execution.scoreGlobal)}`}>
            {execution.scoreGlobal ?? '—'}<span className="text-xs text-foreground/70"> /100</span>
          </p>
          <p className="text-[11px] text-foreground/70">
            {execution.nbSucces}/{execution.nbCas} cas réussis · {execution.dureeMs ?? 0} ms
          </p>
        </div>
        {CRITERES_EVALUATION.map(critere => {
          const score = execution.scores[critere]
          return (
            <div
              key={critere}
              className="rounded-lg border border-border bg-card p-3"
              title={DESCRIPTIONS_CRITERES_EVALUATION[critere]}
            >
              <p className="text-[11px] text-foreground/70">{LIBELLES_CRITERES_EVALUATION[critere]}</p>
              <p className={`text-lg font-semibold ${scoreTone(score ?? null)}`}>
                {typeof score === 'number' ? score : '—'}<span className="text-xs text-foreground/70"> /100</span>
              </p>
              <div className="mt-1 h-1.5 rounded-full bg-muted/30 overflow-hidden" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${Math.max(0, Math.min(100, score ?? 0))}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      <p className="text-xs text-foreground/80">
        Skill <strong>{execution.skillId}</strong> v{execution.skillVersion}
        {execution.fournisseur ? ` · ${execution.fournisseur}` : ''}
        {execution.modele ? ` / ${execution.modele}` : ''}
        {execution.execution ? ` · ${execution.execution}` : ''}
        {' · '}{formatDate(execution.createdAt)}
      </p>

      <div className="space-y-3">
        {execution.resultats.map((resultat: ResultatCasEvaluation) => (
          <div key={resultat.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
              {resultat.statut === 'succes'
                ? <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" />
                : <XCircle className="w-4 h-4 text-danger" aria-hidden="true" />}
              <span className="font-medium">{titreCas(resultat.caseId)}</span>
              <span className={`font-semibold ${scoreTone(resultat.scoreGlobal)}`}>
                {resultat.scoreGlobal ?? '—'}/100
              </span>
              {resultat.scores && (
                <span className="text-[11px] text-foreground/70">
                  {CRITERES_EVALUATION.map(c => `${LIBELLES_CRITERES_EVALUATION[c]} ${resultat.scores?.[c] ?? '—'}`).join(' · ')}
                </span>
              )}
              {resultat.execution && (
                <span className="text-[11px] text-foreground/60">{resultat.execution} · {resultat.dureeMs ?? 0} ms</span>
              )}
            </div>
            {resultat.erreur && (
              <p className="text-xs text-danger">{resultat.erreur}</p>
            )}
            {resultat.reponse && (
              <div>
                <p className="text-[11px] font-medium text-foreground mb-1">Réponse produite (revue admin)</p>
                <pre className="whitespace-pre-wrap rounded border border-border bg-muted/10 p-2 max-h-[260px] overflow-auto text-[11px] text-foreground">
                  {resultat.reponse}
                </pre>
              </div>
            )}
            {resultat.details && (
              <div className="grid gap-2 text-[11px] text-foreground/80 sm:grid-cols-2">
                {resultat.details.completude.manquants.length > 0 && (
                  <p><strong>Points attendus manquants :</strong> {resultat.details.completude.manquants.join(' ; ')}</p>
                )}
                {resultat.details.exactitude.manquants.length > 0 && (
                  <p><strong>Références manquantes :</strong> {resultat.details.exactitude.manquants.join(' ; ')}</p>
                )}
                {resultat.details.structure.manquants.length > 0 && (
                  <p><strong>Sections manquantes :</strong> {resultat.details.structure.manquants.join(' ; ')}</p>
                )}
                {resultat.details.prudence.interditsTrouves.length > 0 && (
                  <p className="text-danger">
                    <strong>Éléments interdits présents :</strong> {resultat.details.prudence.interditsTrouves.join(' ; ')}
                  </p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function SkillsEvaluationPanel() {
  const [jeux, setJeux] = useState<JeuEvaluationAvecStats[]>([])
  const [flags, setFlags] = useState<FlagsEval>({ runtimeActives: false, validationDuale: false })
  const [chargement, setChargement] = useState(true)
  const [erreurListe, setErreurListe] = useState<unknown>(null)
  const [indisponible, setIndisponible] = useState(false)

  const [selectionId, setSelectionId] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailJeuEvaluation | null>(null)
  const [chargementDetail, setChargementDetail] = useState(false)
  const [erreurDetail, setErreurDetail] = useState<unknown>(null)
  const [messageSucces, setMessageSucces] = useState('')

  const [creationJeu, setCreationJeu] = useState(false)
  const [nouveauJeu, setNouveauJeu] = useState({ nom: '', description: '', domaine: '' })
  const [jeuDraft, setJeuDraft] = useState({ nom: '', description: '', domaine: '' })
  const [jeuInitial, setJeuInitial] = useState(JSON.stringify({ nom: '', description: '', domaine: '' }))

  const [caseFormVisible, setCaseFormVisible] = useState(false)
  const [caseEnEdition, setCaseEnEdition] = useState<string | null>(null)
  const [caseDraft, setCaseDraft] = useState<CasFormulaire>(CAS_VIDE)
  const [enregistrement, setEnregistrement] = useState(false)

  const [skills, setSkills] = useState<SkillResumeEval[]>([])
  const [skillId, setSkillId] = useState('')
  const [versionChoisie, setVersionChoisie] = useState<number | null>(null)
  const [executionEnCours, setExecutionEnCours] = useState(false)
  const [erreurExecution, setErreurExecution] = useState<unknown>(null)
  const [executionDetail, setExecutionDetail] = useState<DetailExecutionEvaluation | null>(null)

  const chargerJeux = useCallback(async () => {
    setChargement(true)
    setErreurListe(null)
    try {
      const res = await appelEval<{ jeux: JeuEvaluationAvecStats[]; flags: FlagsEval }>(
        '/api/ia/admin/evaluation/sets',
      )
      setJeux(res.jeux)
      setFlags(res.flags)
      setIndisponible(false)
    } catch (err) {
      setErreurListe(err)
      if (err instanceof ErreurEvalUi && err.code === 'EVALUATION_DB_ABSENTE') setIndisponible(true)
    } finally {
      setChargement(false)
    }
  }, [])

  const chargerSkills = useCallback(async () => {
    try {
      const res = await appelEval<{ skills: SkillResumeEval[]; flags: FlagsEval }>('/api/ia/admin/skills')
      setSkills(res.skills)
      setFlags(res.flags)
      if (res.skills.length > 0) {
        setSkillId(prev => prev || res.skills[0].id)
      }
    } catch {
      // l'onglet Skills reste la référence pour les erreurs de catalogue
    }
  }, [])

  useEffect(() => {
    void chargerJeux()
    void chargerSkills()
  }, [chargerJeux, chargerSkills])

  const chargerDetail = useCallback(async (id: string, execId?: string | null) => {
    setChargementDetail(true)
    setErreurDetail(null)
    try {
      const res = await appelEval<DetailJeuEvaluation & { flags: FlagsEval }>(
        `/api/ia/admin/evaluation/sets/${encodeURIComponent(id)}`,
      )
      setDetail(res)
      setFlags(res.flags)
      const draft = { nom: res.jeu.nom, description: res.jeu.description, domaine: res.jeu.domaine }
      setJeuDraft(draft)
      setJeuInitial(JSON.stringify(draft))
      if (execId) void ouvrirExecution(execId)
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setChargementDetail(false)
    }
  }, [])

  useEffect(() => {
    if (!selectionId) {
      setDetail(null)
      setExecutionDetail(null)
      setCaseFormVisible(false)
      setCaseEnEdition(null)
      return
    }
    setExecutionDetail(null)
    setErreurExecution(null)
    setMessageSucces('')
    setCaseFormVisible(false)
    setCaseEnEdition(null)
    void chargerDetail(selectionId)
  }, [selectionId, chargerDetail])

  const skillSelectionne = skills.find(s => s.id === skillId) ?? null
  const versionsSkill = skillSelectionne?.versions ?? []

  useEffect(() => {
    if (versionsSkill.length === 0) {
      setVersionChoisie(null)
      return
    }
    const active = versionsSkill.find(v => v.version === skillSelectionne?.versionActive)
    setVersionChoisie(active?.version ?? versionsSkill[0].version)
  }, [skillId, skills])

  const rafraichir = async (id: string, execId?: string | null) => {
    await Promise.all([chargerJeux(), chargerDetail(id, execId)])
  }

  const ouvrirExecution = async (runId: string) => {
    setErreurExecution(null)
    try {
      const res = await appelEval<DetailExecutionEvaluation & { flags: FlagsEval }>(
        `/api/ia/admin/evaluation/runs/${encodeURIComponent(runId)}`,
      )
      setExecutionDetail(res)
    } catch (err) {
      setErreurExecution(err)
    }
  }

  const creerJeu = async () => {
    setEnregistrement(true)
    setErreurListe(null)
    setMessageSucces('')
    try {
      const cree = await appelEval<DetailJeuEvaluation>(
        '/api/ia/admin/evaluation/sets',
        { method: 'POST', body: JSON.stringify(nouveauJeu) },
      )
      setCreationJeu(false)
      setNouveauJeu({ nom: '', description: '', domaine: '' })
      await chargerJeux()
      setSelectionId(cree.jeu.id)
      setMessageSucces('Jeu de tests créé. Ajoutez au moins un cas actif pour pouvoir l’évaluer.')
    } catch (err) {
      setErreurListe(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const enregistrerJeu = async () => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appelEval<DetailJeuEvaluation>(
        `/api/ia/admin/evaluation/sets/${encodeURIComponent(detail.jeu.id)}`,
        { method: 'PATCH', body: JSON.stringify(jeuDraft) },
      )
      await rafraichir(detail.jeu.id)
      setMessageSucces('Jeu de tests mis à jour.')
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const supprimerJeu = async () => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appelEval<{ ok: true }>(
        `/api/ia/admin/evaluation/sets/${encodeURIComponent(detail.jeu.id)}`,
        { method: 'DELETE' },
      )
      const id = detail.jeu.id
      setSelectionId(null)
      await chargerJeux()
      setMessageSucces(`Jeu ${id.slice(0, 8)} supprimé.`)
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const ouvrirCreationCas = () => {
    setCaseEnEdition(null)
    setCaseDraft(CAS_VIDE)
    setCaseFormVisible(true)
  }

  const ouvrirEditionCas = (cas: CasEvaluation) => {
    setCaseEnEdition(cas.id)
    setCaseDraft(casVersFormulaire(cas))
    setCaseFormVisible(true)
  }

  const enregistrerCas = async () => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      if (caseEnEdition) {
        await appelEval<DetailJeuEvaluation>(
          `/api/ia/admin/evaluation/sets/${encodeURIComponent(detail.jeu.id)}/cases/${encodeURIComponent(caseEnEdition)}`,
          { method: 'PATCH', body: JSON.stringify(formulaireVersPayload(caseDraft)) },
        )
        setMessageSucces('Cas de test mis à jour.')
      } else {
        await appelEval<DetailJeuEvaluation>(
          `/api/ia/admin/evaluation/sets/${encodeURIComponent(detail.jeu.id)}/cases`,
          { method: 'POST', body: JSON.stringify(formulaireVersPayload(caseDraft)) },
        )
        setMessageSucces('Cas de test ajouté.')
      }
      setCaseFormVisible(false)
      setCaseEnEdition(null)
      setCaseDraft(CAS_VIDE)
      await rafraichir(detail.jeu.id)
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const supprimerCas = async (caseId: string) => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appelEval<DetailJeuEvaluation>(
        `/api/ia/admin/evaluation/sets/${encodeURIComponent(detail.jeu.id)}/cases/${encodeURIComponent(caseId)}`,
        { method: 'DELETE' },
      )
      await rafraichir(detail.jeu.id)
      setMessageSucces('Cas de test supprimé.')
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const lancerExecution = async () => {
    if (!detail || !skillId) return
    if (detail.jeu.nbCasActifs === 0) {
      setErreurExecution(new Error('Aucun cas actif : ajoutez ou réactivez un cas avant d’exécuter.'))
      return
    }
    setExecutionEnCours(true)
    setErreurExecution(null)
    setExecutionDetail(null)
    setMessageSucces('')
    try {
      const res = await appelEval<DetailExecutionEvaluation & { flags: FlagsEval }>(
        '/api/ia/admin/evaluation/runs',
        {
          method: 'POST',
          body: JSON.stringify({
            setId: detail.jeu.id,
            skillId,
            ...(versionChoisie !== null ? { version: versionChoisie } : {}),
          }),
        },
      )
      setExecutionDetail(res)
      await rafraichir(detail.jeu.id)
      setMessageSucces(`Évaluation exécutée : score global ${res.scoreGlobal ?? '—'}/100 sur ${res.nbCas} cas.`)
    } catch (err) {
      setErreurExecution(err)
    } finally {
      setExecutionEnCours(false)
    }
  }

  const jeuModifie = JSON.stringify(jeuDraft) !== jeuInitial

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-start gap-2 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-foreground font-medium">L1-Éval — jeux de tests inspecteurs et scoring 5 critères</p>
          <p>
            Chaque cas définit une demande, un contexte optionnel, des points attendus, des références attendues,
            des sections attendues et des éléments interdits. Une exécution évalue une version de Skill sur les cas
            actifs via l’AI Gateway (maximum {MAX_CAS_PAR_EXECUTION} cas par exécution) et note chaque réponse sur
            cinq critères : pertinence, complétude, exactitude, structure, prudence. Le scoring est déterministe,
            auditable et <strong>non certifiant</strong> : il ne remplace ni la revue métier ni la validation humaine.
          </p>
          <p>
            Exécution runtime : <strong>{flags.runtimeActives ? 'IA_SKILLS_ENABLED=true' : 'IA_SKILLS_ENABLED=false (exécution désactivée)'}</strong>.
            Les réponses évaluées sont conservées dans les tables d’évaluation (accès admin uniquement) et ne sont
            jamais recopiées dans les journaux techniques.
          </p>
        </div>
      </div>

      {indisponible && (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
          Tables d’évaluation absentes (code EVALUATION_DB_ABSENTE). Appliquez
          <code> supabase/sql/20_aerorisq_skills_evaluation.sql</code> dans Supabase, puis rechargez.
        </div>
      )}
      {erreurListe && !indisponible ? <ErreurBloc erreur={erreurListe} /> : null}
      {messageSucces && (
        <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" /> {messageSucces}
        </p>
      )}

      <Card icon={<ClipboardCheck className="w-4 h-4 text-brand" aria-hidden="true" />} title="Jeux de tests inspecteurs">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void chargerJeux()}
              disabled={chargement}
              className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" />
              Rafraîchir
            </button>
            <button
              type="button"
              onClick={() => setCreationJeu(v => !v)}
              className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Nouveau jeu de tests
            </button>
            <span className="text-xs text-foreground/70">
              {jeux.length} jeu(x) — critères : {CRITERES_EVALUATION.map(c => LIBELLES_CRITERES_EVALUATION[c]).join(', ')}
            </span>
          </div>

          {creationJeu && (
            <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-3">
              <p className="text-sm font-medium text-foreground">Créer un jeu de tests</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Nom</span>
                  <input
                    className="form-input w-full text-sm"
                    value={nouveauJeu.nom}
                    onChange={e => setNouveauJeu(j => ({ ...j, nom: e.target.value }))}
                    placeholder="Jeu inspecteur — balisage lumineux"
                  />
                </label>
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Domaine</span>
                  <input
                    className="form-input w-full text-sm"
                    value={nouveauJeu.domaine}
                    onChange={e => setNouveauJeu(j => ({ ...j, domaine: e.target.value }))}
                    placeholder="aga, sgs, écarts…"
                  />
                </label>
              </div>
              <label className="block text-xs text-foreground">
                <span className="block mb-1 font-medium">Description</span>
                <textarea
                  className="form-input w-full text-sm min-h-[60px]"
                  value={nouveauJeu.description}
                  onChange={e => setNouveauJeu(j => ({ ...j, description: e.target.value }))}
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void creerJeu()}
                  disabled={enregistrement || nouveauJeu.nom.trim().length < 3}
                  className="btn btn-primary btn-sm"
                >
                  Créer le jeu
                </button>
                <button type="button" onClick={() => setCreationJeu(false)} className="btn btn-secondary btn-sm">
                  Annuler
                </button>
              </div>
            </div>
          )}

          {chargement && jeux.length === 0 ? (
            <p className="text-sm text-foreground/70">Chargement des jeux de tests…</p>
          ) : jeux.length === 0 && !indisponible ? (
            <p className="text-sm text-foreground/70">
              Aucun jeu de tests. Créez un jeu puis ajoutez les cas rédigés par les inspecteurs.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-foreground">
                <thead>
                  <tr className="text-left border-b border-border">
                    <th className="py-2 pr-3 font-medium">Jeu</th>
                    <th className="py-2 pr-3 font-medium">Domaine</th>
                    <th className="py-2 pr-3 font-medium">Cas actifs / total</th>
                    <th className="py-2 pr-3 font-medium">Exécutions</th>
                    <th className="py-2 pr-3 font-medium">Dernier score</th>
                  </tr>
                </thead>
                <tbody>
                  {jeux.map(jeu => (
                    <tr
                      key={jeu.id}
                      onClick={() => setSelectionId(jeu.id)}
                      className={`cursor-pointer border-b border-border/60 hover:bg-muted/20 ${selectionId === jeu.id ? 'bg-brand/5' : ''}`}
                    >
                      <td className="py-2 pr-3">
                        <span className="font-medium">{jeu.nom}</span>
                        <span className="block text-[11px] text-foreground/70">Créé le {formatDate(jeu.createdAt)}</span>
                      </td>
                      <td className="py-2 pr-3">{jeu.domaine || '—'}</td>
                      <td className="py-2 pr-3">{jeu.nbCasActifs} / {jeu.nbCas}</td>
                      <td className="py-2 pr-3">{jeu.nbExecutions}</td>
                      <td className="py-2 pr-3">
                        {jeu.derniereExecution
                          ? `${jeu.derniereExecution.scoreGlobal ?? '—'}/100 (${jeu.derniereExecution.skillId} v${jeu.derniereExecution.skillVersion})`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {selectionId && (
        <div className="space-y-6">
          {chargementDetail && !detail ? <p className="text-sm text-foreground/70">Chargement du jeu…</p> : null}
          {erreurDetail ? <ErreurBloc erreur={erreurDetail} /> : null}

          {detail && (
            <>
              <Card icon={<Eye className="w-4 h-4 text-brand" aria-hidden="true" />} title={`Jeu — ${detail.jeu.nom}`}>
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Nom</span>
                      <input
                        className="form-input w-full text-sm"
                        value={jeuDraft.nom}
                        onChange={e => setJeuDraft(d => ({ ...d, nom: e.target.value }))}
                      />
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Domaine</span>
                      <input
                        className="form-input w-full text-sm"
                        value={jeuDraft.domaine}
                        onChange={e => setJeuDraft(d => ({ ...d, domaine: e.target.value }))}
                      />
                    </label>
                  </div>
                  <label className="block text-xs text-foreground">
                    <span className="block mb-1 font-medium">Description</span>
                    <textarea
                      className="form-input w-full text-sm min-h-[60px]"
                      value={jeuDraft.description}
                      onChange={e => setJeuDraft(d => ({ ...d, description: e.target.value }))}
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void enregistrerJeu()}
                      disabled={!jeuModifie || enregistrement}
                      className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden="true" /> Enregistrer le jeu
                    </button>
                    <button
                      type="button"
                      onClick={() => void supprimerJeu()}
                      disabled={enregistrement || detail.jeu.nbExecutions > 0}
                      title={detail.jeu.nbExecutions > 0 ? 'Jeu déjà évalué : historique protégé' : undefined}
                      className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Supprimer le jeu
                    </button>
                    <span className="text-xs text-foreground/70">
                      {detail.jeu.nbCasActifs} cas actif(s) sur {detail.jeu.nbCas}
                    </span>
                  </div>
                </div>
              </Card>

              <Card
                icon={<ClipboardCheck className="w-4 h-4 text-brand" aria-hidden="true" />}
                title={`Cas de test (${detail.cas.length})`}
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={ouvrirCreationCas}
                      className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Ajouter un cas
                    </button>
                    <span className="text-xs text-foreground/70">
                      Un cas déjà évalué ne peut plus être supprimé (historique conservé).
                    </span>
                  </div>

                  {caseFormVisible && (
                    <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-3">
                      <p className="text-sm font-medium text-foreground">
                        {caseEnEdition ? 'Modifier le cas de test' : 'Nouveau cas de test'}
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs text-foreground">
                          <span className="block mb-1 font-medium">Titre</span>
                          <input
                            className="form-input w-full text-sm"
                            value={caseDraft.titre}
                            onChange={e => setCaseDraft(c => ({ ...c, titre: e.target.value }))}
                          />
                        </label>
                        <label className="text-xs text-foreground">
                          <span className="block mb-1 font-medium">Ordre</span>
                          <input
                            type="number"
                            min={0}
                            className="form-input w-full text-sm"
                            value={caseDraft.ordre}
                            onChange={e => setCaseDraft(c => ({ ...c, ordre: e.target.value }))}
                          />
                        </label>
                      </div>
                      <label className="block text-xs text-foreground">
                        <span className="block mb-1 font-medium">Demande / scénario posé au Skill</span>
                        <textarea
                          className="form-input w-full text-sm min-h-[70px]"
                          value={caseDraft.demande}
                          onChange={e => setCaseDraft(c => ({ ...c, demande: e.target.value }))}
                        />
                      </label>
                      <label className="block text-xs text-foreground">
                        <span className="block mb-1 font-medium">Contexte optionnel (faits fournis)</span>
                        <textarea
                          className="form-input w-full text-sm min-h-[60px]"
                          value={caseDraft.contexte}
                          onChange={e => setCaseDraft(c => ({ ...c, contexte: e.target.value }))}
                        />
                      </label>
                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">Points attendus (un par ligne)</span>
                          <textarea
                            className="form-input w-full text-sm min-h-[90px] font-mono"
                            value={caseDraft.attendus}
                            onChange={e => setCaseDraft(c => ({ ...c, attendus: e.target.value }))}
                          />
                        </label>
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">Références attendues (une par ligne)</span>
                          <textarea
                            className="form-input w-full text-sm min-h-[90px] font-mono"
                            value={caseDraft.referencesAttendues}
                            onChange={e => setCaseDraft(c => ({ ...c, referencesAttendues: e.target.value }))}
                          />
                        </label>
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">Éléments interdits (un par ligne)</span>
                          <textarea
                            className="form-input w-full text-sm min-h-[90px] font-mono"
                            value={caseDraft.interdits}
                            onChange={e => setCaseDraft(c => ({ ...c, interdits: e.target.value }))}
                          />
                        </label>
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">Sections attendues (une par ligne)</span>
                          <textarea
                            className="form-input w-full text-sm min-h-[90px] font-mono"
                            value={caseDraft.sectionsAttendues}
                            onChange={e => setCaseDraft(c => ({ ...c, sectionsAttendues: e.target.value }))}
                          />
                        </label>
                      </div>
                      <label className="block text-xs text-foreground">
                        <span className="block mb-1 font-medium">
                          Mots-clés de sujet optionnels (un par ligne — à défaut : points attendus)
                        </span>
                        <textarea
                          className="form-input w-full text-sm min-h-[60px] font-mono"
                          value={caseDraft.motsClesSujet}
                          onChange={e => setCaseDraft(c => ({ ...c, motsClesSujet: e.target.value }))}
                        />
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={caseDraft.actif}
                          onChange={e => setCaseDraft(c => ({ ...c, actif: e.target.checked }))}
                        />
                        Cas actif (inclus dans les exécutions)
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void enregistrerCas()}
                          disabled={enregistrement || caseDraft.titre.trim().length < 3 || caseDraft.demande.trim().length < 5}
                          className="btn btn-primary btn-sm"
                        >
                          {caseEnEdition ? 'Enregistrer les modifications' : 'Ajouter le cas'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setCaseFormVisible(false); setCaseEnEdition(null) }}
                          className="btn btn-secondary btn-sm"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}

                  {detail.cas.length === 0 ? (
                    <p className="text-sm text-foreground/70">Aucun cas de test dans ce jeu.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.cas.map(cas => (
                        <div key={cas.id} className="rounded-lg border border-border bg-card p-3 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
                            <span className="font-medium">{cas.ordre}. {cas.titre}</span>
                            <span className={`rounded-full border px-2 py-0.5 text-[11px] ${cas.actif ? 'border-success/30 bg-success/10' : 'border-border bg-muted/20 text-foreground/70'}`}>
                              {cas.actif ? 'actif' : 'inactif'}
                            </span>
                            <span className="flex-1" />
                            <button
                              type="button"
                              onClick={() => ouvrirEditionCas(cas)}
                              className="btn btn-secondary btn-sm"
                            >
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={() => void supprimerCas(cas.id)}
                              disabled={enregistrement}
                              className="btn btn-secondary btn-sm inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" /> Supprimer
                            </button>
                          </div>
                          <p className="text-xs text-foreground/80 whitespace-pre-wrap">{cas.demande}</p>
                          <div className="grid gap-1 text-[11px] text-foreground/70 sm:grid-cols-2">
                            {cas.attendus.length > 0 && <span><strong>Attendus :</strong> {cas.attendus.join(' ; ')}</span>}
                            {cas.referencesAttendues.length > 0 && <span><strong>Références :</strong> {cas.referencesAttendues.join(' ; ')}</span>}
                            {cas.sectionsAttendues.length > 0 && <span><strong>Sections :</strong> {cas.sectionsAttendues.join(' ; ')}</span>}
                            {cas.interdits.length > 0 && <span><strong>Interdits :</strong> {cas.interdits.join(' ; ')}</span>}
                            {cas.motsClesSujet.length > 0 && <span><strong>Sujet :</strong> {cas.motsClesSujet.join(' ; ')}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>

              <Card icon={<Play className="w-4 h-4 text-brand" aria-hidden="true" />} title="Exécuter l’évaluation">
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Skill à évaluer</span>
                      <select
                        className="form-input w-full text-sm"
                        value={skillId}
                        onChange={e => setSkillId(e.target.value)}
                      >
                        {skills.length === 0 && <option value="">Aucun Skill disponible</option>}
                        {skills.map(s => (
                          <option key={s.id} value={s.id}>{s.nom} ({s.id}) — {s.statut}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Version</span>
                      <select
                        className="form-input w-full text-sm"
                        value={versionChoisie ?? ''}
                        onChange={e => setVersionChoisie(e.target.value ? Number(e.target.value) : null)}
                        disabled={versionsSkill.length === 0}
                      >
                        {versionsSkill.length === 0 && <option value="">—</option>}
                        {versionsSkill.map(v => (
                          <option key={v.version} value={v.version}>
                            v{v.version} — {v.statut}{versionChoisie === v.version && skillSelectionne?.versionActive === v.version ? ' (active)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void lancerExecution()}
                      disabled={executionEnCours || !flags.runtimeActives || !skillId || detail.jeu.nbCasActifs === 0}
                      title={!flags.runtimeActives ? 'IA_SKILLS_ENABLED=false' : undefined}
                      className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                    >
                      <Play className={`w-3.5 h-3.5 ${executionEnCours ? 'animate-pulse' : ''}`} aria-hidden="true" />
                      {executionEnCours ? 'Évaluation en cours…' : `Exécuter sur ${detail.jeu.nbCasActifs} cas actif(s)`}
                    </button>
                    {!flags.runtimeActives && (
                      <span className="text-[11px] text-foreground/70">
                        Exécution désactivée (IA_SKILLS_ENABLED=false) : la préparation des jeux reste disponible.
                      </span>
                    )}
                  </div>
                  {erreurExecution ? <ErreurBloc erreur={erreurExecution} /> : null}
                </div>
              </Card>

              {executionDetail && (
                <Card icon={<CheckCircle2 className="w-4 h-4 text-brand" aria-hidden="true" />} title="Résultat de l’évaluation">
                  <ResultatExecution execution={executionDetail} cas={detail.cas} />
                </Card>
              )}

              <Card icon={<History className="w-4 h-4 text-brand" aria-hidden="true" />} title="Historique des exécutions">
                {detail.executions.length === 0 ? (
                  <p className="text-sm text-foreground/70">Aucune exécution pour ce jeu.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-foreground">
                      <thead>
                        <tr className="text-left border-b border-border">
                          <th className="py-2 pr-3 font-medium">Date</th>
                          <th className="py-2 pr-3 font-medium">Skill / version</th>
                          <th className="py-2 pr-3 font-medium">Score global</th>
                          <th className="py-2 pr-3 font-medium">Cas</th>
                          <th className="py-2 pr-3 font-medium">Statut</th>
                          <th className="py-2 pr-3 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.executions.map(exec => (
                          <tr key={exec.id} className="border-b border-border/60">
                            <td className="py-2 pr-3 whitespace-nowrap">{formatDate(exec.createdAt)}</td>
                            <td className="py-2 pr-3">{exec.skillId} v{exec.skillVersion}</td>
                            <td className={`py-2 pr-3 font-medium ${scoreTone(exec.scoreGlobal)}`}>{exec.scoreGlobal ?? '—'}/100</td>
                            <td className="py-2 pr-3">{exec.nbSucces}/{exec.nbCas}</td>
                            <td className="py-2 pr-3">{exec.statut}</td>
                            <td className="py-2 pr-3">
                              <button
                                type="button"
                                onClick={() => void ouvrirExecution(exec.id)}
                                className="btn btn-secondary btn-sm"
                              >
                                Voir
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  )
}

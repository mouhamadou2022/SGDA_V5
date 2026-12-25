// components/modules/agents/AgentsModule.tsx
// AERORISQ WORKPLACE : espace IA adaptatif selon le rôle (admin, inspecteur,
// DG ANACIM, invité). Réutilise les briques existantes sans duplication :
// - CopiloteInspecteur (conversation, pièces jointes, mode pilote) ;
// - Entraînement (tâches personnalisées via taskRunner) ;
// - Apprentissage (statistiques et maturité des agents) ;
// - pour l'admin : lien vers la gouvernance Skills / Agents & MCP (Paramètres) ;
// - pour le DG : accès aux modules stratégiques existants ;
// - pour l'invité : découverte vers l'assistant public et le Kit références.

'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useEffect, useCallback } from 'react'
import {
  Card } from '@/components/ui/card'
import { ModuleHeader } from '@/components/layout/ModuleHeader'
import { useAppStore } from '@/lib/store'
import {
  ArrowRight,
  Bot,
  Gauge,
  ShieldCheck,
  FileText,
  BookOpen,
  BadgeCheck,
  ClipboardCheck,
  Sparkles,
  Play,
  RotateCcw,
  Send,
  ThumbsUp,
  ThumbsDown,
  History,
  Plus,
  Trash2,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Rocket,
} from 'lucide-react'
import { taskRunner } from '@/lib/ia/registry/taskRunner'
import { AGENT_REGISTRY } from '@/lib/ia/registry/agentRegistry'
import { assistantAgent } from '@/lib/ia/agents/assistantAgent'
import { Markdown } from '@/components/ui/markdown'
import CopiloteInspecteur from './CopiloteInspecteur'
import RechercheSourcesAerorisq from './RechercheSourcesAerorisq'
import type {
  TaskExecutionRecord,
  TaskVote,
  TaskHistoryStats,
} from '@/lib/ia/registry/types'
import type { CustomTask } from '@/lib/ia/registry/taskRunner'

interface Props {
  user: { role?: string }
}

const AGENT_ICONS: Record<string, React.ElementType> = {
  assistant: Bot,
  risk: Gauge,
  ecart: AlertTriangle,
  rapport: FileText,
  registre: BookOpen,
  certification: BadgeCheck,
  checklist: ClipboardCheck,
  inspecteur: ShieldCheck,
  suggestionML: AerorisqMark,
}

function AgentIcon({ id, className }: { id: string; className?: string }) {
  const Icon = AGENT_ICONS[id] ?? AerorisqMark
  return <Icon className={className ?? 'w-5 h-5'} />
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('fr-FR', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return iso
  }
}

type WorkplaceTab = 'copilote' | 'recherche' | 'entrainement' | 'stats'

interface WorkplaceRoleConfig {
  label: string
  description: string
}

const WORKPLACE_ROLES: Record<string, WorkplaceRoleConfig> = {
  admin: {
    label: 'Administrateur',
    description: 'Copilote, entraînement et apprentissage des agents AERORISQ. La gouvernance Skills / Agents & MCP reste centralisée dans Paramètres, sans duplication.',
  },
  inspector: {
    label: 'Inspecteur',
    description: 'Votre copilote opérationnel, l’entraînement des agents et le suivi de leur apprentissage AERORISQ.',
  },
  dg_anacim: {
    label: 'DG ANACIM',
    description: 'Interrogation en langage naturel de vos données autorisées — lecture seule, sans configuration technique des agents.',
  },
  guest: {
    label: 'Invité',
    description: 'Découvrez l’écosystème AERORISQ en mode consultation — accès limité, aucune donnée opérationnelle.',
  },
}

function GuestWorkplace({ setActiveModule }: { setActiveModule: (module: string) => void }) {
  return (
    <div className="space-y-6 pb-8" data-module="aerorisq-workplace" data-role="guest">
      <ModuleHeader
        icon={<Rocket className="w-6 h-6 text-brand" />}
        title="AERORISQ WORKPLACE"
        description="Espace de découverte AERORISQ — mode consultation publique."
      />
      <div role="status" className="flex items-start gap-3 rounded-xl border border-brand/30 bg-brand-soft/60 px-4 py-3 text-sm text-foreground">
        <Sparkles className="w-4 h-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold">Mode invité</p>
          <p className="text-foreground/70">
            L’assistant opérationnel, l’entraînement et la configuration des agents sont réservés aux comptes ANACIM authentifiés.
            Vous pouvez consulter l’assistant public et les ressources de référence.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card
          variant="role"
          title="Assistant public AERORISQ"
          subtitle="Questions générales, quiz et synthèse publique de la sécurité."
          icon={<Sparkles className="w-5 h-5 text-brand" />}
        >
          <button
            type="button"
            onClick={() => setActiveModule('guest-dashboard')}
            className="btn btn-primary h-9 px-3 text-xs gap-1.5"
          >
            Ouvrir la consultation <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </Card>
        <Card
          variant="role"
          title="Kit de références"
          subtitle="Documents et référentiels accessibles en consultation."
          icon={<BookOpen className="w-5 h-5 text-brand" />}
        >
          <button
            type="button"
            onClick={() => setActiveModule('operator-documentations')}
            className="btn btn-secondary h-9 px-3 text-xs gap-1.5"
          >
            Ouvrir le kit <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </Card>
      </div>
    </div>
  )
}

export function AgentsModule({ user }: Props) {
  const setActiveModule = useAppStore(s => s.setActiveModule)
  const role = user?.role || 'inspector'
  const isAdmin = role === 'admin'
  const isDG = role === 'dg_anacim'
  const isGuest = role === 'guest'
  const workplaceRole = WORKPLACE_ROLES[role] || WORKPLACE_ROLES.inspector
  // DG : copilote uniquement (entraînement et stats masqués) ; invité : vue découverte.
  const canSearch = ['admin', 'inspector', 'dg_anacim'].includes(role)
  const canTrain = !isDG && !isGuest && (isAdmin || role === 'inspector')
  const canStats = !isDG && !isGuest && (isAdmin || role === 'inspector')
  const [tab, setTab] = useState<WorkplaceTab>('copilote')
  const [customTasks, setCustomTasks] = useState<CustomTask[]>([])
  const [customForm, setCustomForm] = useState({ nom: '', description: '', agentId: '', prompt: '' })
  const [result, setResult] = useState<TaskExecutionRecord | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [correction, setCorrection] = useState('')
  const [stats, setStats] = useState<TaskHistoryStats | null>(null)

  const refreshStats = useCallback(async () => {
    const s = await taskRunner.getStats()
    setStats(s)
  }, [])

  const refreshCustom = useCallback(() => {
    setCustomTasks(taskRunner.getCustomTasks())
  }, [])

  useEffect(() => {
    if (isGuest) return
    refreshStats().catch(console.error)
    refreshCustom()
  }, [refreshStats, refreshCustom, isGuest])

  useEffect(() => {
    if (tab === 'recherche' && !canSearch) setTab('copilote')
    if (tab === 'entrainement' && !canTrain) setTab('copilote')
    if (tab === 'stats' && !canStats) setTab('copilote')
  }, [tab, canTrain, canStats, canSearch])

  const runCustom = async (task: CustomTask) => {
    setRunning(true)
    setError(null)
    setResult(null)
    try {
      const record = await taskRunner.executerTachePersonnalisee(task)
      setResult(record)
      await refreshStats()
      refreshCustom()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setRunning(false)
    }
  }

  const vote = async (recordId: string, vote: TaskVote) => {
    const updated = await taskRunner.voter(recordId, vote)
    setResult(updated ?? result)
    await refreshStats()
  }

  const submitCorrection = async () => {
    if (!result || !correction.trim()) return
    const updated = await taskRunner.corriger(result.id, correction)
    setResult(updated ?? result)
    setCorrection('')
    await refreshStats()
  }

  const creerCustom = async () => {
    if (!customForm.nom.trim() || !customForm.description.trim() || !customForm.agentId) return
    await taskRunner.creerTachePersonnalisee(customForm)
    setCustomForm({ nom: '', description: '', agentId: '', prompt: '' })
    refreshCustom()
  }

  const supprimerCustom = async (id: string) => {
    await taskRunner.supprimerTachePersonnalisee(id)
    refreshCustom()
  }

  if (isGuest) {
    return <GuestWorkplace setActiveModule={setActiveModule} />
  }

  const tabs: { key: WorkplaceTab; label: string }[] = [
    { key: 'copilote', label: 'Copilote' },
    ...(canSearch ? [{ key: 'recherche' as const, label: 'Recherche sourcée' }] : []),
    ...(canTrain ? [{ key: 'entrainement' as const, label: 'Entraînement' }] : []),
    ...(canStats ? [{ key: 'stats' as const, label: 'Apprentissage' }] : []),
  ]

  return (
    <div className="space-y-6 pb-8" data-module="aerorisq-workplace" data-role={role}>
      <ModuleHeader
        icon={<Rocket className="w-6 h-6 text-brand" />}
        title="AERORISQ WORKPLACE"
        description={workplaceRole.description}
      />

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs">
        <span className="badge primary">{workplaceRole.label}</span>
        <span className="text-foreground/70">{AGENT_REGISTRY.length} agents disponibles</span>
        {isDG && <span className="badge">Lecture seule</span>}
        {isAdmin && <span className="badge">Gouvernance</span>}
        <span className="ml-auto text-foreground/50">Permissions appliquées côté serveur</span>
      </div>

      {isAdmin && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Gouvernance AERORISQ</p>
            <p className="text-xs text-foreground/60">
              Skills, Agents &amp; MCP, flags runtime et évaluations restent gérés dans Paramètres — sans duplication.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('parametres')}
            className="btn btn-secondary h-8 px-3 text-xs gap-1.5"
          >
            Ouvrir la gouvernance <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {isDG && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Accès stratégiques DG">
          {[
            ['dg-pilotage-securite', 'Pilotage Sécurité'],
            ['dg-conformite-controle', 'Conformité & Contrôle'],
            ['dg-decisions-impact', 'Décisions & Impact'],
          ].map(([moduleId, label]) => (
            <button
              key={moduleId}
              type="button"
              onClick={() => setActiveModule(moduleId)}
              className="rounded-xl border border-border bg-card px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:bg-brand-soft/30"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Onglets adaptés au rôle */}
      <div
        role="tablist"
        aria-label="Sections de AERORISQ WORKPLACE"
        className="flex w-fit items-center gap-1 rounded-lg bg-muted/50 p-1"
      >
        {tabs.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`workplace-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`workplace-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
              e.preventDefault()
              const index = tabs.findIndex(t => t.key === tab)
              const next = e.key === 'ArrowRight'
                ? tabs[(index + 1) % tabs.length]
                : tabs[(index - 1 + tabs.length) % tabs.length]
              if (next) {
                setTab(next.key)
                document.getElementById(`workplace-tab-${next.key}`)?.focus()
              }
            }}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              tab === key ? 'bg-card shadow-sm text-brand' : 'text-foreground/60 hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'copilote' && (
        <div role="tabpanel" id="workplace-panel-copilote" aria-labelledby="workplace-tab-copilote">
          <CopiloteInspecteur />
        </div>
      )}

      {tab === 'recherche' && (
        <div role="tabpanel" id="workplace-panel-recherche" aria-labelledby="workplace-tab-recherche">
          <RechercheSourcesAerorisq />
        </div>
      )}

      {tab === 'entrainement' && (
        <div
          role="tabpanel"
          id="workplace-panel-entrainement"
          aria-labelledby="workplace-tab-entrainement"
          className="space-y-6"
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div>
            <Card
              variant="role"
              title="Créer une tâche personnalisée"
              subtitle="Définissez votre propre demande à un agent : elle enrichira son entraînement."
              icon={<Plus className="w-5 h-5 text-brand" />}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-sm font-medium text-foreground">Nom de la tâche</span>
                  <input aria-label="ex : Vérifier la conformité SSLIA"
                    value={customForm.nom}
                    onChange={(e) => setCustomForm({ ...customForm, nom: e.target.value })}
                    placeholder="ex : Vérifier la conformité SSLIA"
                    className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-foreground">Agent cible</span>
                  <select
                    value={customForm.agentId}
                    onChange={(e) => setCustomForm({ ...customForm, agentId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                  >
                    <option value="">— Choisir un agent —</option>
                    {AGENT_REGISTRY.map((a) => (
                      <option key={a.id} value={a.id}>{a.nom}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-foreground">Description</span>
                  <textarea aria-label="Précisez le contexte et la demande."
                    value={customForm.description}
                    onChange={(e) => setCustomForm({ ...customForm, description: e.target.value })}
                    placeholder="Précisez le contexte et la demande."
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-foreground">Demande complémentaire (optionnel)</span>
                  <textarea aria-label="Instructions supplémentaires pour l'agent."
                    value={customForm.prompt}
                    onChange={(e) => setCustomForm({ ...customForm, prompt: e.target.value })}
                    placeholder="Instructions supplémentaires pour l'agent."
                    rows={2}
                    className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
                  />
                </label>
                <button onClick={creerCustom} className="btn btn-primary h-9 px-4 gap-2 text-sm w-full md:col-span-2">
                  <Plus className="w-4 h-4" /> Créer la tâche
                </button>
              </div>
            </Card>
          </div>
          <div>
            <Card
              variant="role"
              title={`Tâches personnalisées (${customTasks.length})`}
              subtitle="Ces demandes sont exécutées via l'assistant ciblé et alimentent ia_training_dataset."
              icon={<Sparkles className="w-5 h-5 text-brand" />}
            >
              {customTasks.length === 0 ? (
                <p className="text-foreground/60">Aucune tâche personnalisée pour le moment.</p>
              ) : (
                <div className="space-y-3">
                  {customTasks.map((task) => (
                    <div key={task.id} className="rounded-xl border border-border p-3 flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground text-sm">{task.nom}</span>
                          <span className="badge primary">{task.agentId}</span>
                        </div>
                        <p className="text-sm text-foreground/70 mt-1">{task.description}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => runCustom(task)}
                          disabled={running}
                          title="Exécuter"
                          className="p-2 rounded-lg border border-border text-brand hover:bg-brand/5"
                        >
                          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => supprimerCustom(task.id)}
                          aria-label="Supprimer" title="Supprimer"
                          className="p-2 rounded-lg border border-border text-danger hover:bg-danger/5"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg bg-danger-soft border border-danger/20 px-3 py-2 text-sm text-foreground">
              <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
              {error}
            </div>
          )}

            {result && (
              <ResultCard
                result={result}
                correction={correction}
                setCorrection={setCorrection}
                onVote={vote}
                onCorriger={submitCorrection}
                onRelancer={() => {
                  const tache = customTasks.find(t => t.id === result.taskId)
                  if (tache) runCustom(tache)
                }}
                relanceEnCours={running}
                agentId={customTasks.find(t => t.id === result.taskId)?.agentId || result.agentId}
                taskNom={customTasks.find(t => t.id === result.taskId)?.nom || result.agentNom}
                userRole={user?.role}
              />
            )}

        </div>
      )}

      {tab === 'stats' && (
        <div role="tabpanel" id="workplace-panel-stats" aria-labelledby="workplace-tab-stats">
          <StatsTab stats={stats} onRefresh={refreshStats} />
        </div>
      )}
    </div>
  )
}

// ============================================================
// RÉSULTAT + ÉVALUATION
// ============================================================

function ResultCard({
  result,
  correction,
  setCorrection,
  onVote,
  onCorriger,
  onRelancer,
  relanceEnCours,
  agentId,
  taskNom,
  userRole,
}: {
  result: TaskExecutionRecord
  correction: string
  setCorrection: (v: string) => void
  onVote: (id: string, vote: TaskVote) => void
  onCorriger: () => void
  onRelancer: () => void
  relanceEnCours: boolean
  agentId: string
  taskNom: string
  userRole?: string
}) {
  // Dialogue de suivi : question sur CETTE réponse, même agent, sans recréer
  // de tâche. L'historique interne de l'agent (par module) assure la continuité.
  const [question, setQuestion] = useState('')
  const [echanges, setEchanges] = useState<Array<{ q: string; r: string }>>([])
  const [envoi, setEnvoi] = useState(false)
  const [erreurSuivi, setErreurSuivi] = useState<string | null>(null)
  const envoyerSuivi = async () => {
    const q = question.trim()
    if (!q || envoi) return
    setEnvoi(true)
    setErreurSuivi(null)
    try {
      const res = await assistantAgent.chat({
        message: `Suite à ta réponse sur « ${taskNom} » : ${q}`,
        contexte: { module: `agent-${agentId}` },
        userRole: userRole || 'inspector',
      })
      setEchanges(prev => [...prev, { q, r: res.message }])
      setQuestion('')
    } catch (err) {
      setErreurSuivi((err as Error)?.message || 'Réponse indisponible.')
    } finally {
      setEnvoi(false)
    }
  };
  return (
    <Card
      variant="level"
      levelColor={result.vote === 'down' ? 'danger' : 'success'}
      title={result.summary ?? result.agentNom}
      subtitle={`${result.agentNom} · ${formatDate(result.date)} · ${result.dureeMs} ms${result.fallbackIA ? ' · fallback déterministe' : ''}`}
      icon={result.vote === 'down' ? <ThumbsDown className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
      badge={
        result.confidence !== undefined ? (
          <span className="badge primary">Confiance {result.confidence}%</span>
        ) : undefined
      }
    >
      <div className="mb-4 rounded-lg border border-border/60 bg-card px-4 py-3">
        <Markdown texte={result.output} className="text-sm leading-relaxed" />
      </div>

      {result.vote === 'down' && (
        <div className="mb-4 rounded-lg bg-warning-soft border border-warning/20 p-3 space-y-2">
          <p className="text-sm font-medium text-foreground">Votre correction améliore l&apos;entraînement d&apos;AERORISQ :</p>
          <textarea aria-label="Indiquez la réponse / l'approche attendue…"
            value={correction}
            onChange={(e) => setCorrection(e.target.value)}
            placeholder="Indiquez la réponse / l'approche attendue…"
            rows={3}
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
          />
          <button onClick={onCorriger} disabled={!correction.trim()} className="btn btn-secondary h-8 px-3 text-xs gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Enregistrer la correction
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={onRelancer}
          disabled={relanceEnCours}
          className="h-8 px-3 text-xs gap-1.5 btn btn-primary"
          title="Relancer l'IA sur cette tâche"
        >
          {relanceEnCours
            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
            : <RotateCcw className="w-3.5 h-3.5" />}
          Relancer l'IA
        </button>
        <span className="text-xs text-foreground/50 mr-1">Résultat :</span>
        <button
          onClick={() => onVote(result.id, 'up')}
          className={`p-2 rounded-lg border transition-colors ${
            result.vote === 'up'
              ? 'bg-success text-success-foreground border-success'
              : 'border-border text-success hover:bg-success/10'
          }`}
          aria-label="Utile" title="Utile"
        >
          <ThumbsUp className="w-4 h-4" />
        </button>
        <button
          onClick={() => onVote(result.id, 'down')}
          className={`p-2 rounded-lg border transition-colors ${
            result.vote === 'down'
              ? 'bg-danger text-danger-foreground border-danger'
              : 'border-border text-danger hover:bg-danger/10'
          }`}
          aria-label="À améliorer" title="À améliorer"
        >
          <ThumbsDown className="w-4 h-4" />
        </button>
        {result.vote && (
          <span className="text-xs text-foreground/60 ml-2">
            {result.vote === 'up' ? 'Enregistré comme utile' : 'Correction demandée'}
          </span>
        )}
      </div>

      {/* Dialogue de suivi : questionner / relancer l'IA sur cette réponse */}
      <div className="mt-4 rounded-lg border border-border/60 bg-card/50 p-3">
        <p className="text-xs font-semibold text-foreground/70 mb-2">Poser une question sur cette réponse</p>
        {echanges.map((e, i) => (
          <div key={i} className="mb-3 space-y-1.5">
            <div className="flex justify-end">
              <p className="max-w-[85%] rounded-lg bg-brand px-3 py-1.5 text-xs text-brand-foreground">{e.q}</p>
            </div>
            <div className="rounded-lg border border-border/60 bg-card px-3 py-2">
              <Markdown texte={e.r} className="text-xs leading-relaxed" />
            </div>
          </div>
        ))}
        {erreurSuivi && (
          <p className="mb-2 text-xs text-danger">{erreurSuivi}</p>
        )}
        <div className="flex items-center gap-2">
          <input aria-label="Ex : détaille le point 2, ou reformule pour un DG…"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') envoyerSuivi() }}
            placeholder="Ex : détaille le point 2, ou reformule pour un DG…"
            className="flex-1 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground"
          />
          <button
            onClick={envoyerSuivi}
            disabled={envoi || !question.trim()}
            className="btn btn-secondary h-8 px-3 text-xs gap-1.5"
            title="Envoyer à l'IA"
          >
            {envoi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Envoyer
          </button>
        </div>
      </div>
    </Card>
  )
}

// ============================================================
// STATS D'APPRENTISSAGE
// ============================================================

function StatsTab({
  stats,
  onRefresh,
}: {
  stats: TaskHistoryStats | null
  onRefresh: () => void
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-foreground/70">
          Suivi de l&apos;exploitation des agents et de leur entraînement progressif (mirror de ia_training_dataset).
        </p>
        <button onClick={onRefresh} className="btn btn-secondary h-8 px-3 text-xs gap-1.5">
          <History className="w-3.5 h-3.5" /> Actualiser
        </button>
      </div>

      {!stats ? (
        <p className="text-foreground/60">Chargement…</p>
      ) : (
        <>
          <Card
            variant="role"
            title="Synthèse"
            icon={<Sparkles className="w-5 h-5 text-brand" />}
          >
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatPill label="Exécutions" value={stats.total} />
              <StatPill label="Agents" value={stats.parAgent.filter((a) => a.total > 0).length} />
              <StatPill
                label="Taux d'acceptation"
                value={`${Math.round(
                  stats.parAgent.reduce((s, a) => s + a.votesUp, 0) /
                    Math.max(1, stats.parAgent.reduce((s, a) => s + a.votesUp + a.votesDown, 0)) * 100
                )}%`}
              />
              <StatPill
                label="Corrections"
                value={stats.parAgent.reduce((s, a) => s + a.corrections, 0)}
              />
            </div>
          </Card>

          <Card
            variant="role"
            title="Maturité par agent"
            subtitle="La maturité reflète le nombre d'exécutions et les retours d'apprentissage."
            icon={<AerorisqMark className="w-5 h-5 text-brand" />}
          >
            <div className="space-y-3">
              {stats.parAgent.map((a) => (
                <div key={a.agentId} className="flex items-center gap-3">
                  <span className="w-6 shrink-0 text-brand">
                    <AgentIcon id={a.agentId} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-foreground">{a.agentNom}</span>
                      <span className="text-xs text-foreground/60">
                        {a.total} exéc. · {a.votesUp} 👍 / {a.votesDown} 👎 · conf. {a.confianceMoyenne}%
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, a.maturite)}%`,
                          background: a.tauxAcceptation >= 60 ? 'var(--success)' : 'var(--warning)',
                        }}
                      />
                    </div>
                    <div className="text-xs text-foreground/50 mt-0.5">{a.maturiteLabel}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

function StatPill({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="text-2xl font-bold text-brand">{value}</div>
      <div className="text-xs text-foreground/60 mt-0.5">{label}</div>
    </div>
  )
}

export default AgentsModule
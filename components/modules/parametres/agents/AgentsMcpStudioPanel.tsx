// components/modules/parametres/agents/AgentsMcpStudioPanel.tsx
// SGDA Studio — AERORISQ Agents & MCP (L2).
// Un Agent est une composition déclarative : instructions, Skills, RAG
// optionnel et allowlist d'outils MCP en lecture seule. L'aperçu fonctionne
// avec les flags à false ; l'exécution LLM exige IA_AGENTS_ENABLED=true et
// passe exclusivement par l'AI Gateway. Aucune écriture SGDA par un outil MCP.

'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  AlertTriangle, BookOpen, Bot, CheckCircle2, Eye, Info, Play, Plus, RefreshCw,
  Save, ShieldCheck, Wrench, XCircle,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { authFetch } from '@/lib/api/authFetch'
import { TACHES_IA_SKILLS } from '@/lib/ia/skills/constantes'
import type {
  CompositionAgent,
  EntreeAuditAgent,
  StatutAgent,
  VersionAgent,
} from '@/lib/ia/agentsL2/types'
import type { RoleMcp } from '@/lib/ia/mcp/types'
import { ROLES_MCP_AUTORISES } from '@/lib/ia/mcp/types'
import InterrupteursRuntimeIA from './InterrupteursRuntimeIA'
import CorrectionsIaPanel from './CorrectionsIaPanel'
import TableauBordQualiteIA from './TableauBordQualiteIA'
import SouveraineteAnacimPanel from './SouveraineteAnacimPanel'
import InteroperabilitePanel from './InteroperabilitePanel'

interface FlagsAgents {
  agentsRuntimeActives: boolean
  mcpRuntimeActif?: boolean
  skillsRuntimeActives?: boolean
}

interface VersionResumeUi {
  version: number
  statut: StatutAgent
  empreinte: string
  createdAt: string
  valideLe: string | null
}

interface AgentUi {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: string
  confidentialiteMin: 'public' | 'interne' | 'confidentiel'
  priorite: number
  statut: StatutAgent
  versionActive: number | null
  createdAt: string
  updatedAt: string
  versions: VersionResumeUi[]
}

interface DetailAgentUi {
  agent: Omit<AgentUi, 'versions'>
  versions: VersionAgent[]
  audit: EntreeAuditAgent[]
  utilisation: { total: number; testAdmin: number; dernierUsage: string | null } | null
  flags: FlagsAgents
}

interface SkillChoix {
  id: string
  nom: string
  statut: string
  versionActive: number | null
}

interface OutilMcpUi {
  nom: string
  titre: string
  description: string
  ecriture: false
  rolesMax: RoleMcp[]
  actif: boolean
  rolesAutorises: RoleMcp[]
  modifiePar: string | null
  updatedAt: string | null
}

interface AuditMcpUi {
  id: string
  action: string
  outil: string
  acteur: string | null
  role: string | null
  statut: string | null
  codeErreur: string | null
  dureeMs: number | null
  createdAt: string
}

interface CoucheMcpUi {
  outils: OutilMcpUi[]
  audit: AuditMcpUi[]
  flags: { runtimeActives: boolean }
}

interface ResultatTestAgent {
  mode: 'apercu' | 'execution'
  version: number
  empreinte: string
  tache: string
  confidentialiteTache: string
  composition: CompositionAgent
  prompt?: string
  blocSkills?: string
  avertissements: string[]
  flags: FlagsAgents
  reponse?: string
  fournisseur?: string
  modele?: string
  execution?: 'local' | 'cloud'
}

class ErreurAgentsUi extends Error {
  code?: string
  details?: unknown
  constructor(message: string, code?: string, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

async function appel<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({})) as Record<string, unknown>
  if (!res.ok) {
    throw new ErreurAgentsUi(
      typeof data.error === 'string' ? data.error : `Erreur ${res.status}`,
      typeof data.code === 'string' ? data.code : undefined,
      Array.isArray(data.details) ? data.details : undefined,
    )
  }
  return data as T
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR')
}

function ErreurBloc({ erreur }: { erreur: unknown }) {
  if (!erreur) return null
  const message = erreur instanceof Error ? erreur.message : String(erreur)
  const details = erreur instanceof ErreurAgentsUi && Array.isArray(erreur.details)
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

const LIBELLE_STATUT: Record<StatutAgent, string> = {
  brouillon: 'Brouillon',
  valide: 'Validé techniquement',
  actif: 'Actif',
  desactive: 'Désactivé',
}

function contenuInitial(version: VersionAgent): {
  instructions: string
  formatRestitution: string
  skills: string[]
  ragActif: boolean
  outilsMcp: string[]
} {
  return {
    instructions: version.instructions,
    formatRestitution: version.formatRestitution,
    skills: [...version.skills],
    ragActif: version.ragActif,
    outilsMcp: [...version.outilsMcp],
  }
}

function AgentsVue({ versionFlags }: { versionFlags: number }) {
  const [agents, setAgents] = useState<AgentUi[]>([])
  const [flags, setFlags] = useState<FlagsAgents>({ agentsRuntimeActives: false })
  const [indisponible, setIndisponible] = useState(false)
  const [erreurListe, setErreurListe] = useState<unknown>(null)
  const [messageSucces, setMessageSucces] = useState('')
  const [selectionId, setSelectionId] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailAgentUi | null>(null)
  const [erreurDetail, setErreurDetail] = useState<unknown>(null)
  const [versionSelectionnee, setVersionSelectionnee] = useState<number | null>(null)
  const [contenu, setContenu] = useState({
    instructions: '', formatRestitution: '', skills: [] as string[],
    ragActif: false, outilsMcp: [] as string[],
  })
  const [identite, setIdentite] = useState({
    nom: '', description: '', domaine: '', tacheGateway: 'analyse_generique',
    confidentialiteMin: 'interne' as 'public' | 'interne' | 'confidentiel', priorite: '0',
  })
  const [skillsDispo, setSkillsDispo] = useState<SkillChoix[]>([])
  const [outilsDispo, setOutilsDispo] = useState<OutilMcpUi[]>([])
  const [creationVisible, setCreationVisible] = useState(false)
  const [creation, setCreation] = useState({
    id: '', nom: '', description: '', domaine: '',
    tacheGateway: 'analyse_generique', confidentialiteMin: 'interne' as 'public' | 'interne' | 'confidentiel',
    priorite: '0',
  })
  const [requeteTest, setRequeteTest] = useState('')
  const [resultatTest, setResultatTest] = useState<ResultatTestAgent | null>(null)
  const [erreurTest, setErreurTest] = useState<unknown>(null)
  const [enregistrement, setEnregistrement] = useState(false)
  const [testEnCours, setTestEnCours] = useState(false)

  const chargerListe = useCallback(async () => {
    setErreurListe(null)
    try {
      const res = await appel<{ agents: AgentUi[]; flags: FlagsAgents }>('/api/ia/admin/agents')
      setAgents(res.agents)
      setFlags(res.flags)
      setIndisponible(false)
    } catch (err) {
      if (err instanceof ErreurAgentsUi && err.code === 'AGENTS_DB_ABSENTE') setIndisponible(true)
      else setErreurListe(err)
    }
  }, [])

  const chargerReferentiels = useCallback(async () => {
    try {
      const [skills, mcp] = await Promise.all([
        appel<{ skills: SkillChoix[] }>('/api/ia/admin/skills').catch(() => ({ skills: [] })),
        appel<CoucheMcpUi>('/api/ia/admin/mcp').catch(() => ({ outils: [], audit: [], flags: { runtimeActives: false } })),
      ])
      setSkillsDispo(skills.skills)
      setOutilsDispo(mcp.outils)
    } catch {
      // Référentiels optionnels pour l'éditeur
    }
  }, [])

  const chargerDetail = useCallback(async (id: string, versionForcee?: number | null) => {
    setErreurDetail(null)
    try {
      const res = await appel<DetailAgentUi>(`/api/ia/admin/agents/${encodeURIComponent(id)}`)
      setDetail(res)
      setFlags(res.flags)
      setIdentite({
        nom: res.agent.nom,
        description: res.agent.description,
        domaine: res.agent.domaine,
        tacheGateway: res.agent.tacheGateway,
        confidentialiteMin: res.agent.confidentialiteMin,
        priorite: String(res.agent.priorite),
      })
      const cible = versionForcee !== undefined && versionForcee !== null
        ? res.versions.find(v => v.version === versionForcee)
        : (res.versions.find(v => v.version === res.agent.versionActive) ?? res.versions[0])
      if (cible) {
        setVersionSelectionnee(cible.version)
        setContenu(contenuInitial(cible))
      } else {
        setVersionSelectionnee(null)
      }
      setResultatTest(null)
      setErreurTest(null)
    } catch (err) {
      setErreurDetail(err)
    }
  }, [])

  useEffect(() => {
    void chargerListe()
    void chargerReferentiels()
  }, [chargerListe, chargerReferentiels, versionFlags])

  const selectionner = (id: string) => {
    setSelectionId(id)
    setMessageSucces('')
    void chargerDetail(id)
  }

  const creer = async () => {
    setEnregistrement(true)
    setErreurListe(null)
    setMessageSucces('')
    try {
      const res = await appel<DetailAgentUi>('/api/ia/admin/agents', {
        method: 'POST',
        body: JSON.stringify({
          identite: {
            id: creation.id.trim(),
            nom: creation.nom.trim(),
            description: creation.description.trim(),
            domaine: creation.domaine.trim(),
            tacheGateway: creation.tacheGateway,
            confidentialiteMin: creation.confidentialiteMin,
            priorite: Number(creation.priorite) || 0,
          },
          contenu: {},
        }),
      })
      setCreationVisible(false)
      setCreation({
        id: '', nom: '', description: '', domaine: '',
        tacheGateway: 'analyse_generique', confidentialiteMin: 'interne', priorite: '0',
      })
      await chargerListe()
      setSelectionId(res.agent.id)
      await chargerDetail(res.agent.id)
      setMessageSucces(`Agent ${res.agent.id} créé (version 1 brouillon).`)
    } catch (err) {
      setErreurListe(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const enregistrerIdentite = async () => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appel<DetailAgentUi>(`/api/ia/admin/agents/${encodeURIComponent(detail.agent.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nom: identite.nom.trim(),
          description: identite.description.trim(),
          domaine: identite.domaine.trim(),
          tacheGateway: identite.tacheGateway,
          confidentialiteMin: identite.confidentialiteMin,
          priorite: Number(identite.priorite) || 0,
        }),
      })
      await chargerDetail(detail.agent.id, versionSelectionnee)
      await chargerListe()
      setMessageSucces('Identité de l’Agent mise à jour.')
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const versionCourante = detail?.versions.find(v => v.version === versionSelectionnee) ?? null
  const brouillonEditable = versionCourante?.statut === 'brouillon'

  const basculerListe = (liste: string[], valeur: string): string[] =>
    liste.includes(valeur) ? liste.filter(v => v !== valeur) : [...liste, valeur]

  const enregistrerBrouillon = async () => {
    if (!detail || !versionCourante) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appel<DetailAgentUi>(
        `/api/ia/admin/agents/${encodeURIComponent(detail.agent.id)}/versions/${versionCourante.version}`,
        { method: 'PUT', body: JSON.stringify({ contenu }) },
      )
      await chargerDetail(detail.agent.id, versionCourante.version)
      await chargerListe()
      setMessageSucces(`Version ${versionCourante.version} enregistrée.`)
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const creerNouvelleVersion = async () => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      const res = await appel<DetailAgentUi>(
        `/api/ia/admin/agents/${encodeURIComponent(detail.agent.id)}/versions`,
        { method: 'POST', body: JSON.stringify({}) },
      )
      const derniere = res.versions.reduce((max, v) => Math.max(max, v.version), 0)
      await chargerListe()
      await chargerDetail(detail.agent.id, derniere)
      setMessageSucces(`Nouvelle version brouillon ${derniere} créée.`)
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const executerAction = async (action: 'valider_technique' | 'activer' | 'restaurer' | 'desactiver', version?: number) => {
    if (!detail) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appel<DetailAgentUi>(
        `/api/ia/admin/agents/${encodeURIComponent(detail.agent.id)}/actions`,
        { method: 'POST', body: JSON.stringify({ action, ...(version !== undefined ? { version } : {}) }) },
      )
      await chargerDetail(detail.agent.id, versionSelectionnee)
      await chargerListe()
      setMessageSucces('Action appliquée.')
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const lancerTest = async (executer: boolean) => {
    if (!detail || !versionCourante) return
    if (requeteTest.trim().length < 2) {
      setErreurTest(new Error('Saisissez une demande de test (2 caractères minimum).'))
      return
    }
    setTestEnCours(true)
    setErreurTest(null)
    setResultatTest(null)
    setMessageSucces('')
    try {
      const res = await appel<ResultatTestAgent>(
        `/api/ia/admin/agents/${encodeURIComponent(detail.agent.id)}/test`,
        {
          method: 'POST',
          body: JSON.stringify({
            version: versionCourante.version,
            requete: requeteTest.trim(),
            executer,
          }),
        },
      )
      setResultatTest(res)
      if (executer) await chargerDetail(detail.agent.id, versionCourante.version)
    } catch (err) {
      setErreurTest(err)
    } finally {
      setTestEnCours(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-start gap-2 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-foreground font-medium">L2 — Agents (composition déclarative) &amp; MCP (outils en lecture seule)</p>
          <p>
            Un Agent compose ses instructions, des Skills actifs, le RAG optionnel et une allowlist d’outils MCP.
            Il n’élargit jamais les permissions : un outil MCP n’est mobilisable que s’il est actif, autorisé pour le rôle
            et que la version de l’Agent est active. Aucune écriture SGDA n’est effectuée par un outil MCP.
          </p>
          <p>
            Exécution LLM : <strong>{flags.agentsRuntimeActives ? 'activée' : 'désactivée (exécution LLM impossible)'}</strong>
            {' · '} Skills runtime : <strong>{flags.skillsRuntimeActives ? 'activé' : 'désactivé'}</strong>
            {' · '} MCP : <strong>{flags.mcpRuntimeActif ? 'activé' : 'désactivé'}</strong>.
            L’aperçu reste disponible sans exécution LLM. La validation technique n’est pas une certification réglementaire.
          </p>
        </div>
      </div>

      {indisponible && (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
          Tables Agents/MCP absentes (code AGENTS_DB_ABSENTE). Appliquez
          <code> supabase/sql/06_aerorisq_exploitant.sql</code> dans Supabase, puis rechargez.
        </div>
      )}
      {erreurListe && !indisponible ? <ErreurBloc erreur={erreurListe} /> : null}
      {messageSucces && (
        <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">
          <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" /> {messageSucces}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary btn-sm gap-1.5" onClick={() => void chargerListe()}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Rafraîchir
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm gap-1.5"
          onClick={() => setCreationVisible(v => !v)}
          disabled={indisponible}
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Nouvel Agent
        </button>
      </div>

      {creationVisible && (
        <Card title="Créer un Agent" icon={<Bot className="w-4 h-4" aria-hidden="true" />}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-foreground/80">
              Identifiant (a-z, 0-9, _)
              <input className="form-input text-xs mt-1 w-full" value={creation.id}
                onChange={e => setCreation(c => ({ ...c, id: e.target.value }))} placeholder="analyste_risque" />
            </label>
            <label className="text-xs text-foreground/80">
              Nom
              <input className="form-input text-xs mt-1 w-full" value={creation.nom}
                onChange={e => setCreation(c => ({ ...c, nom: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground/80">
              Domaine
              <input className="form-input text-xs mt-1 w-full" value={creation.domaine}
                onChange={e => setCreation(c => ({ ...c, domaine: e.target.value }))} placeholder="aga" />
            </label>
            <label className="text-xs text-foreground/80">
              Tâche AI Gateway
              <select className="form-input text-xs mt-1 w-full" value={creation.tacheGateway}
                onChange={e => setCreation(c => ({ ...c, tacheGateway: e.target.value }))}>
                {TACHES_IA_SKILLS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="text-xs text-foreground/80">
              Plancher de confidentialité
              <select className="form-input text-xs mt-1 w-full" value={creation.confidentialiteMin}
                onChange={e => setCreation(c => ({ ...c, confidentialiteMin: e.target.value as typeof c.confidentialiteMin }))}>
                <option value="public">public</option>
                <option value="interne">interne</option>
                <option value="confidentiel">confidentiel</option>
              </select>
            </label>
            <label className="text-xs text-foreground/80">
              Priorité
              <input type="number" className="form-input text-xs mt-1 w-full" value={creation.priorite}
                onChange={e => setCreation(c => ({ ...c, priorite: e.target.value }))} />
            </label>
            <label className="text-xs text-foreground/80 sm:col-span-2">
              Description
              <input className="form-input text-xs mt-1 w-full" value={creation.description}
                onChange={e => setCreation(c => ({ ...c, description: e.target.value }))} />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" disabled={enregistrement} onClick={() => void creer()}>
              Créer (brouillon v1)
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCreationVisible(false)}>
              Annuler
            </button>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card title={`Agents (${agents.length})`} icon={<Bot className="w-4 h-4" aria-hidden="true" />} size="sm">
          {agents.length === 0 ? (
            <p className="text-xs text-foreground/70">Aucun Agent pour le moment.</p>
          ) : (
            <ul className="space-y-1.5">
              {agents.map(a => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => selectionner(a.id)}
                    className={`w-full text-left rounded-lg border px-2.5 py-2 transition ${
                      selectionId === a.id ? 'border-brand bg-brand/10' : 'border-border hover:bg-muted/20'
                    }`}
                  >
                    <span className="block text-xs font-medium text-foreground">{a.nom}</span>
                    <span className="block text-[11px] text-foreground/70">
                      {a.id} · {LIBELLE_STATUT[a.statut] ?? a.statut}
                      {a.versionActive ? ` · v${a.versionActive}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          {erreurDetail ? <ErreurBloc erreur={erreurDetail} /> : null}
          {!detail ? (
            <Card title="Détail de l’Agent" size="sm">
              <p className="text-xs text-foreground/70">Sélectionnez un Agent pour éditer ses versions et le tester.</p>
            </Card>
          ) : (
            <>
              <Card
                title={`${detail.agent.nom} — ${detail.agent.id}`}
                subtitle={`Statut : ${LIBELLE_STATUT[detail.agent.statut]} · version active : ${detail.agent.versionActive ?? '—'}`}
                icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
                size="sm"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs text-foreground/80">
                    Nom
                    <input className="form-input text-xs mt-1 w-full" value={identite.nom}
                      onChange={e => setIdentite(i => ({ ...i, nom: e.target.value }))} />
                  </label>
                  <label className="text-xs text-foreground/80">
                    Domaine
                    <input className="form-input text-xs mt-1 w-full" value={identite.domaine}
                      onChange={e => setIdentite(i => ({ ...i, domaine: e.target.value }))} />
                  </label>
                  <label className="text-xs text-foreground/80">
                    Tâche AI Gateway
                    <select className="form-input text-xs mt-1 w-full" value={identite.tacheGateway}
                      onChange={e => setIdentite(i => ({ ...i, tacheGateway: e.target.value }))}>
                      {TACHES_IA_SKILLS.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-foreground/80">
                    Plancher de confidentialité
                    <select className="form-input text-xs mt-1 w-full" value={identite.confidentialiteMin}
                      onChange={e => setIdentite(i => ({ ...i, confidentialiteMin: e.target.value as typeof i.confidentialiteMin }))}>
                      <option value="public">public</option>
                      <option value="interne">interne</option>
                      <option value="confidentiel">confidentiel</option>
                    </select>
                  </label>
                  <label className="text-xs text-foreground/80">
                    Priorité
                    <input type="number" className="form-input text-xs mt-1 w-full" value={identite.priorite}
                      onChange={e => setIdentite(i => ({ ...i, priorite: e.target.value }))} />
                  </label>
                  <label className="text-xs text-foreground/80">
                    Description
                    <input className="form-input text-xs mt-1 w-full" value={identite.description}
                      onChange={e => setIdentite(i => ({ ...i, description: e.target.value }))} />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary btn-sm gap-1.5" disabled={enregistrement}
                    onClick={() => void enregistrerIdentite()}>
                    <Save className="w-3.5 h-3.5" aria-hidden="true" /> Enregistrer l’identité
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm gap-1.5" disabled={enregistrement}
                    onClick={() => void creerNouvelleVersion()}>
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Nouvelle version brouillon
                  </button>
                </div>
              </Card>

              <Card title="Versions" icon={<Bot className="w-4 h-4" aria-hidden="true" />} size="sm">
                <div className="space-y-1.5">
                  {detail.versions.map(v => (
                    <button
                      key={v.version}
                      type="button"
                      onClick={() => {
                        setVersionSelectionnee(v.version)
                        setContenu(contenuInitial(v))
                        setResultatTest(null)
                        setErreurTest(null)
                      }}
                      className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition ${
                        versionSelectionnee === v.version ? 'border-brand bg-brand/10' : 'border-border hover:bg-muted/20'
                      }`}
                    >
                      <span className="font-medium text-foreground">v{v.version} — {LIBELLE_STATUT[v.statut]}</span>
                      <span className="block text-[11px] text-foreground/70">
                        empreinte {v.empreinte.slice(0, 12)}… · créée le {formatDate(v.createdAt)}
                        {v.valideLe ? ` · validée le ${formatDate(v.valideLe)}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
                {versionCourante && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {versionCourante.statut === 'brouillon' && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={enregistrement}
                        onClick={() => void executerAction('valider_technique', versionCourante.version)}>
                        Valider techniquement (non certifiant)
                      </button>
                    )}
                    {(versionCourante.statut === 'valide' || versionCourante.statut === 'desactive') && (
                      <button type="button" className="btn btn-primary btn-sm" disabled={enregistrement}
                        onClick={() => void executerAction(versionCourante.statut === 'desactive' ? 'restaurer' : 'activer', versionCourante.version)}>
                        {versionCourante.statut === 'desactive' ? 'Restaurer' : 'Activer'}
                      </button>
                    )}
                    {versionCourante.statut === 'actif' && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={enregistrement}
                        onClick={() => void executerAction('desactiver', versionCourante.version)}>
                        Désactiver
                      </button>
                    )}
                  </div>
                )}
              </Card>

              {versionCourante && (
                <Card
                  title={`Contenu de la version ${versionCourante.version}`}
                  subtitle={brouillonEditable ? 'Brouillon éditable' : 'Version validée : contenu immuable'}
                  icon={<Save className="w-4 h-4" aria-hidden="true" />}
                  size="sm"
                >
                  <div className="space-y-3">
                    <label className="block text-xs text-foreground/80">
                      Instructions de l’Agent
                      <textarea
                        className="form-input text-xs mt-1 w-full min-h-[110px]"
                        value={contenu.instructions}
                        disabled={!brouillonEditable}
                        onChange={e => setContenu(c => ({ ...c, instructions: e.target.value }))}
                      />
                    </label>
                    <label className="block text-xs text-foreground/80">
                      Format de restitution
                      <textarea
                        className="form-input text-xs mt-1 w-full min-h-[70px]"
                        value={contenu.formatRestitution}
                        disabled={!brouillonEditable}
                        onChange={e => setContenu(c => ({ ...c, formatRestitution: e.target.value }))}
                      />
                    </label>
                    <fieldset>
                      <legend className="text-xs text-foreground/80 mb-1">Skills composés (méthodes actives)</legend>
                      {skillsDispo.length === 0 ? (
                        <p className="text-[11px] text-foreground/70">Aucun Skill disponible.</p>
                      ) : (
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {skillsDispo.map(s => (
                            <label key={s.id} className="flex items-center gap-2 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={contenu.skills.includes(s.id)}
                                disabled={!brouillonEditable}
                                onChange={() => setContenu(c => ({ ...c, skills: basculerListe(c.skills, s.id) }))}
                              />
                              <span>{s.nom} <span className="text-foreground/60">({s.id}, {s.statut})</span></span>
                            </label>
                          ))}
                        </div>
                      )}
                    </fieldset>
                    <label className="flex items-center gap-2 text-xs text-foreground">
                      <input
                        type="checkbox"
                        checked={contenu.ragActif}
                        disabled={!brouillonEditable}
                        onChange={e => setContenu(c => ({ ...c, ragActif: e.target.checked }))}
                      />
                      Activer le RAG (Knowledge Layer / Kit Inspecteur, filtré par confidentialité)
                    </label>
                    <fieldset>
                      <legend className="text-xs text-foreground/80 mb-1">Allowlist d’outils MCP (lecture seule)</legend>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {outilsDispo.map(o => (
                          <label key={o.nom} className="flex items-start gap-2 text-xs text-foreground">
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              checked={contenu.outilsMcp.includes(o.nom)}
                              disabled={!brouillonEditable}
                              onChange={() => setContenu(c => ({ ...c, outilsMcp: basculerListe(c.outilsMcp, o.nom) }))}
                            />
                            <span>
                              {o.titre} <span className="text-foreground/60">({o.nom}{o.actif ? ', actif' : ', inactif'})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    {brouillonEditable && (
                      <button type="button" className="btn btn-primary btn-sm gap-1.5" disabled={enregistrement}
                        onClick={() => void enregistrerBrouillon()}>
                        <Save className="w-3.5 h-3.5" aria-hidden="true" /> Enregistrer le brouillon
                      </button>
                    )}
                  </div>
                </Card>
              )}

              {versionCourante && (
                <Card title="Aperçu & test de l’Agent" icon={<Eye className="w-4 h-4" aria-hidden="true" />} size="sm">
                  <div className="space-y-3">
                    <label className="block text-xs text-foreground/80">
                      Demande de test
                      <textarea
                        className="form-input text-xs mt-1 w-full min-h-[70px]"
                        value={requeteTest}
                        onChange={e => setRequeteTest(e.target.value)}
                        placeholder="Ex. : Synthétise le profil de risque de l’aérodrome de Dakar-Yoff."
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn btn-secondary btn-sm gap-1.5" disabled={testEnCours}
                        onClick={() => void lancerTest(false)}>
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Aperçu de composition
                      </button>
                      <button type="button" className="btn btn-primary btn-sm gap-1.5" disabled={testEnCours}
                        title={!flags.agentsRuntimeActives ? 'Exécution des Agents désactivée (flag runtime / pilotage Studio)' : undefined}
                        onClick={() => void lancerTest(true)}>
                        <Play className="w-3.5 h-3.5" aria-hidden="true" /> Exécuter via AI Gateway
                      </button>
                    </div>
                    {erreurTest ? <ErreurBloc erreur={erreurTest} /> : null}
                    {resultatTest && (
                      <div className="space-y-3 rounded-lg border border-border bg-muted/10 p-3">
                        <p className="text-xs text-foreground">
                          Mode <strong>{resultatTest.mode}</strong> · v{resultatTest.version} · tâche {resultatTest.tache}
                          {' · '}confidentialité {resultatTest.confidentialiteTache}
                        </p>
                        <div className="text-xs text-foreground space-y-1">
                          <p>
                            Skills retenus : {resultatTest.composition.skillsRetenus.length > 0
                              ? resultatTest.composition.skillsRetenus.map(s => `${s.id} v${s.version}`).join(', ')
                              : 'aucun'}
                          </p>
                          {resultatTest.composition.skillsIgnores.length > 0 && (
                            <p className="text-foreground/80">
                              Skills ignorés : {resultatTest.composition.skillsIgnores.map(s => `${s.id} (${s.raison})`).join(' ; ')}
                            </p>
                          )}
                          <p>
                            Outils MCP : {resultatTest.composition.outils.length > 0
                              ? resultatTest.composition.outils.map(o => `${o.nom} (${o.utilisable ? 'mobilisable' : o.raison ?? 'non mobilisable'})`).join(' ; ')
                              : 'aucun'}
                          </p>
                          <p>RAG : {resultatTest.composition.ragActif ? 'activé' : 'désactivé'} · documents retirés : {resultatTest.composition.documentsRetires}</p>
                        </div>
                        {resultatTest.avertissements.length > 0 && (
                          <ul className="list-disc pl-5 text-[11px] text-foreground/80 space-y-0.5">
                            {resultatTest.avertissements.map((a, i) => <li key={i}>{a}</li>)}
                          </ul>
                        )}
                        {resultatTest.reponse && (
                          <div>
                            <p className="text-[11px] font-medium text-foreground mb-1">
                              Réponse produite (revue admin) {resultatTest.fournisseur ? `· ${resultatTest.fournisseur}` : ''}{resultatTest.modele ? ` / ${resultatTest.modele}` : ''}
                            </p>
                            <pre className="whitespace-pre-wrap rounded border border-border bg-card p-2 max-h-[300px] overflow-auto text-[11px] text-foreground">
                              {resultatTest.reponse}
                            </pre>
                          </div>
                        )}
                        {resultatTest.prompt && (
                          <details className="text-xs text-foreground">
                            <summary className="cursor-pointer font-medium">Prompt système composé (aperçu admin)</summary>
                            <pre className="whitespace-pre-wrap rounded border border-border bg-card p-2 mt-1 max-h-[320px] overflow-auto text-[11px]">
                              {resultatTest.prompt}
                            </pre>
                          </details>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {detail.audit.length > 0 && (
                <Card title="Journal d’audit (métadonnées uniquement)" icon={<HistoryIcon />} size="sm">
                  <div className="space-y-1.5 max-h-[220px] overflow-auto">
                    {detail.audit.slice(0, 30).map(a => (
                      <p key={a.id} className="text-[11px] text-foreground/80">
                        <span className="text-foreground font-medium">{a.action}</span>
                        {a.version !== null ? ` v${a.version}` : ''} · {formatDate(a.createdAt)}
                        {a.acteur ? ` · ${a.acteur}` : ''}
                      </p>
                    ))}
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function HistoryIcon() {
  return <Info className="w-4 h-4" aria-hidden="true" />
}

function McpVue({ versionFlags }: { versionFlags: number }) {
  const [couche, setCouche] = useState<CoucheMcpUi | null>(null)
  const [erreur, setErreur] = useState<unknown>(null)
  const [messageSucces, setMessageSucces] = useState('')
  const [enregistrement, setEnregistrement] = useState<string | null>(null)

  const charger = useCallback(async () => {
    setErreur(null)
    try {
      const res = await appel<CoucheMcpUi>('/api/ia/admin/mcp')
      setCouche(res)
    } catch (err) {
      setErreur(err)
    }
  }, [])

  useEffect(() => { void charger() }, [charger, versionFlags])

  const basculerOutil = async (outil: OutilMcpUi, actif: boolean, rolesAutorises: RoleMcp[]) => {
    setEnregistrement(outil.nom)
    setErreur(null)
    setMessageSucces('')
    try {
      const res = await appel<CoucheMcpUi>('/api/ia/admin/mcp', {
        method: 'POST',
        body: JSON.stringify({ nom: outil.nom, actif, rolesAutorises }),
      })
      setCouche(res)
      setMessageSucces(`Outil « ${outil.nom} » mis à jour.`)
    } catch (err) {
      setErreur(err)
    } finally {
      setEnregistrement(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-start gap-2 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-foreground font-medium">MCP — outils SGDA en lecture seule (allowlist de rôles)</p>
          <p>
            Tous les outils sont inactifs par défaut et ne peuvent jamais être ouverts au-delà de leurs rôles maximaux
            (admin, inspector, dg_anacim ; dossiers détaillés et détail certification/homologation réservés à admin/inspector).
            Périmètre : aérodromes, profils de risque, écarts, surveillances, planning, événements de sécurité,
            certifications/homologations, dossiers techniques et formations. Le flag runtime MCP
            (variable <code>IA_MCP_ENABLED</code> ou surcharge Studio ci-dessus) est requis en plus de l’activation.
            État runtime : <strong>{couche?.flags.runtimeActives ? 'activé' : 'désactivé'}</strong>.
          </p>
        </div>
      </div>
      {erreur ? <ErreurBloc erreur={erreur} /> : null}
      {messageSucces && (
        <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">
          <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" /> {messageSucces}
        </p>
      )}
      <button type="button" className="btn btn-secondary btn-sm gap-1.5" onClick={() => void charger()}>
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Rafraîchir
      </button>

      <Card title="Outils MCP" icon={<Wrench className="w-4 h-4" aria-hidden="true" />} size="sm">
        {!couche ? (
          <p className="text-xs text-foreground/70">Chargement…</p>
        ) : (
          <div className="space-y-3">
            {couche.outils.map(outil => (
              <OutilMcpLigne
                key={outil.nom}
                outil={outil}
                enregistrement={enregistrement === outil.nom}
                onBasculer={(actif, roles) => void basculerOutil(outil, actif, roles)}
              />
            ))}
          </div>
        )}
      </Card>

      {couche && couche.audit.length > 0 && (
        <Card title="Audit MCP récent (sans arguments ni résultat)" icon={<HistoryIcon />} size="sm">
          <div className="space-y-1.5 max-h-[240px] overflow-auto">
            {couche.audit.slice(0, 50).map(a => (
              <p key={a.id} className="text-[11px] text-foreground/80">
                <span className="text-foreground font-medium">{a.action}</span> · {a.outil}
                {a.statut ? ` · ${a.statut}` : ''}
                {a.codeErreur ? ` (${a.codeErreur})` : ''}
                {a.dureeMs !== null ? ` · ${a.dureeMs} ms` : ''} · {formatDate(a.createdAt)}
                {a.role ? ` · ${a.role}` : ''}
              </p>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

function OutilMcpLigne({
  outil,
  enregistrement,
  onBasculer,
}: {
  outil: OutilMcpUi
  enregistrement: boolean
  onBasculer: (actif: boolean, roles: RoleMcp[]) => void
}) {
  const [actif, setActif] = useState(outil.actif)
  const [roles, setRoles] = useState<RoleMcp[]>(outil.rolesAutorises)

  useEffect(() => {
    setActif(outil.actif)
    setRoles(outil.rolesAutorises)
  }, [outil.actif, outil.rolesAutorises])

  const rolesPossibles = ROLES_MCP_AUTORISES.filter(r => outil.rolesMax.includes(r))

  return (
    <div className="rounded-lg border border-border bg-card p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-foreground">{outil.titre}</span>
        <code className="text-[11px] text-foreground/70">{outil.nom}</code>
        <span className={`text-[11px] ${outil.actif ? 'text-success' : 'text-foreground/60'}`}>
          {outil.actif ? 'actif' : 'inactif'}
        </span>
      </div>
      <p className="text-[11px] text-foreground/80">{outil.description}</p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-xs text-foreground">
          <input type="checkbox" checked={actif} onChange={e => setActif(e.target.checked)} />
          Activer l’outil
        </label>
        {rolesPossibles.map(role => (
          <label key={role} className="flex items-center gap-1.5 text-xs text-foreground">
            <input
              type="checkbox"
              checked={roles.includes(role)}
              onChange={() => setRoles(r => r.includes(role) ? r.filter(x => x !== role) : [...r, role])}
            />
            {role}
          </label>
        ))}
        <button
          type="button"
          className="btn btn-secondary btn-sm ml-auto"
          disabled={enregistrement || (actif && roles.length === 0)}
          onClick={() => onBasculer(actif, roles)}
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" /> Enregistrer
        </button>
      </div>
      {actif && roles.length === 0 && (
        <p className="text-[11px] text-danger flex items-center gap-1">
          <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> Au moins un rôle autorisé est requis pour activer l’outil.
        </p>
      )}
    </div>
  )
}

export default function AgentsMcpStudioPanel() {
  const [vue, setVue] = useState<'agents' | 'mcp' | 'corrections' | 'qualite' | 'souverainete' | 'interop'>('agents')
  const [versionFlags, setVersionFlags] = useState(0)
  const onglets: Array<{ id: typeof vue; label: string; icon: ReactNode }> = [
    { id: 'agents', label: 'Agents (L2)', icon: <Bot className="w-3.5 h-3.5" aria-hidden="true" /> },
    { id: 'mcp', label: 'Outils MCP', icon: <Wrench className="w-3.5 h-3.5" aria-hidden="true" /> },
    { id: 'corrections', label: 'Corrections apprises', icon: <BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> },
    { id: 'qualite', label: 'Qualité IA', icon: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> },
    { id: 'souverainete', label: 'Souveraineté', icon: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> },
    { id: 'interop', label: 'Interopérabilité', icon: <Wrench className="w-3.5 h-3.5" aria-hidden="true" /> },
  ]
  return (
    <div className="space-y-4">
      <InterrupteursRuntimeIA onFlagsChange={() => setVersionFlags(v => v + 1)} />
      <div className="inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5 text-xs" role="tablist" aria-label="Sous-vues AERORISQ Agents, MCP et corrections">
        {onglets.map(o => (
          <button
            key={o.id}
            type="button"
            role="tab"
            id={`ia-sous-vue-${o.id}`}
            aria-selected={vue === o.id}
            aria-controls={`ia-panneau-${o.id}`}
            onClick={() => setVue(o.id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 ${
              vue === o.id ? 'bg-brand/10 text-foreground' : 'text-foreground/70 hover:bg-muted/20'
            }`}
          >
            {o.icon} {o.label}
          </button>
        ))}
      </div>
      {vue === 'agents' && (
        <div role="tabpanel" id="ia-panneau-agents" aria-labelledby="ia-sous-vue-agents">
          <AgentsVue versionFlags={versionFlags} />
        </div>
      )}
      {vue === 'mcp' && (
        <div role="tabpanel" id="ia-panneau-mcp" aria-labelledby="ia-sous-vue-mcp">
          <McpVue versionFlags={versionFlags} />
        </div>
      )}
      {vue === 'corrections' && (
        <div role="tabpanel" id="ia-panneau-corrections" aria-labelledby="ia-sous-vue-corrections">
          <CorrectionsIaPanel />
        </div>
      )}
      {vue === 'qualite' && (
        <div role="tabpanel" id="ia-panneau-qualite" aria-labelledby="ia-sous-vue-qualite">
          <TableauBordQualiteIA />
        </div>
      )}
      {vue === 'souverainete' && (
        <div role="tabpanel" id="ia-panneau-souverainete" aria-labelledby="ia-sous-vue-souverainete">
          <SouveraineteAnacimPanel />
        </div>
      )}
      {vue === 'interop' && (
        <div role="tabpanel" id="ia-panneau-interop" aria-labelledby="ia-sous-vue-interop">
          <InteroperabilitePanel />
        </div>
      )}
    </div>
  )
}

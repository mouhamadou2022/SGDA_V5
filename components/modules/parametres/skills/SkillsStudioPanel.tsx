// components/modules/parametres/skills/SkillsStudioPanel.tsx
// SGDA Studio — administration des compétences AERORISQ (Skills).
// Trois contrôles distincts et explicitement non certifiants :
//  1. validation technique (structure/complétude de la méthode) ;
//  2. revue méthodologique métier ;
//  3. vérification des références réglementaires.
// L'aperçu du test mono-cas fonctionne même avec IA_SKILLS_ENABLED=false ;
// l'exécution LLM passe exclusivement par l'AI Gateway (flag requis).

'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, Eye, History, Info, Play, Plus,
  RefreshCw, RotateCcw, Save, ShieldCheck, Sparkles, XCircle,
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import SkillsEvaluationPanel from './SkillsEvaluationPanel'
import { authFetch } from '@/lib/api/authFetch'
import { TACHES_IA_SKILLS } from '@/lib/ia/skills/constantes'
import type {
  ContenuSkill,
  DecisionRevueSkill,
  DocumentMethodologiqueRef,
  StatutSkill,
  VersionSkill,
} from '@/lib/ia/skills/types'

interface VersionResumeUi {
  version: number
  statut: StatutSkill
  empreinte: string
  createdAt: string
  valideLe: string | null
  methodologieRevueStatut: 'non_revue' | 'validee' | 'rejetee'
  referencesRevueStatut: 'non_revue' | 'validee' | 'rejetee'
}

interface SkillUi {
  id: string
  nom: string
  description: string
  domaine: string
  tacheGateway: string
  confidentialiteMin: 'public' | 'interne' | 'confidentiel'
  priorite: number
  statut: StatutSkill
  versionActive: number | null
  createdAt: string
  updatedAt: string
  versions: VersionResumeUi[]
}

interface AuditUi {
  id: string
  version: number | null
  action: string
  acteur: string | null
  role: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

interface UtilisationUi {
  total: number
  runtime: number
  testAdmin: number
  dernierUsage: string | null
}

interface DetailUi {
  skill: Omit<SkillUi, 'versions'>
  versions: VersionSkill[]
  audit: AuditUi[]
  utilisation: UtilisationUi | null
  flags: FlagsSkills
}

interface FlagsSkills {
  runtimeActives: boolean
  validationDuale: boolean
}

class ErreurSkillsUi extends Error {
  code?: string
  details?: unknown
  constructor(message: string, code?: string, details?: unknown) {
    super(message)
    this.code = code
    this.details = details
  }
}

async function appelSkills<T>(url: string, init?: RequestInit): Promise<T> {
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
    throw new ErreurSkillsUi(
      typeof data.error === 'string' ? data.error : `Erreur ${res.status}`,
      typeof data.code === 'string' ? data.code : undefined,
      details,
    )
  }
  return data as T
}

const LIBELLE_STATUT: Record<StatutSkill, string> = {
  brouillon: 'Brouillon',
  valide: 'Validée techniquement',
  actif: 'Active',
  desactive: 'Désactivée',
}

const CLASSE_STATUT: Record<StatutSkill, string> = {
  brouillon: 'bg-muted/30 text-foreground border-border',
  valide: 'bg-info/10 text-foreground border-info/30',
  actif: 'bg-success/10 text-foreground border-success/30',
  desactive: 'bg-warning/10 text-foreground border-warning/30',
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR')
}

function formatTexteContenu(contenu: ContenuSkill): {
  instructions: string
  formatRestitution: string
  declencheurs: string
  referencesReglementaires: string
  methodologie: string
  reglesDecision: string
  documentsMethodologiques: string
} {
  return {
    instructions: contenu.instructions,
    formatRestitution: contenu.formatRestitution,
    declencheurs: contenu.declencheurs.join('\n'),
    referencesReglementaires: contenu.referencesReglementaires.join('\n'),
    methodologie: contenu.methodologie
      .map(e => `${e.ordre} | ${e.libelle} | ${e.consigne}`)
      .join('\n'),
    reglesDecision: contenu.reglesDecision
      .map(r => `${r.condition} => ${r.action}`)
      .join('\n'),
    documentsMethodologiques: contenu.documentsMethodologiques
      .map(d => d.type === 'kit_document'
        ? `kit | ${d.documentId} | ${d.titre ?? ''}`
        : `ref | ${d.reference} | ${d.titre ?? ''}`)
      .join('\n'),
  }
}

function lignes(texte: string): string[] {
  return texte.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
}

function parserContenu(texte: ReturnType<typeof formatTexteContenu>): ContenuSkill {
  const methodologie = lignes(texte.methodologie).map((ligne, index) => {
    const [ordreBrut, libelle = '', ...reste] = ligne.split('|').map(p => p.trim())
    const ordre = Number(ordreBrut)
    return {
      ordre: Number.isFinite(ordre) && ordre >= 1 ? Math.floor(ordre) : index + 1,
      libelle,
      consigne: reste.join(' | '),
    }
  }).sort((a, b) => a.ordre - b.ordre)

  const reglesDecision = lignes(texte.reglesDecision).map(ligne => {
    const i = ligne.indexOf('=>')
    if (i < 0) return { condition: ligne, action: '' }
    return { condition: ligne.slice(0, i).trim(), action: ligne.slice(i + 2).trim() }
  })

  const documentsMethodologiques: DocumentMethodologiqueRef[] = lignes(texte.documentsMethodologiques)
    .map((ligne): DocumentMethodologiqueRef | null => {
      const [typeBrut, valeur = '', ...reste] = ligne.split('|').map(p => p.trim())
      const titre = reste.join(' | ').trim()
      const type = typeBrut.toLowerCase()
      if (type === 'kit') {
        return {
          type: 'kit_document',
          documentId: valeur,
          ...(titre ? { titre } : {}),
        }
      }
      if (type === 'ref' || type === 'reference') {
        return {
          type: 'reference',
          reference: valeur,
          ...(titre ? { titre } : {}),
        }
      }
      return null
    })
    .filter((d): d is DocumentMethodologiqueRef => Boolean(d))

  return {
    instructions: texte.instructions.trim(),
    methodologie,
    referencesReglementaires: lignes(texte.referencesReglementaires),
    reglesDecision,
    formatRestitution: texte.formatRestitution.trim(),
    declencheurs: lignes(texte.declencheurs),
    documentsMethodologiques,
  }
}

const CONTENU_VIDE = {
  instructions: '',
  formatRestitution: '',
  declencheurs: '',
  referencesReglementaires: '',
  methodologie: '',
  reglesDecision: '',
  documentsMethodologiques: '',
}

function ErreurBloc({ erreur }: { erreur: unknown }) {
  if (!erreur) return null
  const message = erreur instanceof Error ? erreur.message : String(erreur)
  const details = erreur instanceof ErreurSkillsUi && Array.isArray(erreur.details)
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

function BadgeStatut({ statut }: { statut: StatutSkill }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${CLASSE_STATUT[statut]}`}>
      {LIBELLE_STATUT[statut]}
    </span>
  )
}

function SkillsCataloguePanel() {
  const [skills, setSkills] = useState<SkillUi[]>([])
  const [flags, setFlags] = useState<FlagsSkills>({ runtimeActives: false, validationDuale: false })
  const [chargement, setChargement] = useState(true)
  const [erreurListe, setErreurListe] = useState<unknown>(null)
  const [indisponible, setIndisponible] = useState(false)

  const [selectionId, setSelectionId] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailUi | null>(null)
  const [chargementDetail, setChargementDetail] = useState(false)
  const [erreurDetail, setErreurDetail] = useState<unknown>(null)
  const [messageSucces, setMessageSucces] = useState('')

  const [versionSelectionnee, setVersionSelectionnee] = useState<number | null>(null)
  const [edition, setEdition] = useState(CONTENU_VIDE)
  const [editionInitiale, setEditionInitiale] = useState(CONTENU_VIDE)
  const [enregistrement, setEnregistrement] = useState(false)

  const [identiteDraft, setIdentiteDraft] = useState({
    nom: '', description: '', domaine: '', tacheGateway: 'analyse_risque',
    confidentialiteMin: 'interne' as 'public' | 'interne' | 'confidentiel', priorite: 0,
  })
  const [identiteInitiale, setIdentiteInitiale] = useState(JSON.stringify(identiteDraft))

  const [formulaireCreation, setFormulaireCreation] = useState(false)
  const [creation, setCreation] = useState({
    id: '', nom: '', description: '', domaine: '', tacheGateway: 'analyse_risque',
    confidentialiteMin: 'interne' as 'public' | 'interne' | 'confidentiel', priorite: 0,
  })

  const [revueMethodo, setRevueMethodo] = useState({ decision: 'validee' as DecisionRevueSkill, commentaire: '' })
  const [revueRefs, setRevueRefs] = useState({ decision: 'validee' as DecisionRevueSkill, commentaire: '' })

  const [requeteTest, setRequeteTest] = useState('')
  const [testEnCours, setTestEnCours] = useState(false)
  const [resultatTest, setResultatTest] = useState<Record<string, unknown> | null>(null)
  const [erreurTest, setErreurTest] = useState<unknown>(null)

  const chargerListe = useCallback(async () => {
    setChargement(true)
    setErreurListe(null)
    try {
      const res = await appelSkills<{ skills: SkillUi[]; flags: FlagsSkills }>('/api/ia/admin/skills')
      setSkills(res.skills)
      setFlags(res.flags)
      setIndisponible(false)
    } catch (err) {
      setErreurListe(err)
      if (err instanceof ErreurSkillsUi && err.code === 'SKILLS_DB_ABSENTE') setIndisponible(true)
    } finally {
      setChargement(false)
    }
  }, [])

  useEffect(() => { void chargerListe() }, [chargerListe])

  const chargerDetail = useCallback(async (id: string, conserverVersion?: number | null) => {
    setChargementDetail(true)
    setErreurDetail(null)
    try {
      const res = await appelSkills<DetailUi>(`/api/ia/admin/skills/${encodeURIComponent(id)}`)
      setDetail(res)
      setFlags(res.flags)
      const cible = conserverVersion !== undefined && conserverVersion !== null
        ? res.versions.find(v => v.version === conserverVersion) ?? res.versions[0]
        : res.versions.find(v => v.version === res.skill.versionActive) ?? res.versions[0]
      setVersionSelectionnee(cible ? cible.version : null)
      const idDraft = {
        nom: res.skill.nom,
        description: res.skill.description,
        domaine: res.skill.domaine,
        tacheGateway: res.skill.tacheGateway,
        confidentialiteMin: res.skill.confidentialiteMin,
        priorite: res.skill.priorite,
      }
      setIdentiteDraft(idDraft)
      setIdentiteInitiale(JSON.stringify(idDraft))
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setChargementDetail(false)
    }
  }, [])

  useEffect(() => {
    if (!selectionId) { setDetail(null); return }
    void chargerDetail(selectionId)
  }, [selectionId, chargerDetail])

  const versionCourante: VersionSkill | null = detail && versionSelectionnee !== null
    ? detail.versions.find(v => v.version === versionSelectionnee) ?? null
    : null

  useEffect(() => {
    if (!versionCourante) {
      setEdition(CONTENU_VIDE)
      setEditionInitiale(CONTENU_VIDE)
      return
    }
    const texte = formatTexteContenu(versionCourante)
    setEdition(texte)
    setEditionInitiale(texte)
    setRevueMethodo({ decision: 'validee', commentaire: '' })
    setRevueRefs({ decision: 'validee', commentaire: '' })
    setResultatTest(null)
    setErreurTest(null)
  }, [versionCourante?.id])

  const rafraichir = async (id: string, version?: number | null) => {
    await Promise.all([chargerListe(), chargerDetail(id, version)])
  }

  const executerAction = async (
    id: string,
    corps: Record<string, unknown>,
    versionConservee?: number | null,
  ) => {
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      await appelSkills<DetailUi>(`/api/ia/admin/skills/${encodeURIComponent(id)}/actions`, {
        method: 'POST',
        body: JSON.stringify(corps),
      })
      await rafraichir(id, versionConservee ?? versionSelectionnee)
      setMessageSucces('Action enregistrée et auditée.')
    } catch (err) {
      setErreurDetail(err)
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
      await appelSkills<DetailUi>(`/api/ia/admin/skills/${encodeURIComponent(detail.skill.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(identiteDraft),
      })
      await rafraichir(detail.skill.id)
      setMessageSucces('Identité du Skill mise à jour.')
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const enregistrerBrouillon = async () => {
    if (!detail || !versionCourante) return
    setEnregistrement(true)
    setErreurDetail(null)
    setMessageSucces('')
    try {
      const contenu = parserContenu(edition)
      await appelSkills<DetailUi>(
        `/api/ia/admin/skills/${encodeURIComponent(detail.skill.id)}/versions/${versionCourante.version}`,
        { method: 'PUT', body: JSON.stringify({ contenu }) },
      )
      await rafraichir(detail.skill.id, versionCourante.version)
      setMessageSucces('Version brouillon enregistrée (empreinte recalculée).')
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
      const res = await appelSkills<DetailUi>(
        `/api/ia/admin/skills/${encodeURIComponent(detail.skill.id)}/versions`,
        {
          method: 'POST',
          body: JSON.stringify({ sourceVersion: versionCourante?.version }),
        },
      )
      const nouvelle = res.versions.reduce((max, v) => Math.max(max, v.version), 0)
      await rafraichir(detail.skill.id, nouvelle)
      setMessageSucces(`Nouvelle version brouillon ${nouvelle} créée.`)
    } catch (err) {
      setErreurDetail(err)
    } finally {
      setEnregistrement(false)
    }
  }

  const creerSkill = async () => {
    setEnregistrement(true)
    setErreurListe(null)
    setMessageSucces('')
    try {
      const detailCree = await appelSkills<DetailUi>('/api/ia/admin/skills', {
        method: 'POST',
        body: JSON.stringify({
          identite: {
            id: creation.id.trim().toLowerCase(),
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
      setFormulaireCreation(false)
      setCreation({
        id: '', nom: '', description: '', domaine: '', tacheGateway: 'analyse_risque',
        confidentialiteMin: 'interne', priorite: 0,
      })
      await chargerListe()
      setSelectionId(detailCree.skill.id)
      setMessageSucces('Skill créé en brouillon (version 1). Complétez puis validez la méthode.')
    } catch (err) {
      setErreurListe(err)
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
    try {
      const res = await appelSkills<Record<string, unknown>>(
        `/api/ia/admin/skills/${encodeURIComponent(detail.skill.id)}/test`,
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
      if (executer) await rafraichir(detail.skill.id, versionCourante.version)
    } catch (err) {
      setErreurTest(err)
    } finally {
      setTestEnCours(false)
    }
  }

  const identiteModifiee = JSON.stringify(identiteDraft) !== identiteInitiale
  const editionModifiee = JSON.stringify(edition) !== JSON.stringify(editionInitiale)
  const revuesRequisesOk = !flags.validationDuale
    || (versionCourante?.methodologieRevueStatut === 'validee'
      && versionCourante?.referencesRevueStatut === 'validee')

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-start gap-2 text-xs text-foreground/80">
        <Info className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-foreground font-medium">AERORISQ Skills — méthodes de travail, jamais des permissions ni des décisions.</p>
          <p>
            Un Skill fournit une méthode (instructions, étapes, règles, format). Il ne remplace ni le RAG, ni l’AI Gateway,
            ni la validation humaine, et n’élargit jamais les droits. La <strong>validation technique</strong> vérifie la
            complétude de la méthode ; elle ne certifie pas la conformité réglementaire, qui relève de la revue métier et de la
            vérification des références (tracées séparément).
          </p>
          <p>
            Exécution runtime : <strong>{flags.runtimeActives ? 'IA_SKILLS_ENABLED=true' : 'IA_SKILLS_ENABLED=false (aperçu seul)'}</strong>
            {' · '}Validation duale (méthodologie + références requises pour activer) : <strong>{flags.validationDuale ? 'activée' : 'désactivée'}</strong>.
          </p>
        </div>
      </div>

      {indisponible && (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
          Tables Skills absentes (code SKILLS_DB_ABSENTE). Appliquez <code>supabase/sql/06_aerorisq_exploitant.sql</code> dans Supabase,
          puis rechargez.
        </div>
      )}
      {erreurListe && !indisponible ? <ErreurBloc erreur={erreurListe} /> : null}

      <Card
        icon={<Sparkles className="w-4 h-4 text-brand" aria-hidden="true" />}
        title="Catalogue des compétences"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void chargerListe()}
              disabled={chargement}
              className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${chargement ? 'animate-spin' : ''}`} aria-hidden="true" />
              Rafraîchir
            </button>
            <button
              type="button"
              onClick={() => setFormulaireCreation(v => !v)}
              className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Nouveau Skill
            </button>
            <span className="text-xs text-foreground/70">{skills.length} Skill(s) — les seeds restent en brouillon tant qu’ils ne sont pas validés/activés.</span>
          </div>

          {formulaireCreation && (
            <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-3">
              <p className="text-sm font-medium text-foreground">Créer un Skill (version 1 brouillon)</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Identifiant (a-z, 0-9, _)</span>
                  <input
                    className="form-input w-full text-sm"
                    value={creation.id}
                    onChange={e => setCreation(c => ({ ...c, id: e.target.value }))}
                    placeholder="analyse_conformite_aga"
                  />
                </label>
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Nom</span>
                  <input
                    className="form-input w-full text-sm"
                    value={creation.nom}
                    onChange={e => setCreation(c => ({ ...c, nom: e.target.value }))}
                  />
                </label>
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Domaine</span>
                  <input
                    className="form-input w-full text-sm"
                    value={creation.domaine}
                    onChange={e => setCreation(c => ({ ...c, domaine: e.target.value }))}
                    placeholder="aga, ecarts, sgs…"
                  />
                </label>
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Tâche AI Gateway</span>
                  <select
                    className="form-input w-full text-sm"
                    value={creation.tacheGateway}
                    onChange={e => setCreation(c => ({ ...c, tacheGateway: e.target.value }))}
                  >
                    {TACHES_IA_SKILLS.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Plancher de confidentialité</span>
                  <select
                    className="form-input w-full text-sm"
                    value={creation.confidentialiteMin}
                    onChange={e => setCreation(c => ({
                      ...c,
                      confidentialiteMin: e.target.value as typeof c.confidentialiteMin,
                    }))}
                  >
                    <option value="public">public</option>
                    <option value="interne">interne</option>
                    <option value="confidentiel">confidentiel</option>
                  </select>
                </label>
                <label className="text-xs text-foreground">
                  <span className="block mb-1 font-medium">Priorité</span>
                  <input
                    type="number"
                    className="form-input w-full text-sm"
                    value={creation.priorite}
                    onChange={e => setCreation(c => ({ ...c, priorite: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <label className="block text-xs text-foreground">
                <span className="block mb-1 font-medium">Description</span>
                <textarea
                  className="form-input w-full text-sm min-h-[60px]"
                  value={creation.description}
                  onChange={e => setCreation(c => ({ ...c, description: e.target.value }))}
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void creerSkill()}
                  disabled={enregistrement || creation.id.trim().length < 3 || creation.nom.trim().length < 3 || creation.domaine.trim().length < 2}
                  className="btn btn-primary btn-sm"
                >
                  Créer en brouillon
                </button>
                <button type="button" onClick={() => setFormulaireCreation(false)} className="btn btn-secondary btn-sm">
                  Annuler
                </button>
              </div>
            </div>
          )}

          {chargement && skills.length === 0 ? (
            <p className="text-sm text-foreground/70">Chargement des compétences…</p>
          ) : skills.length === 0 && !indisponible ? (
            <p className="text-sm text-foreground/70">
              Aucun Skill en base. Importez les 9 modèles de départ avec <code>npm run skills:seed</code> (statut brouillon).
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-foreground">
                <thead>
                  <tr className="text-left border-b border-border">
                    <th className="py-2 pr-3 font-medium">Skill</th>
                    <th className="py-2 pr-3 font-medium">Domaine</th>
                    <th className="py-2 pr-3 font-medium">Tâche</th>
                    <th className="py-2 pr-3 font-medium">Confidentialité min.</th>
                    <th className="py-2 pr-3 font-medium">Statut</th>
                    <th className="py-2 pr-3 font-medium">Version active</th>
                  </tr>
                </thead>
                <tbody>
                  {skills.map(skill => (
                    <tr
                      key={skill.id}
                      onClick={() => { setSelectionId(skill.id); setMessageSucces('') }}
                      className={`cursor-pointer border-b border-border/60 hover:bg-muted/20 ${selectionId === skill.id ? 'bg-brand/5' : ''}`}
                    >
                      <td className="py-2 pr-3">
                        <span className="font-medium">{skill.nom}</span>
                        <span className="block text-[11px] text-foreground/70">{skill.id}</span>
                      </td>
                      <td className="py-2 pr-3">{skill.domaine}</td>
                      <td className="py-2 pr-3">{skill.tacheGateway}</td>
                      <td className="py-2 pr-3">{skill.confidentialiteMin}</td>
                      <td className="py-2 pr-3"><BadgeStatut statut={skill.statut} /></td>
                      <td className="py-2 pr-3">{skill.versionActive ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {messageSucces && (
        <p className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" /> {messageSucces}
        </p>
      )}

      {selectionId && (
        <div className="space-y-6">
          {chargementDetail && !detail && <p className="text-sm text-foreground/70">Chargement du Skill…</p>}
          {erreurDetail ? <ErreurBloc erreur={erreurDetail} /> : null}

          {detail && (
            <>
              <Card
                icon={<ShieldCheck className="w-4 h-4 text-brand" aria-hidden="true" />}
                title={`${detail.skill.nom} — ${detail.skill.id}`}
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
                    <BadgeStatut statut={detail.skill.statut} />
                    <span>Version active : <strong>{detail.skill.versionActive ?? 'aucune'}</strong></span>
                    <span>·</span>
                    <span>{detail.versions.length} version(s)</span>
                    {detail.utilisation && (
                      <>
                        <span>·</span>
                        <span>
                          Utilisations : <strong>{detail.utilisation.total}</strong>
                          {' '}(runtime {detail.utilisation.runtime}, test admin {detail.utilisation.testAdmin})
                        </span>
                      </>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Nom</span>
                      <input
                        className="form-input w-full text-sm"
                        value={identiteDraft.nom}
                        onChange={e => setIdentiteDraft(d => ({ ...d, nom: e.target.value }))}
                      />
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Domaine</span>
                      <input
                        className="form-input w-full text-sm"
                        value={identiteDraft.domaine}
                        onChange={e => setIdentiteDraft(d => ({ ...d, domaine: e.target.value }))}
                      />
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Tâche AI Gateway</span>
                      <select
                        className="form-input w-full text-sm"
                        value={identiteDraft.tacheGateway}
                        onChange={e => setIdentiteDraft(d => ({ ...d, tacheGateway: e.target.value }))}
                      >
                        {TACHES_IA_SKILLS.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Plancher de confidentialité</span>
                      <select
                        className="form-input w-full text-sm"
                        value={identiteDraft.confidentialiteMin}
                        onChange={e => setIdentiteDraft(d => ({
                          ...d,
                          confidentialiteMin: e.target.value as typeof d.confidentialiteMin,
                        }))}
                      >
                        <option value="public">public</option>
                        <option value="interne">interne</option>
                        <option value="confidentiel">confidentiel</option>
                      </select>
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Priorité</span>
                      <input
                        type="number"
                        className="form-input w-full text-sm"
                        value={identiteDraft.priorite}
                        onChange={e => setIdentiteDraft(d => ({ ...d, priorite: Number(e.target.value) }))}
                      />
                    </label>
                    <label className="text-xs text-foreground">
                      <span className="block mb-1 font-medium">Description</span>
                      <input
                        className="form-input w-full text-sm"
                        value={identiteDraft.description}
                        onChange={e => setIdentiteDraft(d => ({ ...d, description: e.target.value }))}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void enregistrerIdentite()}
                      disabled={!identiteModifiee || enregistrement}
                      className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" aria-hidden="true" /> Enregistrer l’identité
                    </button>
                    <button
                      type="button"
                      onClick={() => setIdentiteDraft(JSON.parse(identiteInitiale))}
                      disabled={!identiteModifiee}
                      className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Annuler
                    </button>
                  </div>

                  <div className="border-t border-border pt-3">
                    <p className="text-xs font-medium text-foreground mb-2">Versions</p>
                    <div className="flex flex-wrap gap-2">
                      {detail.versions.map(v => (
                        <button
                          key={v.version}
                          type="button"
                          onClick={() => setVersionSelectionnee(v.version)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs text-left transition ${
                            versionSelectionnee === v.version
                              ? 'border-brand bg-brand/10 text-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted/20'
                          }`}
                        >
                          <span className="font-medium">v{v.version}</span>{' '}
                          <span className="text-foreground/80">{LIBELLE_STATUT[v.statut]}</span>
                          {detail.skill.versionActive === v.version && <span className="ml-1 text-success">●</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>

              {versionCourante && (
                <Card
                  icon={<Eye className="w-4 h-4 text-brand" aria-hidden="true" />}
                  title={`Version ${versionCourante.version} — ${LIBELLE_STATUT[versionCourante.statut]}`}
                >
                  <div className="space-y-4">
                    <div className="grid gap-2 text-[11px] text-foreground/80 sm:grid-cols-2">
                      <span>Empreinte SHA-256 : <code className="break-all">{versionCourante.empreinte}</code></span>
                      <span>Créée le : {formatDate(versionCourante.createdAt)}</span>
                      {versionCourante.valideLe && (
                        <span>Validation technique le : {formatDate(versionCourante.valideLe)}</span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {versionCourante.statut === 'brouillon' && (
                        <button
                          type="button"
                          disabled={enregistrement}
                          onClick={() => void executerAction(detail.skill.id, {
                            action: 'valider_technique',
                            version: versionCourante.version,
                          })}
                          className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Valider techniquement
                        </button>
                      )}
                      {(versionCourante.statut === 'valide' || versionCourante.statut === 'desactive') && (
                        <button
                          type="button"
                          disabled={enregistrement || !revuesRequisesOk}
                          title={!revuesRequisesOk ? 'Validation duale active : revues méthodologie et références requises.' : undefined}
                          onClick={() => void executerAction(detail.skill.id, {
                            action: versionCourante.statut === 'desactive' ? 'restaurer' : 'activer',
                            version: versionCourante.version,
                          })}
                          className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                        >
                          {versionCourante.statut === 'desactive'
                            ? <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                          {versionCourante.statut === 'desactive' ? 'Restaurer et activer' : 'Activer'}
                        </button>
                      )}
                      {versionCourante.statut === 'actif' && (
                        <button
                          type="button"
                          disabled={enregistrement}
                          onClick={() => void executerAction(detail.skill.id, {
                            action: 'desactiver',
                            version: versionCourante.version,
                          })}
                          className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                        >
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> Désactiver
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={enregistrement}
                        onClick={() => void creerNouvelleVersion()}
                        className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Nouvelle version brouillon
                      </button>
                    </div>

                    {versionCourante.statut === 'brouillon' ? (
                      <div className="space-y-3 border-t border-border pt-3">
                        <p className="text-xs text-foreground/80">
                          Contenu modifiable uniquement en brouillon. Dès validation technique, le contenu devient immuable (nouvelle version requise).
                        </p>
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">Instructions</span>
                          <textarea
                            className="form-input w-full text-sm min-h-[90px]"
                            value={edition.instructions}
                            onChange={e => setEdition(x => ({ ...x, instructions: e.target.value }))}
                          />
                        </label>
                        <div className="grid gap-3 md:grid-cols-2">
                          <label className="block text-xs text-foreground">
                            <span className="block mb-1 font-medium">Méthodologie (une ligne : ordre | libellé | consigne)</span>
                            <textarea
                              className="form-input w-full text-sm min-h-[110px] font-mono"
                              value={edition.methodologie}
                              onChange={e => setEdition(x => ({ ...x, methodologie: e.target.value }))}
                            />
                          </label>
                          <label className="block text-xs text-foreground">
                            <span className="block mb-1 font-medium">Règles de décision (une ligne : condition =&gt; action)</span>
                            <textarea
                              className="form-input w-full text-sm min-h-[110px] font-mono"
                              value={edition.reglesDecision}
                              onChange={e => setEdition(x => ({ ...x, reglesDecision: e.target.value }))}
                            />
                          </label>
                          <label className="block text-xs text-foreground">
                            <span className="block mb-1 font-medium">Déclencheurs (un par ligne)</span>
                            <textarea
                              className="form-input w-full text-sm min-h-[90px]"
                              value={edition.declencheurs}
                              onChange={e => setEdition(x => ({ ...x, declencheurs: e.target.value }))}
                            />
                          </label>
                          <label className="block text-xs text-foreground">
                            <span className="block mb-1 font-medium">Références réglementaires (une par ligne)</span>
                            <textarea
                              className="form-input w-full text-sm min-h-[90px]"
                              value={edition.referencesReglementaires}
                              onChange={e => setEdition(x => ({ ...x, referencesReglementaires: e.target.value }))}
                            />
                          </label>
                        </div>
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">Format de restitution</span>
                          <textarea
                            className="form-input w-full text-sm min-h-[80px]"
                            value={edition.formatRestitution}
                            onChange={e => setEdition(x => ({ ...x, formatRestitution: e.target.value }))}
                          />
                        </label>
                        <label className="block text-xs text-foreground">
                          <span className="block mb-1 font-medium">
                            Documents méthodologiques (références seules — une ligne : kit | uuid | titre  OU  ref | référence | titre)
                          </span>
                          <textarea
                            className="form-input w-full text-sm min-h-[70px] font-mono"
                            value={edition.documentsMethodologiques}
                            onChange={e => setEdition(x => ({ ...x, documentsMethodologiques: e.target.value }))}
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!editionModifiee || enregistrement}
                            onClick={() => void enregistrerBrouillon()}
                            className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                          >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" /> Enregistrer le brouillon
                          </button>
                          <button
                            type="button"
                            disabled={!editionModifiee}
                            onClick={() => setEdition(editionInitiale)}
                            className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="border-t border-border pt-3 space-y-3">
                        <div className="grid gap-3 md:grid-cols-2 text-xs text-foreground">
                          <div>
                            <p className="font-medium mb-1">Instructions (lecture seule)</p>
                            <p className="whitespace-pre-wrap rounded-lg border border-border bg-muted/10 p-2">{versionCourante.instructions}</p>
                          </div>
                          <div>
                            <p className="font-medium mb-1">Méthodologie (lecture seule)</p>
                            <ol className="list-decimal pl-5 space-y-1 rounded-lg border border-border bg-muted/10 p-2">
                              {versionCourante.methodologie.map(e => (
                                <li key={e.ordre}><strong>{e.libelle}</strong> — {e.consigne}</li>
                              ))}
                            </ol>
                          </div>
                          <div>
                            <p className="font-medium mb-1">Déclencheurs</p>
                            <p className="rounded-lg border border-border bg-muted/10 p-2">
                              {versionCourante.declencheurs.join(', ') || '—'}
                            </p>
                            <p className="font-medium mt-2 mb-1">Références réglementaires</p>
                            <ul className="list-disc pl-5 rounded-lg border border-border bg-muted/10 p-2">
                              {versionCourante.referencesReglementaires.map((r, i) => <li key={i}>{r}</li>)}
                            </ul>
                          </div>
                          <div>
                            <p className="font-medium mb-1">Format de restitution</p>
                            <p className="whitespace-pre-wrap rounded-lg border border-border bg-muted/10 p-2">{versionCourante.formatRestitution}</p>
                            <p className="font-medium mt-2 mb-1">Documents méthodologiques (références)</p>
                            <ul className="list-disc pl-5 rounded-lg border border-border bg-muted/10 p-2">
                              {versionCourante.documentsMethodologiques.map((d, i) => (
                                <li key={i}>
                                  {d.type === 'kit_document'
                                    ? `Kit Inspecteur — ${d.titre || d.reference || d.documentId} (${d.documentId})`
                                    : `${d.titre ? `${d.titre} — ` : ''}${d.reference}`}
                                </li>
                              ))}
                              {versionCourante.documentsMethodologiques.length === 0 && <li>Aucun document référencé.</li>}
                            </ul>
                          </div>
                        </div>

                        <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-3">
                          <p className="text-xs text-foreground font-medium">
                            Revue métier et vérification des références (distinctes de la validation technique — non certifiantes)
                          </p>
                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="space-y-2">
                              <p className="text-xs text-foreground">
                                Revue méthodologique : <strong>{versionCourante.methodologieRevueStatut === 'validee'
                                  ? 'validée'
                                  : versionCourante.methodologieRevueStatut === 'rejetee' ? 'rejetée' : 'non revue'}</strong>
                                {versionCourante.methodologieValideeLe && ` (${formatDate(versionCourante.methodologieValideeLe)})`}
                              </p>
                              {versionCourante.methodologieRevueCommentaire && (
                                <p className="text-[11px] text-foreground/80">Commentaire : {versionCourante.methodologieRevueCommentaire}</p>
                              )}
                              <div className="flex flex-wrap items-end gap-2">
                                <select
                                  className="form-input text-xs"
                                  value={revueMethodo.decision}
                                  onChange={e => setRevueMethodo(r => ({ ...r, decision: e.target.value as DecisionRevueSkill }))}
                                >
                                  <option value="validee">Valider la revue méthodologique</option>
                                  <option value="rejetee">Rejeter</option>
                                  <option value="retiree">Retirer la revue</option>
                                </select>
                                <input
                                  className="form-input text-xs flex-1 min-w-[160px]"
                                  placeholder="Commentaire (optionnel)"
                                  value={revueMethodo.commentaire}
                                  onChange={e => setRevueMethodo(r => ({ ...r, commentaire: e.target.value }))}
                                />
                                <button
                                  type="button"
                                  disabled={enregistrement}
                                  onClick={() => void executerAction(detail.skill.id, {
                                    action: 'revue_methodologie',
                                    version: versionCourante.version,
                                    decision: revueMethodo.decision,
                                    commentaire: revueMethodo.commentaire,
                                  })}
                                  className="btn btn-secondary btn-sm"
                                >
                                  Enregistrer
                                </button>
                              </div>
                            </div>
                            <div className="space-y-2">
                              <p className="text-xs text-foreground">
                                Vérification des références : <strong>{versionCourante.referencesRevueStatut === 'validee'
                                  ? 'validée'
                                  : versionCourante.referencesRevueStatut === 'rejetee' ? 'rejetée' : 'non revue'}</strong>
                                {versionCourante.referencesVerifieesLe && ` (${formatDate(versionCourante.referencesVerifieesLe)})`}
                              </p>
                              {versionCourante.referencesRevueCommentaire && (
                                <p className="text-[11px] text-foreground/80">Commentaire : {versionCourante.referencesRevueCommentaire}</p>
                              )}
                              <div className="flex flex-wrap items-end gap-2">
                                <select
                                  className="form-input text-xs"
                                  value={revueRefs.decision}
                                  onChange={e => setRevueRefs(r => ({ ...r, decision: e.target.value as DecisionRevueSkill }))}
                                >
                                  <option value="validee">Valider la vérification des références</option>
                                  <option value="rejetee">Rejeter</option>
                                  <option value="retiree">Retirer la vérification</option>
                                </select>
                                <input
                                  className="form-input text-xs flex-1 min-w-[160px]"
                                  placeholder="Commentaire (optionnel)"
                                  value={revueRefs.commentaire}
                                  onChange={e => setRevueRefs(r => ({ ...r, commentaire: e.target.value }))}
                                />
                                <button
                                  type="button"
                                  disabled={enregistrement}
                                  onClick={() => void executerAction(detail.skill.id, {
                                    action: 'revue_references',
                                    version: versionCourante.version,
                                    decision: revueRefs.decision,
                                    commentaire: revueRefs.commentaire,
                                  })}
                                  className="btn btn-secondary btn-sm"
                                >
                                  Enregistrer
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {versionCourante && (
                <Card
                  icon={<Play className="w-4 h-4 text-brand" aria-hidden="true" />}
                  title={`Test mono-cas — version ${versionCourante.version}`}
                >
                  <div className="space-y-3">
                    <p className="text-xs text-foreground/80">
                      L’aperçu construit le prompt (sans appel LLM). L’exécution réelle passe par l’AI Gateway
                      et n’est possible que si <code>IA_SKILLS_ENABLED=true</code>. Aucun prompt ni réponse n’est écrit
                      dans les journaux techniques (seules les métadonnées Skill/version/empreinte le sont).
                    </p>
                    <label className="block text-xs text-foreground">
                      <span className="block mb-1 font-medium">Demande de test</span>
                      <textarea
                        className="form-input w-full text-sm min-h-[70px]"
                        value={requeteTest}
                        onChange={e => setRequeteTest(e.target.value)}
                        placeholder="Ex. : Analyse la conformité de l’aérodrome sur le balisage."
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={testEnCours}
                        onClick={() => void lancerTest(false)}
                        className="btn btn-secondary btn-sm inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Aperçu du prompt (sans LLM)
                      </button>
                      <button
                        type="button"
                        disabled={testEnCours || !flags.runtimeActives}
                        title={!flags.runtimeActives ? 'IA_SKILLS_ENABLED=false : aperçu uniquement' : undefined}
                        onClick={() => void lancerTest(true)}
                        className="btn btn-primary btn-sm inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" /> Exécuter via AI Gateway
                      </button>
                    </div>
                    {!flags.runtimeActives && (
                      <p className="text-[11px] text-foreground/70">
                        Exécution LLM désactivée (IA_SKILLS_ENABLED=false) : l’aperçu reste pleinement fonctionnel.
                      </p>
                    )}
                    {erreurTest ? <ErreurBloc erreur={erreurTest} /> : null}
                    {resultatTest && (
                      <div className="space-y-3 rounded-lg border border-border bg-muted/10 p-3 text-xs text-foreground">
                        <p>
                          Mode : <strong>{String(resultatTest.mode)}</strong>
                          {resultatTest.fournisseur ? ` · ${String(resultatTest.fournisseur)} / ${String(resultatTest.modele ?? '')}` : ''}
                        </p>
                        {Array.isArray(resultatTest.avertissements) && resultatTest.avertissements.length > 0 && (
                          <ul className="list-disc pl-5 text-foreground/80">
                            {(resultatTest.avertissements as unknown[]).map((a, i) => <li key={i}>{String(a)}</li>)}
                          </ul>
                        )}
                        {typeof resultatTest.reponse === 'string' && (
                          <div>
                            <p className="font-medium mb-1">Réponse du test</p>
                            <p className="whitespace-pre-wrap rounded border border-border bg-card p-2">{resultatTest.reponse}</p>
                          </div>
                        )}
                        {typeof resultatTest.prompt === 'string' && (
                          <div>
                            <p className="font-medium mb-1">Prompt système (aperçu)</p>
                            <pre className="whitespace-pre-wrap rounded border border-border bg-card p-2 max-h-[320px] overflow-auto text-[11px]">
                              {resultatTest.prompt}
                            </pre>
                          </div>
                        )}
                        {typeof resultatTest.blocSkill === 'string' && typeof resultatTest.prompt !== 'string' && (
                          <div>
                            <p className="font-medium mb-1">Bloc Skill injecté</p>
                            <pre className="whitespace-pre-wrap rounded border border-border bg-card p-2 max-h-[320px] overflow-auto text-[11px]">
                              {resultatTest.blocSkill}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              )}

              <Card
                icon={<History className="w-4 h-4 text-brand" aria-hidden="true" />}
                title="Historique et audit"
              >
                <div className="space-y-3">
                  {detail.utilisation && (
                    <p className="text-xs text-foreground/80">
                      Utilisation (500 derniers appels Gateway avec Skills) : {detail.utilisation.total} appel(s) —
                      runtime {detail.utilisation.runtime}, test admin {detail.utilisation.testAdmin}
                      {detail.utilisation.dernierUsage ? `, dernier usage ${formatDate(detail.utilisation.dernierUsage)}` : ''}.
                    </p>
                  )}
                  {detail.audit.length === 0 ? (
                    <p className="text-sm text-foreground/70">Aucune action auditée pour ce Skill.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-foreground">
                        <thead>
                          <tr className="text-left border-b border-border">
                            <th className="py-2 pr-3 font-medium">Date</th>
                            <th className="py-2 pr-3 font-medium">Action</th>
                            <th className="py-2 pr-3 font-medium">Version</th>
                            <th className="py-2 pr-3 font-medium">Acteur / rôle</th>
                            <th className="py-2 pr-3 font-medium">Métadonnées</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.audit.map(entree => (
                            <tr key={entree.id} className="border-b border-border/60">
                              <td className="py-2 pr-3 whitespace-nowrap">{formatDate(entree.createdAt)}</td>
                              <td className="py-2 pr-3">{entree.action}</td>
                              <td className="py-2 pr-3">{entree.version ?? '—'}</td>
                              <td className="py-2 pr-3">{entree.acteur ?? '—'} {entree.role ? `(${entree.role})` : ''}</td>
                              <td className="py-2 pr-3 font-mono text-[11px] break-all">
                                {entree.metadata ? JSON.stringify(entree.metadata) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Studio AERORISQ Skills : deux sous-vues indépendantes.
 *  - « Catalogue & méthode » : identité, versions, validations et test mono-cas ;
 *  - « Évaluation (L1-Éval) » : jeux de tests inspecteurs et scoring 5 critères.
 */
export default function SkillsStudioPanel() {
  const [vue, setVue] = useState<'catalogue' | 'evaluation'>('catalogue')
  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs" role="tablist" aria-label="Sous-vues AERORISQ Skills">
        <button
          type="button"
          role="tab"
          aria-selected={vue === 'catalogue'}
          onClick={() => setVue('catalogue')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
            vue === 'catalogue' ? 'bg-brand/10 text-foreground' : 'text-foreground/70 hover:bg-muted/20'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Catalogue &amp; méthode
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={vue === 'evaluation'}
          onClick={() => setVue('evaluation')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
            vue === 'evaluation' ? 'bg-brand/10 text-foreground' : 'text-foreground/70 hover:bg-muted/20'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" /> Évaluation (L1-Éval)
        </button>
      </div>
      {vue === 'catalogue' ? <SkillsCataloguePanel /> : <SkillsEvaluationPanel />}
    </div>
  )
}

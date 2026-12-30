// lib/services/checklistAuditService.ts
// Lot 4 — Persistance des décisions d'audit et application versionnée.
//
// Les décisions (accepter / ajuster / refuser) sont enregistrées dans la table
// `checklist_audit_propositions` quand elle existe, avec un repli local
// (localStorage) tant que la migration SQL n'est pas exécutée. L'application
// des propositions validées crée TOUJOURS une nouvelle version brouillon du
// template et archive l'ancienne : aucun écrasement silencieux, aucune
// publication automatique.

import type { ChecklistTemplate, DomaineChecklist } from '@/lib/store'
import { useAppStore } from '@/lib/store'
import { supabase } from '@/lib/supabase'
import {
  findChecklistTemplatesByTheme,
  importChecklistTemplate,
  listerDecisionsAuditChecklist,
  enregistrerPropositionsAuditChecklist,
  enregistrerDecisionAuditChecklist,
  marquerDecisionAuditAppliquee,
  type DecisionAuditChecklist,
  type StatutDecisionAudit,
} from '@/lib/datastore'
import {
  appliquerPropositionsChecklist,
  incrementerVersionTemplate,
  type PropositionAudit,
  type ResultatApplicationPropositions,
} from '@/lib/auditChecklistConformite'

const CLE_LOCAL_DECISIONS = 'checklist_audit_decisions_v1'

export type ModePersistanceAudit = 'serveur' | 'local'

export interface ResultatChargementDecisionsAudit {
  decisions: DecisionAuditChecklist[]
  mode: ModePersistanceAudit
  erreur?: string
}

export function cleDecisionAudit(propositionId: string, empreinte: string): string {
  return `${propositionId}|${empreinte}`
}

function lireDecisionsLocales(): DecisionAuditChecklist[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const brut = window.localStorage.getItem(CLE_LOCAL_DECISIONS)
    if (!brut) return []
    const parsed = JSON.parse(brut)
    return Array.isArray(parsed) ? parsed as DecisionAuditChecklist[] : []
  } catch {
    return []
  }
}

function ecrireDecisionsLocales(decisions: DecisionAuditChecklist[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(CLE_LOCAL_DECISIONS, JSON.stringify(decisions.slice(-1000)))
  } catch { /* stockage indisponible : on ignore */ }
}

function plusRecente(a: DecisionAuditChecklist, b: DecisionAuditChecklist): boolean {
  const da = Date.parse(String(a.updated_at || a.decide_le || a.applique_le || '')) || 0
  const db = Date.parse(String(b.updated_at || b.decide_le || b.applique_le || '')) || 0
  return da >= db
}

function decouperTemplateId(templateId: string): { type: string | null; code: string | null } {
  const i = templateId.indexOf('_')
  if (i <= 0) return { type: null, code: null }
  return { type: templateId.slice(0, i), code: templateId.slice(i + 1) }
}

async function getAuthUid(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getUser()
    return data?.user?.id ?? null
  } catch {
    return null
  }
}

function nomUtilisateurCourant(): string {
  try {
    const u = useAppStore.getState().user
    if (!u) return ''
    return `${u.prenom || ''} ${u.nom || ''}`.trim()
  } catch {
    return ''
  }
}

function rowDepuisProposition(
  proposition: PropositionAudit,
  dateReference: string | null,
): Record<string, unknown> {
  const { type, code } = decouperTemplateId(proposition.templateId)
  return {
    proposition_id: proposition.id,
    empreinte: proposition.empreinte,
    template_id: proposition.templateId,
    template_type: type,
    template_code: code,
    item_id: proposition.itemId || null,
    item_numero: proposition.itemNumero || null,
    champ: proposition.champ,
    avant: proposition.avant,
    apres: proposition.apres,
    type_proposition: proposition.type,
    type_constat: proposition.typeConstat,
    gravite: proposition.gravite,
    motif: proposition.motif,
    source: proposition.source || {},
    origine: proposition.origine || 'regle',
    statut: 'a_examiner',
    date_reference: dateReference || null,
  }
}

/**
 * Charge les décisions mémorisées (serveur + cache local). En cas de table
 * absente ou d'erreur réseau, le repli local prend le relais.
 */
export async function chargerDecisionsAudit(): Promise<ResultatChargementDecisionsAudit> {
  const locales = lireDecisionsLocales()
  const parCle = new Map<string, DecisionAuditChecklist>()
  for (const d of locales) {
    if (d && d.proposition_id && d.empreinte) {
      parCle.set(cleDecisionAudit(d.proposition_id, d.empreinte), d)
    }
  }
  try {
    const res = await listerDecisionsAuditChecklist()
    if (res.error === 'TABLE_ABSENTE') {
      return { decisions: [...parCle.values()], mode: 'local' }
    }
    if (res.error) {
      return { decisions: [...parCle.values()], mode: 'local', erreur: res.error }
    }
    for (const d of res.data || []) {
      if (!d || !d.proposition_id || !d.empreinte) continue
      const cle = cleDecisionAudit(d.proposition_id, d.empreinte)
      const existante = parCle.get(cle)
      if (!existante || plusRecente(d, existante)) parCle.set(cle, d)
    }
    // Le cache local reflète la vérité serveur pour les décisions connues.
    ecrireDecisionsLocales([...parCle.values()])
    return { decisions: [...parCle.values()], mode: 'serveur' }
  } catch (e) {
    return {
      decisions: [...parCle.values()],
      mode: 'local',
      erreur: (e as Error).message || 'Erreur',
    }
  }
}

/**
 * Enregistre les propositions issues de l'audit (sans écraser une décision
 * existante : upsert ignoreDuplicates). Sans effet en mode local.
 */
export async function enregistrerPropositionsAudit(
  propositions: PropositionAudit[],
  dateReference: string,
  mode: ModePersistanceAudit,
): Promise<void> {
  if (mode !== 'serveur' || !propositions || propositions.length === 0) return
  const rows = propositions.map(p => rowDepuisProposition(p, dateReference))
  try {
    await enregistrerPropositionsAuditChecklist(rows)
  } catch { /* la persistance des propositions est best-effort */ }
}

export interface EnregistrerDecisionAuditParams {
  proposition: PropositionAudit
  statut: Exclude<StatutDecisionAudit, 'a_examiner' | 'appliquee' | 'obsolete'>
  /** Valeur finale saisie par l'inspecteur en cas d'ajustement. */
  apresAjuste?: string
  motifDecision?: string
  dateReference?: string
  mode?: ModePersistanceAudit
}

export interface ResultatDecisionAudit {
  ok: boolean
  decision: DecisionAuditChecklist
  mode: ModePersistanceAudit
  erreur?: string
}

/**
 * Mémorise une décision (acceptee / ajustee / refusee) : toujours en local
 * immédiatement, puis en base si la table est disponible.
 */
export async function enregistrerDecisionAudit(
  params: EnregistrerDecisionAuditParams,
): Promise<ResultatDecisionAudit> {
  const { proposition, statut } = params
  const maintenant = new Date().toISOString()
  const decidePar = await getAuthUid()
  const decideParNom = nomUtilisateurCourant()
  const apresAjuste = statut === 'ajustee' ? (params.apresAjuste ?? proposition.apres) : null

  const locales = lireDecisionsLocales()
  const cle = cleDecisionAudit(proposition.id, proposition.empreinte)
  const existante = locales.find(d => d && cleDecisionAudit(d.proposition_id, d.empreinte) === cle)
  const decision: DecisionAuditChecklist = {
    ...(existante || {}),
    ...rowDepuisProposition(proposition, params.dateReference || null),
    statut,
    apres_ajuste: apresAjuste,
    motif_decision: (params.motifDecision || '').trim() || null,
    decide_par: decidePar || existante?.decide_par || null,
    decide_par_nom: decideParNom || existante?.decide_par_nom || null,
    decide_le: maintenant,
    updated_at: maintenant,
    created_at: existante?.created_at || maintenant,
  } as DecisionAuditChecklist
  const autres = locales.filter(d => !d || cleDecisionAudit(d.proposition_id, d.empreinte) !== cle)
  ecrireDecisionsLocales([...autres, decision])

  let mode: ModePersistanceAudit = params.mode || 'serveur'
  let erreur: string | undefined
  if (mode === 'serveur') {
    try {
      const res = await enregistrerDecisionAuditChecklist(decision)
      if (res.error === 'TABLE_ABSENTE') {
        mode = 'local'
      } else if (res.error) {
        erreur = res.error
        mode = 'local'
      } else if (res.data) {
        decision.id = res.data.id
        decision.created_at = res.data.created_at || decision.created_at
        const maj = lireDecisionsLocales()
        const idx = maj.findIndex(d => d && cleDecisionAudit(d.proposition_id, d.empreinte) === cle)
        if (idx >= 0) maj[idx] = decision
        ecrireDecisionsLocales(maj)
      }
    } catch (e) {
      mode = 'local'
      erreur = (e as Error).message || 'Erreur'
    }
  }

  return { ok: true, decision, mode, ...(erreur ? { erreur } : {}) }
}

export interface ModificationValideeAudit {
  proposition: PropositionAudit
  /** Valeur finale (acceptée telle quelle ou ajustée par l'inspecteur). */
  apresEffectif?: string
  statutDecision?: 'acceptee' | 'ajustee'
}

export interface ResultatApplicationAudit {
  ok: boolean
  error?: string
  templateId?: string
  version?: string
  versionPrecedente?: string
  hierarchy?: DomaineChecklist[]
  appliquees?: number
  ignorees?: ResultatApplicationPropositions['ignorees']
  template?: ChecklistTemplate | null
  mode?: ModePersistanceAudit
}

async function marquerDecisionsAppliquees(
  modifications: ModificationValideeAudit[],
  version: string,
  appliquePar: string,
  dateReference?: string,
  mode: ModePersistanceAudit = 'serveur',
): Promise<ModePersistanceAudit> {
  const maintenant = new Date().toISOString()
  const locales = lireDecisionsLocales()
  const parCle = new Map<string, DecisionAuditChecklist>()
  for (const d of locales) {
    if (d && d.proposition_id && d.empreinte) parCle.set(cleDecisionAudit(d.proposition_id, d.empreinte), d)
  }
  for (const mod of modifications) {
    const p = mod.proposition
    const cle = cleDecisionAudit(p.id, p.empreinte)
    const existante = parCle.get(cle)
    const baseDecision = (existante || rowDepuisProposition(p, dateReference || null)) as unknown as DecisionAuditChecklist
    parCle.set(cle, {
      ...baseDecision,
      statut: 'appliquee',
      apres_ajuste: mod.statutDecision === 'ajustee' ? (mod.apresEffectif ?? p.apres) : (existante?.apres_ajuste ?? null),
      version_template_appliquee: version,
      applique_par: appliquePar || null,
      applique_le: maintenant,
      updated_at: maintenant,
    } as DecisionAuditChecklist)
  }
  ecrireDecisionsLocales([...parCle.values()])

  let modeEffectif = mode
  if (mode === 'serveur') {
    for (const mod of modifications) {
      const p = mod.proposition
      try {
        const res = await marquerDecisionAuditAppliquee(p.id, p.empreinte, version, appliquePar || null)
        if (res.error === 'TABLE_ABSENTE' || res.error) {
          if (res.error === 'TABLE_ABSENTE') modeEffectif = 'local'
        }
      } catch { /* best-effort : le local reste à jour */ }
    }
  }
  return modeEffectif
}

/**
 * Applique les propositions validées d'un template :
 *   - copie la hiérarchie du template actif en base ;
 *   - applique uniquement les champs ciblés (échec propre si divergence) ;
 *   - crée une NOUVELLE VERSION en brouillon et archive l'ancienne ;
 *   - trace la décision et marque les propositions « appliquee ».
 */
export async function appliquerPropositionsAcceptees(params: {
  templateId: string
  modifications: ModificationValideeAudit[]
  dateReference: string
  mode?: ModePersistanceAudit
}): Promise<ResultatApplicationAudit> {
  const { templateId, modifications, dateReference } = params
  if (!modifications || modifications.length === 0) {
    return { ok: false, error: 'Aucune modification validée à appliquer.' }
  }
  const { type, code } = decouperTemplateId(templateId)
  if (!type || !code) {
    return { ok: false, error: `Identifiant de template invalide : ${templateId}` }
  }
  try {
    const versions = await findChecklistTemplatesByTheme(type, code)
    if (versions.error) {
      return { ok: false, error: `Lecture du template impossible : ${versions.error}` }
    }
    const active = (versions.data || []).find(t => t.actif)
    if (!active) {
      return {
        ok: false,
        error: `Template actif introuvable en base pour ${templateId}. Vérifiez qu'il est bien persisté dans le Kit.`,
      }
    }

    const resultatApplication = appliquerPropositionsChecklist(
      Array.isArray(active.hierarchie) ? active.hierarchie : [],
      modifications.map(mod => ({
        propositionId: mod.proposition.id,
        empreinte: mod.proposition.empreinte,
        templateId: mod.proposition.templateId,
        itemId: mod.proposition.itemId,
        champ: mod.proposition.champ,
        avant: mod.proposition.avant,
        apres: mod.apresEffectif ?? mod.proposition.apres,
        type: mod.proposition.type,
        source: mod.proposition.source,
      })),
    )

    if (resultatApplication.ignorees.length > 0) {
      return {
        ok: false,
        error: `${resultatApplication.ignorees.length} modification(s) ne s'appliquent plus (template modifié depuis l'audit ou cible introuvable). Relancez l'audit avant d'appliquer.`,
        ignorees: resultatApplication.ignorees,
      }
    }
    if (resultatApplication.appliquees === 0) {
      return { ok: false, error: 'Aucune modification effective à appliquer.' }
    }

    const versionPrecedente = active.version || ''
    const nouvelleVersion = incrementerVersionTemplate(versionPrecedente)
    const maintenant = new Date().toISOString()
    const auteurId = await getAuthUid()
    const auteurNom = nomUtilisateurCourant()
    const metaExistante = (active.metadonnees && typeof active.metadonnees === 'object')
      ? { ...(active.metadonnees as Record<string, unknown>) }
      : {}

    const trace = {
      date_reference: dateReference,
      applique_le: maintenant,
      applique_par: auteurNom || null,
      version_precedente: versionPrecedente,
      propositions: modifications.map(mod => ({
        proposition_id: mod.proposition.id,
        empreinte: mod.proposition.empreinte,
        item_id: mod.proposition.itemId,
        item_numero: mod.proposition.itemNumero,
        champ: mod.proposition.champ,
        type: mod.proposition.type,
        gravite: mod.proposition.gravite,
        statut_decision: mod.statutDecision || 'acceptee',
        avant: mod.proposition.avant,
        apres: mod.apresEffectif ?? mod.proposition.apres,
        source: mod.proposition.source,
      })),
    }
    const metadonnees = {
      ...metaExistante,
      ...(auteurNom ? { updated_by_name: auteurNom } : {}),
      audit_conformite: trace,
    }

    const payloadBrut: Record<string, unknown> = {
      type: active.type,
      code: active.code,
      nom: active.nom,
      version: nouvelleVersion,
      portee: Array.isArray(active.portee) ? active.portee : [],
      type_entite_cible: active.type_entite_cible || 'tous',
      sous_type_entite: active.sous_type_entite,
      categorie: active.categorie,
      regime: active.regime,
      nature: active.nature || 'checklist',
      etat: 'brouillon',
      hierarchie: resultatApplication.hierarchie,
      description: active.description,
      source_fichier: active.source_fichier,
      edition_date: active.edition_date,
      metadonnees,
      actif: true,
      created_by: auteurId,
      updated_by: auteurId,
    }
    for (const k of Object.keys(payloadBrut)) {
      if (payloadBrut[k] === undefined) delete payloadBrut[k]
    }

    const insertion = await importChecklistTemplate(
      payloadBrut as unknown as Parameters<typeof importChecklistTemplate>[0],
      { archivePrevious: true },
    )
    if (insertion.error) {
      return { ok: false, error: insertion.error }
    }
    if (!insertion.data) {
      return { ok: false, error: "La nouvelle version n'a pas pu être créée." }
    }

    const modeEffectif = await marquerDecisionsAppliquees(
      modifications,
      nouvelleVersion,
      auteurNom,
      dateReference,
      params.mode || 'serveur',
    )

    return {
      ok: true,
      templateId,
      version: nouvelleVersion,
      versionPrecedente,
      hierarchy: resultatApplication.hierarchie,
      appliquees: resultatApplication.appliquees,
      template: insertion.data,
      mode: modeEffectif,
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message || 'Erreur lors de l’application' }
  }
}

/** Met à jour le store local après création d'une nouvelle version brouillon. */
export function synchroniserTemplateApresApplication(templateId: string, hierarchy: DomaineChecklist[]): void {
  try {
    useAppStore.getState().setMasterChecklist(templateId, hierarchy)
  } catch { /* store non initialisé (tests) */ }
}

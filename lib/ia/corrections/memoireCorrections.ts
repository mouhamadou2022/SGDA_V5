// lib/ia/corrections/memoireCorrections.ts
// Mémoire contrôlée des corrections utilisateurs (serveur uniquement).
// Une correction = question + réponse IA initiale + réponse corrigée.
// Seules les corrections au statut « validee » sont injectées en few-shot
// ciblé dans les prompts du Copilote / de l'orchestrateur.

import { createHash } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { retirerDiacritiques } from '@/lib/domaines'
import { ROLES_IA_CORRECTIONS } from '@/lib/ia/roles'
import {
  desactiverCasEvaluationCorrection,
  synchroniserCorrectionVersEvaluation,
} from '@/lib/ia/corrections/evalCorrections'

export type StatutCorrectionIa = 'en_attente' | 'validee' | 'rejetee'

export interface CorrectionIa {
  id: string
  module: string
  agent_id: string
  intention: string | null
  aerodrome_id: string | null
  question: string
  reponse_ia: string
  correction: string
  contexte: Record<string, unknown>
  statut: StatutCorrectionIa
  texte_hash: string
  cree_par: string | null
  role_createur: string | null
  valide_par: string | null
  valide_le: string | null
  motif_rejet: string | null
  created_at: string
  updated_at: string
}

export class ErreurCorrectionIa extends Error {
  readonly code: string
  readonly status: number
  readonly details?: unknown
  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message)
    this.name = 'ErreurCorrectionIa'
    this.code = code
    this.status = status
    this.details = details
  }
}

export interface ActeurCorrectionIa {
  userId: string | null
  role: string | null
}

export interface EntreeCorrectionIa {
  question: string
  reponseIa: string
  correction: string
  module?: string
  agentId?: string
  intention?: string | null
  aerodromeId?: string | null
  contexte?: Record<string, unknown>
}

const ROLES_CORRECTION: readonly string[] = ROLES_IA_CORRECTIONS

/** Module de mémoire par défaut selon l'agent émetteur (Copilote ou autre). */
export function moduleCorrectionsParDefaut(agentId?: string | null, module?: string | null): string {
  if (module && module.trim()) return module.trim().slice(0, 80)
  if (!agentId || agentId === 'copilote') return 'agent-copilote'
  return `agent-${agentId}`.slice(0, 80)
}
const MAX_QUESTION = 4000
const MAX_REPONSE = 8000
const MAX_CORRECTION = 4000

function estTableCorrectionsAbsente(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string }
  return e.code === '42P01'
    || /(ia_corrections|ia_corrections_audit|relation .* does not exist)/i.test(e.message || '')
}

function verifierErreurDb(error: unknown, contexte: string): never {
  if (estTableCorrectionsAbsente(error)) {
    throw new ErreurCorrectionIa(
      'CORRECTIONS_DB_ABSENTE',
      503,
      'Table des corrections IA absente : appliquez supabase/sql/22_aerorisq_corrections.sql.',
    )
  }
  console.error(`[corrections-ia] ${contexte}`, error instanceof Error ? error.message.slice(0, 160) : 'erreur')
  throw new ErreurCorrectionIa('ERREUR_CORRECTIONS', 500, 'Opération sur les corrections IA impossible.')
}

function texteNettoye(valeur: unknown, max: number): string {
  return String(valeur ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
}

export function normaliserPourHash(valeur: string): string {
  return retirerDiacritiques(String(valeur ?? '').toLowerCase())
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function hacherCorrectionIa(module: string, agentId: string, question: string): string {
  return createHash('sha256')
    .update(`${module}|${agentId}|${normaliserPourHash(question)}`)
    .digest('hex')
}

export function validerEntreeCorrection(entree: EntreeCorrectionIa): {
  question: string
  reponseIa: string
  correction: string
  module: string
  agentId: string
  intention: string | null
  aerodromeId: string | null
  contexte: Record<string, unknown>
} {
  const question = texteNettoye(entree.question, MAX_QUESTION)
  const reponseIa = texteNettoye(entree.reponseIa, MAX_REPONSE)
  const correction = texteNettoye(entree.correction, MAX_CORRECTION)
  const erreurs: string[] = []
  if (question.length < 5) erreurs.push('La question d’origine est requise (5 caractères minimum).')
  if (reponseIa.length < 3) erreurs.push('La réponse IA d’origine est requise.')
  if (correction.length < 5) erreurs.push('La correction attendue est requise (5 caractères minimum).')
  if (erreurs.length > 0) {
    throw new ErreurCorrectionIa('VALIDATION_ECHOUEE', 422, 'Correction invalide.', erreurs)
  }
  const module = (entree.module || 'agent-copilote').trim().slice(0, 80) || 'agent-copilote'
  const agentId = (entree.agentId || 'copilote').trim().slice(0, 80) || 'copilote'
  const intention = entree.intention ? entree.intention.trim().slice(0, 60) : null
  const aerodromeId = entree.aerodromeId ? entree.aerodromeId.trim().slice(0, 120) : null
  const contexte = entree.contexte && typeof entree.contexte === 'object' && !Array.isArray(entree.contexte)
    ? entree.contexte as Record<string, unknown>
    : {}
  return { question, reponseIa, correction, module, agentId, intention, aerodromeId, contexte }
}

async function journaliserAuditCorrection(
  admin: SupabaseClient,
  entree: {
    correctionId: string | null
    action: 'creation' | 'validation' | 'rejet' | 'suppression' | 'reouverture'
    acteur: ActeurCorrectionIa
    metadata?: Record<string, unknown> | null
  },
): Promise<void> {
  try {
    await admin.from('ia_corrections_audit').insert({
      correction_id: entree.correctionId,
      action: entree.action,
      acteur: entree.acteur.userId,
      role: entree.acteur.role,
      metadata: entree.metadata ?? null,
    })
  } catch { /* audit best-effort */ }
}

export async function enregistrerCorrectionIa(
  admin: SupabaseClient,
  acteur: ActeurCorrectionIa,
  entree: EntreeCorrectionIa,
): Promise<CorrectionIa> {
  if (!acteur.role || !ROLES_CORRECTION.includes(acteur.role)) {
    throw new ErreurCorrectionIa(
      'ROLE_NON_AUTORISE',
      403,
      'Seuls les inspecteurs et administrateurs peuvent corriger les réponses IA.',
    )
  }
  const propre = validerEntreeCorrection(entree)
  const now = new Date().toISOString()
  const texteHash = hacherCorrectionIa(propre.module, propre.agentId, propre.question)
  const row = {
    module: propre.module,
    agent_id: propre.agentId,
    intention: propre.intention,
    aerodrome_id: propre.aerodromeId,
    question: propre.question,
    reponse_ia: propre.reponseIa,
    correction: propre.correction,
    contexte: propre.contexte,
    // Les rôles admin/inspector sont des rôles de confiance ANACIM :
    // la correction est active immédiatement, réversible par un admin.
    statut: 'validee' as const,
    texte_hash: texteHash,
    cree_par: acteur.userId,
    role_createur: acteur.role,
    valide_par: acteur.userId,
    valide_le: now,
    motif_rejet: null,
    updated_at: now,
  }
  const { data, error } = await admin
    .from('ia_corrections')
    .upsert(row, { onConflict: 'module,texte_hash' })
    .select('*')
    .single()
  if (error) verifierErreurDb(error, 'enregistrement correction IA')
  const correction = data as unknown as CorrectionIa
  await journaliserAuditCorrection(admin, {
    correctionId: correction?.id ?? null,
    action: 'creation',
    acteur,
    metadata: { module: propre.module, agent_id: propre.agentId, texte_hash: texteHash },
  })
  // Cas de non-régression : transformer la correction validée en cas d'évaluation.
  if (correction) {
    await synchroniserCorrectionVersEvaluation(admin, correction, { userId: acteur.userId })
  }
  return correction
}

export async function listerCorrectionsIaAdmin(
  admin: SupabaseClient,
  filtres: { statut?: StatutCorrectionIa | 'toutes' } = {},
): Promise<{
  corrections: CorrectionIa[]
  total: number
  en_attente: number
  validees: number
  rejetees: number
}> {
  const { data, error } = await admin
    .from('ia_corrections')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(300)
  if (error) verifierErreurDb(error, 'liste corrections IA')
  const toutes = (Array.isArray(data) ? data : []) as unknown as CorrectionIa[]
  const statut = filtres.statut ?? 'toutes'
  const corrections = statut === 'toutes' ? toutes : toutes.filter(c => c.statut === statut)
  return {
    corrections,
    total: toutes.length,
    en_attente: toutes.filter(c => c.statut === 'en_attente').length,
    validees: toutes.filter(c => c.statut === 'validee').length,
    rejetees: toutes.filter(c => c.statut === 'rejetee').length,
  }
}

export async function basculerCorrectionIaAdmin(
  admin: SupabaseClient,
  acteur: ActeurCorrectionIa,
  entree: { id: string; action: 'valider' | 'rejeter' | 'supprimer' | 'reouvrir'; motif?: string },
): Promise<void> {
  if (!entree.id) throw new ErreurCorrectionIa('VALIDATION_ECHOUEE', 422, 'Identifiant de correction requis.')
  const now = new Date().toISOString()
  const { data: existante } = await admin
    .from('ia_corrections')
    .select('*')
    .eq('id', entree.id)
    .maybeSingle()
  const correctionExistante = (existante as unknown as CorrectionIa | null) ?? null
  if (entree.action === 'supprimer') {
    const { error } = await admin.from('ia_corrections').delete().eq('id', entree.id)
    if (error) verifierErreurDb(error, 'suppression correction IA')
    if (correctionExistante) {
      await desactiverCasEvaluationCorrection(admin, correctionExistante.question)
    }
    await journaliserAuditCorrection(admin, {
      correctionId: entree.id,
      action: 'suppression',
      acteur,
    })
    return
  }
  const patch = entree.action === 'valider'
    ? { statut: 'validee', valide_par: acteur.userId, valide_le: now, motif_rejet: null, updated_at: now }
    : entree.action === 'rejeter'
      ? { statut: 'rejetee', valide_par: acteur.userId, valide_le: now, motif_rejet: (entree.motif || 'Rejetée par admin').trim().slice(0, 500), updated_at: now }
      : { statut: 'en_attente', valide_par: null, valide_le: null, motif_rejet: null, updated_at: now }
  const { error } = await admin.from('ia_corrections').update(patch).eq('id', entree.id)
  if (error) verifierErreurDb(error, 'mise à jour correction IA')
  await journaliserAuditCorrection(admin, {
    correctionId: entree.id,
    action: entree.action === 'valider' ? 'validation' : entree.action === 'rejeter' ? 'rejet' : 'reouverture',
    acteur,
    metadata: entree.motif ? { motif: entree.motif.slice(0, 500) } : null,
  })
  if (correctionExistante) {
    if (entree.action === 'valider') {
      await synchroniserCorrectionVersEvaluation(
        admin,
        { ...correctionExistante, statut: 'validee' },
        { userId: acteur.userId },
      )
    } else if (entree.action === 'rejeter') {
      await desactiverCasEvaluationCorrection(admin, correctionExistante.question)
    }
  }
}

async function chargerCorrectionsValidees(
  admin: SupabaseClient,
  options: { module?: string; agentId?: string } = {},
): Promise<CorrectionIa[]> {
  try {
    let requete = admin
      .from('ia_corrections')
      .select('id, module, agent_id, intention, aerodrome_id, question, reponse_ia, correction, contexte, statut, updated_at')
      .eq('statut', 'validee')
      .order('updated_at', { ascending: false })
      .limit(120)
    if (options.module) requete = requete.eq('module', options.module)
    if (options.agentId) requete = requete.eq('agent_id', options.agentId)
    const { data, error } = await requete
    if (error) return []
    return (Array.isArray(data) ? data : []) as unknown as CorrectionIa[]
  } catch {
    return []
  }
}

function motsCles(texte: string): string[] {
  return normaliserPourHash(texte)
    .split(' ')
    .filter(m => m.length >= 4)
}

export function selectionnerCorrectionsPertinentes(
  corrections: CorrectionIa[],
  params: { question: string; intention?: string | null; aerodromeId?: string | null },
  max = 3,
): CorrectionIa[] {
  const qNorm = normaliserPourHash(params.question)
  if (!qNorm) return []
  const tokens = motsCles(params.question)
  const scores = corrections.map(c => {
    const questionC = normaliserPourHash(c.question)
    let score = 0
    if (questionC === qNorm) score += 20
    for (const token of tokens) {
      if (questionC.includes(token)) score += 3
      if ((c.correction || '').toLowerCase().includes(token)) score += 0.5
    }
    if (params.intention && c.intention && c.intention === params.intention) score += 2
    if (params.aerodromeId && c.aerodrome_id && c.aerodrome_id === params.aerodromeId) score += 2
    return { c, score }
  })
  return scores
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score || String(b.c.updated_at).localeCompare(String(a.c.updated_at)))
    .slice(0, max)
    .map(s => s.c)
}

export function formaterBlocCorrections(corrections: CorrectionIa[]): string {
  if (corrections.length === 0) return ''
  const lignes = corrections.map((c, i) => [
    `Correction ${i + 1} :`,
    `- Question : ${texteNettoye(c.question, 500)}`,
    `- Réponse initiale à ne pas reproduire : ${texteNettoye(c.reponse_ia, 700)}`,
    `- Réponse corrigée à privilégier : ${texteNettoye(c.correction, 900)}`,
  ].join('\n'))
  return [
    '[MÉMOIRE DE CORRECTIONS VALIDÉES]',
    'Corrections apportées par des inspecteurs/administrateurs ANACIM et validées.',
    'Applique-les en priorité lorsque la question est similaire ; ne les utilise jamais pour inventer une donnée absente du contexte actuel.',
    ...lignes,
    '[FIN MÉMOIRE DE CORRECTIONS]',
  ].join('\n')
}

export async function chargerMemoireCorrections(
  admin: SupabaseClient | null | undefined,
  params: {
    question: string
    module?: string
    agentId?: string
    intention?: string | null
    aerodromeId?: string | null
  },
): Promise<{ bloc: string; ids: string[] }> {
  if (!admin) return { bloc: '', ids: [] }
  const corrections = await chargerCorrectionsValidees(admin, {
    module: params.module,
    agentId: params.agentId,
  })
  const retenues = selectionnerCorrectionsPertinentes(corrections, params)
  return { bloc: formaterBlocCorrections(retenues), ids: retenues.map(c => c.id) }
}

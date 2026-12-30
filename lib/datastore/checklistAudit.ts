// lib/datastore/checklistAudit.ts — Propositions et décisions d'audit des
// checklists (Lot 4, table `checklist_audit_propositions`).
// Repli explicite si la migration SQL n'est pas exécutée (code TABLE_ABSENTE).

import { supabase } from '../supabase'
import { DatastoreResult } from './_shared'

export type StatutDecisionAudit =
  | 'a_examiner'
  | 'acceptee'
  | 'ajustee'
  | 'refusee'
  | 'appliquee'
  | 'obsolete'

export interface DecisionAuditChecklist {
  id?: string
  proposition_id: string
  empreinte: string
  template_id: string
  template_type?: string | null
  template_code?: string | null
  item_id?: string | null
  item_numero?: string | null
  champ: string
  avant?: string | null
  apres?: string | null
  apres_ajuste?: string | null
  type_proposition: string
  type_constat?: string | null
  gravite: string
  motif?: string | null
  source?: Record<string, unknown> | null
  origine?: string | null
  statut: StatutDecisionAudit
  date_reference?: string | null
  motif_decision?: string | null
  decide_par?: string | null
  decide_par_nom?: string | null
  decide_le?: string | null
  version_template_appliquee?: string | null
  applique_par?: string | null
  applique_le?: string | null
  created_at?: string
  updated_at?: string
}

function estTableAbsente(message: string | undefined): boolean {
  if (!message) return false
  return /checklist_audit_propositions/i.test(message)
    || /42P01/i.test(message)
    || /PGRST205/i.test(message)
    || /Could not find the table/i.test(message)
}

function erreurLisible(error: { message?: string } | null): string | null {
  if (!error) return null
  return estTableAbsente(error.message) ? 'TABLE_ABSENTE' : (error.message || 'Erreur')
}

export async function listerDecisionsAuditChecklist(): Promise<DatastoreResult<DecisionAuditChecklist[]>> {
  try {
    const { data, error } = await supabase
      .from('checklist_audit_propositions')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(2000)
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: (Array.isArray(data) ? data : []) as unknown as DecisionAuditChecklist[], error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function enregistrerPropositionsAuditChecklist(
  rows: Array<Record<string, unknown>>,
): Promise<DatastoreResult<null>> {
  if (!rows || rows.length === 0) return { data: null, error: null }
  try {
    const { error } = await supabase
      .from('checklist_audit_propositions')
      .upsert(rows, { onConflict: 'proposition_id,empreinte', ignoreDuplicates: true })
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: null, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function enregistrerDecisionAuditChecklist(
  payload: Partial<DecisionAuditChecklist> & {
    proposition_id: string
    empreinte: string
    template_id: string
    champ: string
    type_proposition: string
    statut: StatutDecisionAudit
  },
): Promise<DatastoreResult<DecisionAuditChecklist>> {
  try {
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('checklist_audit_propositions')
      .upsert({ ...payload, updated_at: now }, { onConflict: 'proposition_id,empreinte' })
      .select('*')
      .single()
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: data as DecisionAuditChecklist, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function marquerDecisionAuditAppliquee(
  propositionId: string,
  empreinte: string,
  versionTemplate: string,
  appliquePar?: string | null,
): Promise<DatastoreResult<DecisionAuditChecklist>> {
  if (!propositionId || !empreinte) return { data: null, error: 'Paramètres manquants' }
  try {
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('checklist_audit_propositions')
      .update({
        statut: 'appliquee',
        version_template_appliquee: versionTemplate,
        applique_par: appliquePar ?? null,
        applique_le: now,
        updated_at: now,
      })
      .eq('proposition_id', propositionId)
      .eq('empreinte', empreinte)
      .select('*')
      .maybeSingle()
    if (error) return { data: null, error: erreurLisible(error) }
    return { data: data as DecisionAuditChecklist | null, error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

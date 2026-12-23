// lib/usoap/evaluations/service.ts
// Évaluations internes AERORISQ par PQ (cycle × édition). Elles sont
// strictement séparées des résultats officiels OACI et validées par un humain.

import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { recalculerEtStockerEi } from '@/lib/usoap/ei/service'
import { evaluerAlertes } from '@/lib/usoap/alertes/service'
import { STATUTS_INTERNES, type StatutInterne } from '@/lib/usoap/constantes'
import { ErreurUsoap, type ActeurUsoap, type CycleUsoap, type EvaluationUsoap } from '@/lib/usoap/types'

async function chargerCycle(client: SupabaseClient, cycleId: string): Promise<CycleUsoap> {
  const { data } = await client.from('usoap_cycles').select('*').eq('id', cycleId).maybeSingle()
  if (!data) throw new ErreurUsoap('Cycle USOAP introuvable.', 404, 'CYCLE_INTROUVABLE')
  return data as CycleUsoap
}

async function insererHistorique(
  client: SupabaseClient,
  evaluation: Record<string, any>,
  action: string,
  acteur: ActeurUsoap,
  commentaire?: string | null,
) {
  await client.from('usoap_evaluation_historique').insert({
    evaluation_id: evaluation.id,
    version: evaluation.version,
    statut_interne: evaluation.statut_interne,
    justification: evaluation.justification,
    synthese: evaluation.synthese,
    etat_cycle_vie: evaluation.etat_cycle_vie,
    a_reviser: evaluation.a_reviser,
    motif_a_reviser: evaluation.motif_a_reviser,
    acteur_id: acteur.userId,
    acteur_role: acteur.role,
    action,
    commentaire: commentaire || null,
  })
}

export async function listerEvaluations(
  client: SupabaseClient,
  params: { cycleId: string; editionId?: string | null; etat?: string | null },
) {
  const cycle = await chargerCycle(client, params.cycleId)
  const editionId = params.editionId || cycle.edition_id
  let requete = client
    .from('usoap_evaluations')
    .select('*')
    .eq('cycle_id', params.cycleId)
    .eq('edition_id', editionId)
    .order('updated_at', { ascending: false })
  if (params.etat) requete = requete.eq('etat_cycle_vie', params.etat)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des évaluations impossible : ${error.message}`, 500)
  return data ?? []
}

export async function soumettreEvaluation(
  client: SupabaseClient,
  params: {
    cycleId: string
    pqId: string
    statutInterne: StatutInterne | string
    justification?: string | null
    synthese?: string | null
    acteur: ActeurUsoap
  },
) {
  if (!(STATUTS_INTERNES as readonly string[]).includes(params.statutInterne)) {
    throw new ErreurUsoap('Statut interne invalide.', 400, 'STATUT_INVALIDE')
  }
  if (params.statutInterne === 'na' && !String(params.justification || '').trim()) {
    throw new ErreurUsoap('Le statut N/A exige une justification.', 400, 'JUSTIFICATION_REQUISE')
  }
  const cycle = await chargerCycle(client, params.cycleId)
  const { data: version } = await client
    .from('usoap_pq_versions')
    .select('id, ec_code')
    .eq('edition_id', cycle.edition_id)
    .eq('pq_id', params.pqId)
    .maybeSingle()
  if (!version) throw new ErreurUsoap('PQ introuvable dans l\'édition du cycle.', 404, 'PQ_INTROUVABLE')

  const { data: existante } = await client
    .from('usoap_evaluations')
    .select('*')
    .eq('cycle_id', params.cycleId)
    .eq('pq_id', params.pqId)
    .eq('edition_id', cycle.edition_id)
    .maybeSingle()

  let evaluation: EvaluationUsoap
  if (existante) {
    const { data, error } = await client
      .from('usoap_evaluations')
      .update({
        statut_interne: params.statutInterne,
        justification: params.justification || null,
        synthese: params.synthese || null,
        source_decision: 'humain',
        etat_cycle_vie: 'en_attente_validation',
        a_reviser: false,
        motif_a_reviser: null,
        propose_par: params.acteur.userId,
        propose_le: new Date().toISOString(),
        version: Number(existante.version || 1) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existante.id)
      .select('*')
      .single()
    if (error || !data) throw new ErreurUsoap(`Soumission de l'évaluation impossible : ${error?.message}`, 500)
    evaluation = data as EvaluationUsoap
    await insererHistorique(client, evaluation, 'soumission', params.acteur, params.acteur.role)
  } else {
    const { data, error } = await client
      .from('usoap_evaluations')
      .insert({
        cycle_id: params.cycleId,
        pq_id: params.pqId,
        edition_id: cycle.edition_id,
        statut_interne: params.statutInterne,
        justification: params.justification || null,
        synthese: params.synthese || null,
        source_decision: 'humain',
        etat_cycle_vie: 'en_attente_validation',
        propose_par: params.acteur.userId,
        propose_le: new Date().toISOString(),
        version: 1,
      })
      .select('*')
      .single()
    if (error || !data) throw new ErreurUsoap(`Soumission de l'évaluation impossible : ${error?.message}`, 500)
    evaluation = data as EvaluationUsoap
    await insererHistorique(client, evaluation, 'creation', params.acteur)
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'soumission_evaluation_interne',
    entiteType: 'evaluation',
    entiteId: evaluation.id,
    apres: { pq_id: params.pqId, statut_interne: params.statutInterne, version: evaluation.version },
  })
  await emettreEvenement(client, {
    cycleId: params.cycleId,
    typeEvenement: 'evaluation_soumise',
    entiteType: 'evaluation',
    entiteId: evaluation.id,
    payload: { pq_id: params.pqId, statut_interne: params.statutInterne },
    acteur: params.acteur,
  })
  return evaluation
}

export async function validerEvaluation(
  client: SupabaseClient,
  evaluationId: string,
  acteur: ActeurUsoap,
  options?: { commentaire?: string | null },
) {
  const { data: existante } = await client.from('usoap_evaluations').select('*').eq('id', evaluationId).maybeSingle()
  if (!existante) throw new ErreurUsoap('Évaluation introuvable.', 404, 'EVALUATION_INTROUVABLE')
  if (existante.statut_interne === 'na' && !String(existante.justification || '').trim()) {
    throw new ErreurUsoap('Impossible de valider un N/A sans justification.', 400, 'JUSTIFICATION_REQUISE')
  }
  if (existante.etat_cycle_vie === 'valide' && existante.statut_interne_valide === existante.statut_interne) {
    return existante as EvaluationUsoap
  }
  const { data, error } = await client
    .from('usoap_evaluations')
    .update({
      statut_interne_valide: existante.statut_interne,
      etat_cycle_vie: 'valide',
      a_reviser: false,
      motif_a_reviser: null,
      valide_par: acteur.userId,
      valide_le: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', evaluationId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Validation de l'évaluation impossible : ${error?.message}`, 500)
  const evaluation = data as EvaluationUsoap
  await insererHistorique(client, evaluation, 'validation', acteur, options?.commentaire || null)
  await journaliserAudit(client, {
    acteur,
    action: 'validation_evaluation_interne',
    entiteType: 'evaluation',
    entiteId: evaluationId,
    avant: { etat_cycle_vie: existante.etat_cycle_vie, statut_interne_valide: existante.statut_interne_valide },
    apres: { etat_cycle_vie: 'valide', statut_interne_valide: evaluation.statut_interne_valide },
  })
  await emettreEvenement(client, {
    cycleId: existante.cycle_id,
    typeEvenement: 'evaluation_validee',
    entiteType: 'evaluation',
    entiteId: evaluationId,
    payload: { pq_id: existante.pq_id, statut_interne_valide: evaluation.statut_interne_valide },
    acteur,
  })
  await recalculerEtStockerEi(client, {
    cycleId: existante.cycle_id,
    editionId: existante.edition_id,
    type: 'interne',
    declencheur: 'evaluation_interne_validee',
    acteur,
    sourceEvenementId: evaluationId,
  })
  try {
    await evaluerAlertes(client, { cycleId: existante.cycle_id, acteur })
  } catch (e) {
    console.error('[usoap/evaluations] évaluation des alertes impossible', e)
  }
  return evaluation
}

export async function marquerEvaluationAReviser(
  client: SupabaseClient,
  params: { evaluationId: string; motif: string; acteur: ActeurUsoap },
) {
  const { data: existante } = await client.from('usoap_evaluations').select('*').eq('id', params.evaluationId).maybeSingle()
  if (!existante) throw new ErreurUsoap('Évaluation introuvable.', 404, 'EVALUATION_INTROUVABLE')
  if (!existante.statut_interne_valide) {
    throw new ErreurUsoap('Seule une évaluation déjà validée peut être marquée à réviser.', 409, 'AUCUN_STATUT_VALIDE')
  }
  const { data, error } = await client
    .from('usoap_evaluations')
    .update({
      etat_cycle_vie: 'a_reviser',
      a_reviser: true,
      motif_a_reviser: params.motif,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.evaluationId)
    .select('*')
    .single()
  if (error || !data) throw new ErreurUsoap(`Marquage à réviser impossible : ${error?.message}`, 500)
  await insererHistorique(client, data, 'a_reviser', params.acteur, params.motif)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'evaluation_a_reviser',
    entiteType: 'evaluation',
    entiteId: params.evaluationId,
    avant: { etat_cycle_vie: existante.etat_cycle_vie },
    apres: { etat_cycle_vie: 'a_reviser', motif: params.motif },
  })
  await emettreEvenement(client, {
    cycleId: existante.cycle_id,
    typeEvenement: 'evaluation_a_reviser',
    entiteType: 'evaluation',
    entiteId: params.evaluationId,
    payload: { pq_id: existante.pq_id, motif: params.motif },
    acteur: params.acteur,
  })
  try {
    await evaluerAlertes(client, { cycleId: existante.cycle_id, acteur: params.acteur })
  } catch (e) {
    console.error('[usoap/evaluations] évaluation des alertes impossible', e)
  }
  return data as EvaluationUsoap
}

export async function historiqueEvaluation(client: SupabaseClient, evaluationId: string) {
  const { data, error } = await client
    .from('usoap_evaluation_historique')
    .select('*')
    .eq('evaluation_id', evaluationId)
    .order('created_at', { ascending: false })
  if (error) throw new ErreurUsoap(`Lecture de l'historique impossible : ${error.message}`, 500)
  return data ?? []
}

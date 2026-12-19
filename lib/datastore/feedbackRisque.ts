// lib/datastore/feedbackRisque.ts — Domaine feedbacks inspecteur & calibration
// Synchronisation Supabase du feedback de précision et des corrections de modèle.
// Le localStorage reste un cache de secours hors-ligne.

import { supabase } from '../supabase';
import type { DatastoreResult } from './_shared';
import type { FeedbackInspecteur, CorrectionModele } from '../risque/types';

interface FeedbackRisqueRow {
  id: string;
  created_at: string;
  aerodrome_id: string;
  domaine: string | null;
  type: FeedbackInspecteur['type'];
  valeur_predite: number;
  valeur_reelle: number;
  erreur: number;
  commentaire: string | null;
  inspecteur_id: string | null;
  submitted_at: string | null;
}

interface CorrectionRisqueRow {
  id: string;
  aerodrome_id: string;
  modele: CorrectionModele['modele'];
  type_correction: CorrectionModele['typeCorrection'];
  ancienne_valeur: number;
  nouvelle_valeur: number;
  raison: string | null;
  appliquee_le: string;
  appliquee_par: CorrectionModele['appliqueePar'];
}

function rowToFeedback(row: FeedbackRisqueRow): FeedbackInspecteur {
  return {
    id: row.id,
    aerodrome_id: row.aerodrome_id,
    domaine: row.domaine ?? undefined,
    type: row.type,
    valeurPredite: Number(row.valeur_predite),
    valeurReelle: Number(row.valeur_reelle),
    erreur: Number(row.erreur),
    commentaire: row.commentaire ?? '',
    inspecteur_id: row.inspecteur_id ?? '',
    createdAt: row.created_at,
    submittedAt: row.submitted_at ?? row.created_at,
  };
}

function rowToCorrection(row: CorrectionRisqueRow): CorrectionModele {
  return {
    id: row.id,
    modele: row.modele,
    typeCorrection: row.type_correction,
    ancienneValeur: Number(row.ancienne_valeur),
    nouvelleValeur: Number(row.nouvelle_valeur),
    raison: row.raison ?? '',
    appliqueeLe: row.appliquee_le,
    appliqueePar: row.appliquee_par,
  };
}

export async function fetchFeedbackRisque(aerodromeId: string): Promise<DatastoreResult<FeedbackInspecteur[]>> {
  const { data, error } = await supabase
    .from('feedback_inspecteur')
    .select('*')
    .eq('aerodrome_id', aerodromeId)
    .order('submitted_at', { ascending: false })
    .limit(500);
  if (error) return { data: null, error: error.message ?? 'Erreur chargement feedbacks' };
  return { data: ((data as FeedbackRisqueRow[] | null) ?? []).map(rowToFeedback), error: null };
}

export async function saveFeedbackRisque(fb: FeedbackInspecteur): Promise<DatastoreResult<FeedbackInspecteur | null>> {
  const payload = {
    id: fb.id,
    created_at: fb.createdAt,
    aerodrome_id: fb.aerodrome_id,
    domaine: fb.domaine ?? null,
    type: fb.type,
    valeur_predite: fb.valeurPredite,
    valeur_reelle: fb.valeurReelle,
    erreur: fb.erreur,
    commentaire: fb.commentaire || null,
    inspecteur_id: fb.inspecteur_id || null,
    submitted_at: fb.submittedAt,
  };
  const { data, error } = await supabase
    .from('feedback_inspecteur')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (error) return { data: null, error: error.message ?? 'Erreur enregistrement feedback' };
  return { data: data ? rowToFeedback(data as FeedbackRisqueRow) : null, error: null };
}

export async function supprimerFeedbacksRisque(aerodromeId: string): Promise<DatastoreResult<null>> {
  const { error } = await supabase.from('feedback_inspecteur').delete().eq('aerodrome_id', aerodromeId);
  return { data: null, error: error?.message ?? null };
}

export async function fetchCorrectionsRisque(aerodromeId: string): Promise<DatastoreResult<CorrectionModele[]>> {
  const { data, error } = await supabase
    .from('correction_modele')
    .select('*')
    .eq('aerodrome_id', aerodromeId)
    .order('appliquee_le', { ascending: false })
    .limit(200);
  if (error) return { data: null, error: error.message ?? 'Erreur chargement corrections' };
  return { data: ((data as CorrectionRisqueRow[] | null) ?? []).map(rowToCorrection), error: null };
}

export async function saveCorrectionsRisque(
  aerodromeId: string,
  corrections: CorrectionModele[],
): Promise<DatastoreResult<null>> {
  if (corrections.length === 0) return { data: null, error: null };
  const rows = corrections.map(c => ({
    id: c.id,
    aerodrome_id: aerodromeId,
    modele: c.modele,
    type_correction: c.typeCorrection,
    ancienne_valeur: c.ancienneValeur,
    nouvelle_valeur: c.nouvelleValeur,
    raison: c.raison || null,
    appliquee_le: c.appliqueeLe,
    appliquee_par: c.appliqueePar,
  }));
  const { error } = await supabase.from('correction_modele').upsert(rows, { onConflict: 'id' });
  return { data: null, error: error?.message ?? null };
}

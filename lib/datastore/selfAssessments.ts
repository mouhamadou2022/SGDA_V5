// lib/datastore/selfAssessments.ts — Domaine auto-évaluation Bow-Tie.
// Sans persistance, tout le travail de la modale (cases, observations,
// actions perso) est perdu à la fermeture. Une ligne par utilisateur
// (UNIQUE user_id), reponses = dernier état. Best-effort.

import { supabase } from '../supabase';
import { DatastoreResult } from './_shared';

export interface ActionAutoEvaluee {
  id: string;
  texte: string;
  gain?: number;
  checked: boolean;
}

export interface AutoEvaluationBowTie {
  aerodrome_id: string;
  checked: Record<string, boolean>;
  observations: Record<string, string>;
  customActions: Array<{ id: string; barriereId: string; texte: string; gain: number }>;
  /** Toutes les actions avec leur texte (générées + perso) — pour la file. */
  actions?: ActionAutoEvaluee[];
  scoreProjete: number;
  savedAt: string;
}

export async function chargerAutoEvaluation(
  userId: string,
): Promise<DatastoreResult<AutoEvaluationBowTie | null>> {
  const { data, error } = await supabase
    .from('self_assessments')
    .select('reponses')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { data: null, error: error.message ?? null };
  const r = (data as { reponses?: unknown } | null)?.reponses;
  if (!r || typeof r !== 'object') return { data: null, error: null };
  return { data: r as AutoEvaluationBowTie, error: null };
}

export async function sauvegarderAutoEvaluation(
  userId: string,
  aerodromeId: string,
  contenu: Omit<AutoEvaluationBowTie, 'aerodrome_id' | 'savedAt'> & { scoreProjete: number },
): Promise<DatastoreResult<null>> {
  const { error } = await supabase.from('self_assessments').upsert(
    {
      user_id: userId,
      aerodrome_id: aerodromeId,
      reponses: { ...contenu, aerodrome_id: aerodromeId, savedAt: new Date().toISOString() },
    },
    { onConflict: 'user_id' },
  );
  return { data: null, error: error?.message ?? null };
}

// ── Auto-évaluation standard + SGS (OperatorSelfAssessment) ────────────────
// Stockée dans des colonnes dédiées (`reponses_standard`, `sgs_reponses`) pour
// ne jamais écraser l'auto-évaluation Bow-Tie (`reponses`).
// Migration requise : supabase/sql/23_aerorisq_preparation_exploitant.sql.

export interface AutoEvaluationStandard {
  reponses: Record<string, { itemId: string; reponse: 'SA' | 'NS' | 'NV' }>
  sgsReponses: Record<string, string>
}

export async function chargerAutoEvaluationStandard(
  userId: string,
): Promise<DatastoreResult<AutoEvaluationStandard>> {
  if (!userId) return { data: null, error: 'Utilisateur manquant' };
  try {
    const { data, error } = await supabase
      .from('self_assessments')
      .select('reponses_standard, sgs_reponses')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      const absente = /reponses_standard|sgs_reponses/i.test(error.message || '');
      return { data: null, error: absente ? 'MIGRATION_23_REQUISE' : (error.message || 'Erreur') };
    }
    const brut = (data as { reponses_standard?: unknown; sgs_reponses?: unknown } | null);
    const reponses = brut?.reponses_standard && typeof brut.reponses_standard === 'object'
      ? brut.reponses_standard as AutoEvaluationStandard['reponses']
      : {};
    const sgsReponses = brut?.sgs_reponses && typeof brut.sgs_reponses === 'object'
      ? brut.sgs_reponses as AutoEvaluationStandard['sgsReponses']
      : {};
    return { data: { reponses, sgsReponses }, error: null };
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' };
  }
}

export async function sauvegarderAutoEvaluationStandard(
  userId: string,
  aerodromeId: string,
  reponses: AutoEvaluationStandard['reponses'],
  sgsReponses: AutoEvaluationStandard['sgsReponses'],
): Promise<DatastoreResult<null>> {
  if (!userId || !aerodromeId) return { data: null, error: 'Paramètres manquants' };
  try {
    const { error } = await supabase.from('self_assessments').upsert(
      {
        user_id: userId,
        aerodrome_id: aerodromeId,
        reponses_standard: reponses || {},
        sgs_reponses: sgsReponses || {},
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    if (error) {
      const absente = /reponses_standard|sgs_reponses/i.test(error.message || '');
      return { data: null, error: absente ? 'MIGRATION_23_REQUISE' : (error.message || 'Erreur') };
    }
    return { data: null, error: null };
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' };
  }
}

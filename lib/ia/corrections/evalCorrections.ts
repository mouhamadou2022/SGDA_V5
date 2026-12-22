// lib/ia/corrections/evalCorrections.ts
// Transforme les corrections utilisateurs validées en cas de test de
// non-régression dans `ia_eval_sets` / `ia_eval_cases`.
// Best-effort : une table d'évaluation absente ne doit jamais bloquer
// l'enregistrement d'une correction.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { CorrectionIa } from './memoireCorrections'

export const NOM_JEU_CORRECTIONS = 'Corrections Copilote (validées)'
const DOMAINE_JEU_CORRECTIONS = 'agent-copilote'

function extraireSignaux(correction: string): { attendus: string[]; motsCles: string[] } {
  const lignes = String(correction || '')
    .split(/\r?\n|[.;!?]+/)
    .map(l => l.trim())
    .filter(l => l.length >= 5)
  const attendus: string[] = []
  for (const ligne of lignes) {
    const morceau = ligne.slice(0, 240)
    if (morceau.length >= 2 && !attendus.includes(morceau)) attendus.push(morceau)
    if (attendus.length >= 6) break
  }
  if (attendus.length === 0) attendus.push(String(correction || '').trim().slice(0, 240))
  const mots = String(correction || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(m => m.length >= 5)
  const motsCles = [...new Set(mots)].slice(0, 6)
  return { attendus, motsCles }
}

export async function assurerJeuEvaluationCorrections(
  admin: SupabaseClient,
  acteur: { userId: string | null },
): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from('ia_eval_sets')
      .select('id')
      .eq('nom', NOM_JEU_CORRECTIONS)
      .limit(1)
      .maybeSingle()
    if (error) return null
    if (data && typeof (data as { id?: unknown }).id === 'string') {
      return (data as { id: string }).id
    }
    const { data: cree, error: errInsert } = await admin
      .from('ia_eval_sets')
      .insert({
        nom: NOM_JEU_CORRECTIONS,
        description: 'Cas de non-régression issus des corrections utilisateurs validées (générés automatiquement).',
        domaine: DOMAINE_JEU_CORRECTIONS,
        cree_par: acteur.userId,
      })
      .select('id')
      .single()
    if (errInsert) return null
    return (cree as { id?: string } | null)?.id ?? null
  } catch {
    return null
  }
}

/**
 * Crée ou met à jour le cas d'évaluation correspondant à une correction
 * validée : demande = question d'origine, contexte = réponse initiale +
 * correction attendue, attendus = points de la correction.
 */
export async function synchroniserCorrectionVersEvaluation(
  admin: SupabaseClient,
  correction: CorrectionIa,
  acteur: { userId: string | null },
): Promise<{ ok: boolean; caseId?: string }> {
  try {
    const setId = await assurerJeuEvaluationCorrections(admin, acteur)
    if (!setId) return { ok: false }
    const { attendus, motsCles } = extraireSignaux(correction.correction)
    const titre = `Correction — ${correction.question.replace(/\s+/g, ' ').trim().slice(0, 120)}`.slice(0, 160)
    const payload = {
      set_id: setId,
      titre: titre.length >= 3 ? titre : 'Correction utilisateur',
      demande: correction.question.trim().slice(0, 4000),
      contexte: `Réponse initiale de l'IA (à corriger) :\n${String(correction.reponse_ia || '').slice(0, 1500)}\n\nCorrection validée :\n${String(correction.correction || '').slice(0, 2500)}`,
      attendus,
      references_attendues: [],
      interdits: [],
      sections_attendues: [],
      mots_cles_sujet: motsCles,
      actif: true,
      cree_par: acteur.userId,
    }
    const { data: existant, error: errSelect } = await admin
      .from('ia_eval_cases')
      .select('id')
      .eq('set_id', setId)
      .eq('titre', payload.titre)
      .limit(1)
      .maybeSingle()
    if (errSelect) return { ok: false }
    if (existant && typeof (existant as { id?: unknown }).id === 'string') {
      const caseId = (existant as { id: string }).id
      const { error } = await admin
        .from('ia_eval_cases')
        .update({
          demande: payload.demande,
          contexte: payload.contexte,
          attendus: payload.attendus,
          references_attendues: payload.references_attendues,
          interdits: payload.interdits,
          sections_attendues: payload.sections_attendues,
          mots_cles_sujet: payload.mots_cles_sujet,
          actif: true,
        })
        .eq('id', caseId)
      return { ok: !error, caseId }
    }
    const { data: cree, error: errInsert } = await admin
      .from('ia_eval_cases')
      .insert(payload)
      .select('id')
      .single()
    if (errInsert) return { ok: false }
    return { ok: true, caseId: (cree as { id?: string } | null)?.id }
  } catch {
    return { ok: false }
  }
}

/** Désactive le cas d'évaluation associé quand une correction est rejetée/supprimée. */
export async function desactiverCasEvaluationCorrection(
  admin: SupabaseClient,
  question: string,
): Promise<void> {
  try {
    const { data: set } = await admin
      .from('ia_eval_sets')
      .select('id')
      .eq('nom', NOM_JEU_CORRECTIONS)
      .limit(1)
      .maybeSingle()
    const setId = (set as { id?: string } | null)?.id
    if (!setId) return
    const titre = `Correction — ${String(question || '').replace(/\s+/g, ' ').trim().slice(0, 120)}`.slice(0, 160)
    await admin
      .from('ia_eval_cases')
      .update({ actif: false })
      .eq('set_id', setId)
      .eq('titre', titre)
  } catch { /* best-effort */ }
}

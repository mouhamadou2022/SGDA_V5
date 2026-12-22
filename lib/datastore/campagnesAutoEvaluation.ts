// lib/datastore/campagnesAutoEvaluation.ts — Campagnes d'auto-évaluation
// exploitant (planning, dates, réponses, transmission). Table SQL 24.
// En cas de table absente, les fonctions renvoient un code explicite sans
// casser l'interface (repli géré côté composant).

import { supabase } from '../supabase'
import { DatastoreResult } from './_shared'
import type { Planning } from '../store'
import {
  dateCibleParDefaut,
  libelleTypeSurveillance,
  typeCampagneDepuisPlanning,
  type CampagneAutoEvaluation,
  type CampagneType,
} from '@/lib/exploitant/campagnesAutoEvaluation'

function estTableAbsente(message: string | undefined): boolean {
  if (!message) return false
  return /self_assessment_campaigns/i.test(message)
    || /42P01/i.test(message)
    || /PGRST205/i.test(message)
    || /Could not find the table/i.test(message)
}

function normaliserCampagne(row: Record<string, unknown>): CampagneAutoEvaluation {
  return {
    ...(row as unknown as CampagneAutoEvaluation),
    portee: Array.isArray(row.portee) ? (row.portee as string[]) : [],
    reponses_standard: row.reponses_standard && typeof row.reponses_standard === 'object'
      ? row.reponses_standard as Record<string, unknown> : {},
    sgs_reponses: row.sgs_reponses && typeof row.sgs_reponses === 'object'
      ? row.sgs_reponses as Record<string, unknown> : {},
    progression: typeof row.progression === 'number' ? row.progression : 0,
    rappels_envoyes: row.rappels_envoyes && typeof row.rappels_envoyes === 'object'
      ? row.rappels_envoyes as Record<string, boolean> : {},
  }
}

function erreurLisible(error: { message?: string } | null): string | null {
  if (!error) return null
  return estTableAbsente(error.message) ? 'TABLE_ABSENTE' : (error.message || 'Erreur')
}

export async function listerCampagnesAutoEvaluation(
  filtres: { aerodromeId?: string; planningId?: string } = {},
): Promise<DatastoreResult<CampagneAutoEvaluation[]>> {
  try {
    let requete = supabase
      .from('self_assessment_campaigns')
      .select('*')
      .order('date_cible', { ascending: true })
      .limit(200)
    if (filtres.aerodromeId) requete = requete.eq('aerodrome_id', filtres.aerodromeId)
    if (filtres.planningId) requete = requete.eq('planning_id', filtres.planningId)
    const { data, error } = await requete
    if (error) return { data: null, error: erreurLisible(error) }
    const rows = Array.isArray(data) ? data : []
    return { data: rows.map(r => normaliserCampagne(r as Record<string, unknown>)), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function chargerCampagneAutoEvaluation(id: string): Promise<DatastoreResult<CampagneAutoEvaluation>> {
  if (!id) return { data: null, error: 'Campagne manquante' }
  try {
    const { data, error } = await supabase
      .from('self_assessment_campaigns')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (error) return { data: null, error: erreurLisible(error) }
    if (!data) return { data: null, error: 'INTROUVABLE' }
    return { data: normaliserCampagne(data as Record<string, unknown>), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function creerCampagneAutoEvaluation(
  payload: {
    aerodrome_id: string
    planning_id?: string | null
    surveillance_id?: string | null
    type: CampagneType
    titre: string
    portee?: string[]
    date_cible: string
    statut?: CampagneAutoEvaluation['statut']
    created_by?: string | null
  },
): Promise<DatastoreResult<CampagneAutoEvaluation>> {
  try {
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from('self_assessment_campaigns')
      .insert({
        aerodrome_id: payload.aerodrome_id,
        planning_id: payload.planning_id ?? null,
        surveillance_id: payload.surveillance_id ?? null,
        type: payload.type,
        titre: payload.titre,
        portee: payload.portee ?? [],
        date_cible: payload.date_cible,
        statut: payload.statut ?? 'planifiee',
        reponses_standard: {},
        sgs_reponses: {},
        progression: 0,
        rappels_envoyes: {},
        created_by: payload.created_by ?? null,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single()
    if (error) {
      // Course sur l'index unique : relire la campagne existante.
      if ((error as { code?: string }).code === '23505' && payload.planning_id) {
        const existant = await listerCampagnesAutoEvaluation({ planningId: payload.planning_id })
        const trouve = existant.data?.find(c => c.type === payload.type && c.statut !== 'annulee')
        if (trouve) return { data: trouve, error: null }
      }
      return { data: null, error: erreurLisible(error) }
    }
    return { data: normaliserCampagne(data as Record<string, unknown>), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function mettreAJourCampagneAutoEvaluation(
  id: string,
  patch: Partial<Omit<CampagneAutoEvaluation, 'id' | 'aerodrome_id' | 'created_at' | 'created_by'>>,
): Promise<DatastoreResult<CampagneAutoEvaluation>> {
  if (!id) return { data: null, error: 'Campagne manquante' }
  try {
    const { data, error } = await supabase
      .from('self_assessment_campaigns')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .maybeSingle()
    if (error) return { data: null, error: erreurLisible(error) }
    if (!data) return { data: null, error: 'INTROUVABLE' }
    return { data: normaliserCampagne(data as Record<string, unknown>), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message || 'Erreur' }
  }
}

export async function sauvegarderReponsesCampagne(
  id: string,
  donnees: {
    reponsesStandard: Record<string, unknown>
    sgsReponses: Record<string, unknown>
    progression: number
    scoreStandard: number | null
    scoreSgs: number | null
  },
): Promise<DatastoreResult<CampagneAutoEvaluation>> {
  return mettreAJourCampagneAutoEvaluation(id, {
    reponses_standard: donnees.reponsesStandard,
    sgs_reponses: donnees.sgsReponses,
    progression: Math.max(0, Math.min(100, Math.round(donnees.progression))),
    score_standard: donnees.scoreStandard,
    score_sgs: donnees.scoreSgs,
  })
}

/**
 * Crée (si absente) la campagne de préparation liée à un planning.
 * Utilisée côté inspecteur au moment de l'envoi de la checklist, et côté
 * point focal lors de la synchronisation des plannings.
 */
export async function assurerCampagnePreparationPlanning(
  planning: Pick<Planning, 'id' | 'aerodrome_id' | 'type' | 'date_debut' | 'portee'>,
  createdBy?: string | null,
): Promise<DatastoreResult<CampagneAutoEvaluation>> {
  const existant = await listerCampagnesAutoEvaluation({ planningId: planning.id })
  if (existant.error) return { data: null, error: existant.error }
  const type = typeCampagneDepuisPlanning(planning.type)
  const deja = existant.data?.find(c => c.type === type && c.statut !== 'annulee')
  if (deja) return { data: deja, error: null }
  const label = libelleTypeSurveillance(planning.type)
  return creerCampagneAutoEvaluation({
    aerodrome_id: planning.aerodrome_id,
    planning_id: planning.id,
    type,
    titre: `Préparation — ${label}`,
    portee: planning.portee || [],
    date_cible: dateCibleParDefaut(planning.date_debut),
    statut: 'planifiee',
    created_by: createdBy ?? null,
  })
}

/**
 * Synchronise les campagnes des plannings à venir de l'aérodrome : crée les
 * campagnes de préparation manquantes. Idempotent.
 */
export async function synchroniserCampagnesPlanning(
  aerodromeId: string,
  plannings: Planning[],
  userId?: string | null,
): Promise<DatastoreResult<CampagneAutoEvaluation[]>> {
  if (!aerodromeId) return { data: [], error: null }
  const existantes = await listerCampagnesAutoEvaluation({ aerodromeId })
  if (existantes.error) return { data: null, error: existantes.error }
  const maintenant = Date.now()
  const candidates = (plannings || []).filter(p => {
    if (!p || p.aerodrome_id !== aerodromeId) return false
    if (p.deleted_at || p.est_proposition || p.surveillance_id) return false
    if (p.statut === 'annulee' || p.statut === 'realisee') return false
    const debut = p.date_debut ? new Date(p.date_debut).getTime() : NaN
    return Number.isFinite(debut) && debut > maintenant - 7 * 86400000
  })
  const couvertes = new Set(
    (existantes.data || [])
      .filter(c => c.planning_id && c.statut !== 'annulee')
      .map(c => `${c.planning_id}|${c.type}`),
  )
  let erreur: string | null = null
  for (const planning of candidates) {
    const type = typeCampagneDepuisPlanning(planning.type)
    if (couvertes.has(`${planning.id}|${type}`)) continue
    const res = await creerCampagneAutoEvaluation({
      aerodrome_id: aerodromeId,
      planning_id: planning.id,
      type,
      titre: `Préparation — ${libelleTypeSurveillance(planning.type)}`,
      portee: planning.portee || [],
      date_cible: dateCibleParDefaut(planning.date_debut),
      statut: 'planifiee',
      created_by: userId ?? null,
    })
    if (res.error) {
      // Si la table vient d'être créée par une autre requête concurrente, on ignore.
      if (res.error !== 'TABLE_ABSENTE') erreur = res.error
      if (res.error === 'TABLE_ABSENTE') break
    }
  }
  if (erreur && !existantes.data?.length) return { data: existantes.data || [], error: erreur }
  const rechargement = await listerCampagnesAutoEvaluation({ aerodromeId })
  return rechargement
}

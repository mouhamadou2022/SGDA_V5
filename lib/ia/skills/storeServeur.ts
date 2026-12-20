// lib/ia/skills/storeServeur.ts
// Chargement serveur des Skills actifs pour l'orchestrateur AERORISQ.
// - Accès Supabase via le client `service_role` fourni par l'appelant.
// - AUCUN cache persistant entre requêtes : un Skill désactivé ne peut jamais
//   continuer à être utilisé à cause d'un cache non actualisé (y compris sur
//   une autre instance serverless). `invaliderCacheSkills()` est appelé après
//   toute mutation d'administration et purgera toute mémoïsation locale.
// - Les échecs sont non bloquants pour la conversation : on retombe sur une
//   liste vide, sans jamais journaliser le contenu des Skills.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { NiveauConfidentialite, TacheIA } from '@/lib/ia/gateway/types'
import { normaliserContenuSkill } from './validation'
import type { CandidatSkill, ContenuSkill } from './types'

export interface SkillCharge extends CandidatSkill {
  contenu: ContenuSkill
}

export interface ResultatChargementSkills {
  skills: SkillCharge[]
  erreur?: 'indisponible'
}

interface LigneSkillRow {
  id: string
  nom: string
  domaine: string
  tache_gateway: string
  confidentialite_min: string
  priorite: number | null
  version_active: number | null
}

interface LigneVersionRow {
  skill_id: string
  version: number
  instructions: string | null
  methodologie: unknown
  references_reglementaires: unknown
  regles_decision: unknown
  format_restitution: string | null
  declencheurs: unknown
  documents_methodologiques: unknown
  empreinte: string | null
  statut: string
}

let generationCache = 0

/** Incrémente la génération locale (purge toute mémoïsation côté process). */
export function invaliderCacheSkills(): void {
  generationCache += 1
}

/** Exposé pour les tests/diagnostics : génération courante du cache local. */
export function generationCacheSkills(): number {
  return generationCache
}

function tableau<T>(valeur: unknown): T[] {
  return Array.isArray(valeur) ? (valeur as T[]) : []
}

function estNiveauConfidentialite(valeur: unknown): valeur is NiveauConfidentialite {
  return valeur === 'public' || valeur === 'interne' || valeur === 'confidentiel'
}

/**
 * Charge les Skills `actif` et leur version `actif` depuis Supabase.
 * Requête à chaque appel : fraîcheur garantie après activation/désactivation.
 */
export async function chargerSkillsActifs(
  admin: SupabaseClient | null | undefined,
): Promise<ResultatChargementSkills> {
  if (!admin) return { skills: [] }
  try {
    const { data: skillsData, error: skillsError } = await admin
      .from('ia_skills')
      .select('id, nom, domaine, tache_gateway, confidentialite_min, priorite, version_active')
      .eq('statut', 'actif')
    if (skillsError) return { skills: [], erreur: 'indisponible' }
    const lignesSkills = (Array.isArray(skillsData) ? skillsData : []) as LigneSkillRow[]
    if (lignesSkills.length === 0) return { skills: [] }

    const ids = lignesSkills.map(s => s.id)
    const { data: versionsData, error: versionsError } = await admin
      .from('ia_skill_versions')
      .select('skill_id, version, instructions, methodologie, references_reglementaires, regles_decision, format_restitution, declencheurs, documents_methodologiques, empreinte, statut')
      .in('skill_id', ids)
      .eq('statut', 'actif')
    if (versionsError) return { skills: [], erreur: 'indisponible' }

    const versionsParSkill = new Map<string, LigneVersionRow>()
    for (const row of (Array.isArray(versionsData) ? versionsData : []) as LigneVersionRow[]) {
      versionsParSkill.set(row.skill_id, row)
    }

    const skills: SkillCharge[] = []
    for (const skill of lignesSkills) {
      const version = versionsParSkill.get(skill.id)
      if (!version) continue
      if (skill.version_active !== null && skill.version_active !== version.version) continue
      const confidentialiteMin: NiveauConfidentialite = estNiveauConfidentialite(skill.confidentialite_min)
        ? skill.confidentialite_min
        : 'interne'
      const contenu = normaliserContenuSkill({
        instructions: version.instructions ?? '',
        methodologie: tableau(version.methodologie),
        referencesReglementaires: tableau(version.references_reglementaires),
        reglesDecision: tableau(version.regles_decision),
        formatRestitution: version.format_restitution ?? '',
        declencheurs: tableau(version.declencheurs),
        documentsMethodologiques: tableau(version.documents_methodologiques),
      })
      skills.push({
        id: skill.id,
        nom: skill.nom,
        version: version.version,
        domaine: skill.domaine,
        declencheurs: contenu.declencheurs,
        tacheGateway: skill.tache_gateway as TacheIA,
        confidentialiteMin,
        priorite: typeof skill.priorite === 'number' ? skill.priorite : 0,
        empreinte: version.empreinte ?? '',
        contenu,
      })
    }
    return { skills }
  } catch {
    return { skills: [], erreur: 'indisponible' }
  }
}

/**
 * Charge le niveau de confidentialité des documents du Kit référencés.
 * En cas d'erreur/colonne absente, la carte est incomplète et le formatage
 * retire les références non vérifiables (fail-safe : jamais de fuite).
 */
export async function chargerConfidentialiteDocuments(
  admin: SupabaseClient | null | undefined,
  ids: string[],
): Promise<Map<string, NiveauConfidentialite>> {
  const carte = new Map<string, NiveauConfidentialite>()
  if (!admin || ids.length === 0) return carte
  try {
    const uniques = Array.from(new Set(ids)).slice(0, 50)
    const { data, error } = await admin
      .from('kit_documents')
      .select('id, confidentialite')
      .in('id', uniques)
    if (error || !Array.isArray(data)) return carte
    for (const ligne of data as Array<{ id?: unknown; confidentialite?: unknown }>) {
      if (typeof ligne.id !== 'string') continue
      carte.set(
        ligne.id,
        estNiveauConfidentialite(ligne.confidentialite) ? ligne.confidentialite : 'interne',
      )
    }
    return carte
  } catch {
    return carte
  }
}

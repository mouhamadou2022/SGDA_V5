// lib/certification/groupesVerification.ts
// Phase 3 de certification (grands aéroports) : répartition des inspecteurs
// et experts externes en groupes, chaque groupe recevant des domaines et
// ayant un chef qui coordonne et rend compte au chef d'équipe.
// Fonctions pures, sans accès au store.

import { normaliserExpertsExternes, type ExpertExterne } from './expertsExternes'
import { trouverCertificationSurveillance } from './expertsExternes'

export interface GroupeVerification {
  id: string
  nom: string
  /** Chef de groupe : compte interne (inspecteur titulaire/principal). */
  chef_id: string
  /** Membres internes (comptes utilisateurs). */
  membres_ids: string[]
  /** Experts externes intégrés au groupe (sans compte). */
  experts_externes: ExpertExterne[]
  /** Domaines attribués au groupe (codes canoniques). */
  domaines: string[]
}

function texte(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

export function normaliserGroupes(input: unknown): GroupeVerification[] {
  if (!Array.isArray(input)) return []
  const out: GroupeVerification[] = []
  input.forEach((brut, index) => {
    if (!brut || typeof brut !== 'object') return
    const g = brut as Record<string, unknown>
    const nom = texte(g.nom) || `Groupe ${index + 1}`
    const id = texte(g.id) || `grp-${index + 1}`
    const membres = Array.isArray(g.membres_ids)
      ? [...new Set(g.membres_ids.map(x => texte(x)).filter(Boolean))]
      : []
    const domaines = Array.isArray(g.domaines)
      ? [...new Set(g.domaines.map(x => texte(x).toUpperCase()).filter(Boolean))]
      : []
    out.push({
      id,
      nom,
      chef_id: texte(g.chef_id),
      membres_ids: membres,
      experts_externes: normaliserExpertsExternes(g.experts_externes),
      domaines,
    })
  })
  return out
}

export function groupesDepuisPhases(phasesData: unknown): GroupeVerification[] {
  const phases = (phasesData && typeof phasesData === 'object' ? phasesData : {}) as Record<string, any>
  // Certification : groupes en phase 3 ; homologation : groupes en phase 2.
  return normaliserGroupes(phases.phase3?.groupes ?? phases.phase2?.groupes)
}

export function trouverHomologationSurveillance(
  surveillance: { id?: string; planning_id?: string } | null | undefined,
  homologations: readonly any[] | null | undefined,
): any | undefined {
  if (!surveillance || !homologations) return undefined
  return homologations.find(h => {
    const p2 = (h?.phases_data as Record<string, any> | undefined)?.phase2
    if (!p2) return false
    if (surveillance.id && p2.surveillance_id === surveillance.id) return true
    return !!(surveillance.planning_id && p2.planning_id === surveillance.planning_id)
  })
}

export function groupesPourSurveillance(
  surveillance: { id?: string; planning_id?: string } | null | undefined,
  certifications: readonly any[] | null | undefined,
  homologations?: readonly any[] | null | undefined,
): GroupeVerification[] {
  const cert = trouverCertificationSurveillance(surveillance, certifications)
  if (cert) return groupesDepuisPhases(cert.phases_data)
  const homo = trouverHomologationSurveillance(surveillance, homologations)
  return homo ? groupesDepuisPhases(homo.phases_data) : []
}

/** Validation légère des groupes (non bloquante si aucun groupe). */
export function validerGroupes(groupes: readonly GroupeVerification[]): string[] {
  const erreurs: string[] = []
  const domainsVus = new Map<string, string>()
  for (const g of groupes) {
    if (!g.chef_id) erreurs.push(`${g.nom} : chef de groupe requis.`)
    if (g.domaines.length === 0) erreurs.push(`${g.nom} : au moins un domaine doit être attribué.`)
    for (const d of g.domaines) {
      const deja = domainsVus.get(d)
      if (deja && deja !== g.id) erreurs.push(`Domaine ${d} attribué à plusieurs groupes (${deja} et ${g.id}).`)
      else domainsVus.set(d, g.id)
    }
  }
  return erreurs
}

/**
 * Domaines dont l'utilisateur a la charge au titre de ses groupes
 * (chef de groupe ou membre du groupe) — utilisé pour la visibilité checklist.
 */
export function domainesGroupePourUtilisateur(
  groupes: readonly GroupeVerification[],
  userId: string | undefined | null,
  email?: string | null,
): string[] {
  const emailNorm = (email || '').trim().toLowerCase()
  if (!userId && !emailNorm) return []
  const out = new Set<string>()
  for (const g of groupes) {
    const expertDuGroupe = !!emailNorm && g.experts_externes.some(e => {
      const ref = e.acces_temporaire?.email || e.email || ''
      return ref.trim().toLowerCase() === emailNorm
    })
    if ((!!userId && (g.chef_id === userId || g.membres_ids.includes(userId))) || expertDuGroupe) {
      for (const d of g.domaines) out.add(d.toUpperCase())
    }
  }
  return [...out]
}

/** Propage les métadonnées d'accès (email, statut, code masqué) dans les groupes. */
export function synchroniserExpertsDansGroupes(
  groupes: readonly GroupeVerification[],
  experts: readonly ExpertExterne[],
): GroupeVerification[] {
  const parId = new Map(experts.map(e => [e.id, e]))
  return groupes.map(g => ({
    ...g,
    experts_externes: g.experts_externes.map(e => parId.get(e.id) || e),
  }))
}

/** Groupes dont l'utilisateur est chef. */
export function groupesDirigesPar(
  groupes: readonly GroupeVerification[],
  userId: string | undefined | null,
): GroupeVerification[] {
  if (!userId) return []
  return groupes.filter(g => g.chef_id === userId)
}

/**
 * Mapping domaine → chef de groupe, compatible avec `planning.delegations`
 * (chaque domaine d'un groupe est porté par le chef du groupe).
 */
export function construireDelegationsDepuisGroupes(
  groupes: readonly GroupeVerification[],
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const g of groupes) {
    if (!g.chef_id) continue
    for (const d of g.domaines) out[String(d).toUpperCase()] = g.chef_id
  }
  return out
}

/** Identifiants internes à intégrer à l'équipe de surveillance. */
export function membresInternesDesGroupes(groupes: readonly GroupeVerification[]): string[] {
  const out = new Set<string>()
  for (const g of groupes) {
    if (g.chef_id) out.add(g.chef_id)
    for (const id of g.membres_ids) out.add(id)
  }
  return [...out]
}

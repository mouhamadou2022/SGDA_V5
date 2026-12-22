// lib/certification/expertsExternes.ts
// Appui d'experts externes en phase 3 de certification (et homologation si
// relié à une surveillance) : lecture depuis le dossier d'instruction / la
// phase 3, et extension des signataires requis du rapport final.
// Fonctions pures, sans accès au store (testables isolément).

import { signatairesRequisRapport } from '@/lib/domaines'

export interface AccesTemporaireExpert {
  /** Identifiant de connexion technique généré (jamais l'email personnel). */
  email: string
  /** Code masqué pour affichage ; le secret complet reste dans codes_acces. */
  code_partiel: string
  debut_le: string
  fin_le?: string
  statut: 'actif' | 'revoque' | 'expire'
  motif?: string
  surveillance_id?: string
  certification_id?: string
}

export interface ExpertExterne {
  id: string
  nom: string
  specialite?: string
  organisme?: string
  /** Email de contact (optionnel) — jamais utilisé comme identifiant de connexion. */
  email?: string
  /** Accès temporaire de mission, du lancement de la surveillance à la signature du rapport. */
  acces_temporaire?: AccesTemporaireExpert
}

function texte(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function normaliserAccesTemporaire(brut: unknown): AccesTemporaireExpert | undefined {
  if (!brut || typeof brut !== 'object') return undefined
  const a = brut as Record<string, unknown>
  const email = texte(a.email)
  const codePartiel = texte(a.code_partiel)
  if (!email || !codePartiel) return undefined
  const statutBrut = texte(a.statut)
  const statut: AccesTemporaireExpert['statut'] =
    statutBrut === 'revoque' || statutBrut === 'expire' ? statutBrut : 'actif'
  return {
    email,
    code_partiel: codePartiel,
    debut_le: texte(a.debut_le),
    statut,
    ...(texte(a.fin_le) ? { fin_le: texte(a.fin_le) } : {}),
    ...(texte(a.motif) ? { motif: texte(a.motif) } : {}),
    ...(texte(a.surveillance_id) ? { surveillance_id: texte(a.surveillance_id) } : {}),
    ...(texte(a.certification_id) ? { certification_id: texte(a.certification_id) } : {}),
  }
}

export function normaliserExpertsExternes(input: unknown): ExpertExterne[] {
  if (!Array.isArray(input)) return []
  const out: ExpertExterne[] = []
  const vus = new Set<string>()
  input.forEach((brut, index) => {
    if (!brut || typeof brut !== 'object') return
    const x = brut as Record<string, unknown>
    const nom = texte(x.nom)
    if (!nom) return
    const id = texte(x.id) || `ext-${index + 1}-${nom.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
    if (vus.has(id)) return
    vus.add(id)
    const acces = normaliserAccesTemporaire(x.acces_temporaire)
    out.push({
      id,
      nom,
      ...(texte(x.specialite) ? { specialite: texte(x.specialite) } : {}),
      ...(texte(x.organisme) ? { organisme: texte(x.organisme) } : {}),
      ...(texte(x.email) ? { email: texte(x.email) } : {}),
      ...(acces ? { acces_temporaire: acces } : {}),
    })
  })
  return out
}

/**
 * Experts externes d'une phase 3 : `phase3.experts_externes` s'il est défini
 * (même vide = suppression volontaire), sinon repli sur l'équipe d'instruction.
 */
export function expertsExternesDepuisPhases(phasesData: unknown): ExpertExterne[] {
  const phases = (phasesData && typeof phasesData === 'object' ? phasesData : {}) as Record<string, any>
  const p3 = phases.phase3
  if (p3 && Array.isArray(p3.experts_externes)) {
    return normaliserExpertsExternes(p3.experts_externes)
  }
  if (phases.instruction && Array.isArray(phases.instruction.externes)) {
    return normaliserExpertsExternes(phases.instruction.externes)
  }
  if (phases.phase2 && Array.isArray(phases.phase2.externes)) {
    return normaliserExpertsExternes(phases.phase2.externes)
  }
  if (phases.phase1 && Array.isArray(phases.phase1.externes)) {
    return normaliserExpertsExternes(phases.phase1.externes)
  }
  return []
}

/** Trouve le dossier de certification rattaché à une surveillance. */
export function trouverCertificationSurveillance(
  surveillance: { id?: string; planning_id?: string } | null | undefined,
  certifications: readonly any[] | null | undefined,
): any | null {
  if (!surveillance || !Array.isArray(certifications)) return null
  return certifications.find(c => {
    const p3 = (c?.phases_data as Record<string, any> | undefined)?.phase3
    if (!p3) return false
    return (!!surveillance.id && p3.surveillance_id === surveillance.id)
      || (!!surveillance.planning_id && p3.planning_id === surveillance.planning_id)
  }) || null
}

export function expertsExternesPourSurveillance(
  surveillance: { id?: string; planning_id?: string } | null | undefined,
  certifications: readonly any[] | null | undefined,
): ExpertExterne[] {
  const cert = trouverCertificationSurveillance(surveillance, certifications)
  return cert ? expertsExternesDepuisPhases(cert.phases_data) : []
}

export interface SignatairesRapportEtendus {
  internes: string[]
  experts: ExpertExterne[]
  /** internes + experts externes (ids uniques). */
  tous: string[]
  externeParId: Record<string, ExpertExterne>
}

/**
 * Signataires requis du rapport final : inspecteurs titulaires/principaux de
 * l'équipe (règle R3 existante) + experts externes du dossier de certification.
 */
export function signatairesRequisRapportEtendus(args: {
  surveillance: { id?: string; planning_id?: string; equipe_ids?: readonly string[]; chef_id?: string | null } | null | undefined
  inspecteurs: Parameters<typeof signatairesRequisRapport>[2]
  utilisateurs: Parameters<typeof signatairesRequisRapport>[3]
  certifications: readonly any[] | null | undefined
}): SignatairesRapportEtendus {
  const { surveillance, inspecteurs, utilisateurs, certifications } = args
  const internes = signatairesRequisRapport(
    surveillance?.equipe_ids,
    surveillance?.chef_id,
    inspecteurs,
    utilisateurs,
  )
  const experts = expertsExternesPourSurveillance(surveillance, certifications)
  const externeParId: Record<string, ExpertExterne> = {}
  for (const e of experts) externeParId[e.id] = e
  const tous = [...new Set([...internes, ...experts.map(e => e.id)])]
  return { internes, experts, tous, externeParId }
}

export function nomSignataireRapport(
  id: string,
  utilisateurs: ReadonlyArray<{ id?: string; prenom?: string; nom?: string; email?: string }> | null | undefined,
  experts: ReadonlyArray<ExpertExterne>,
): string {
  const expert = experts.find(e => e.id === id)
  if (expert) return expert.nom
  const u = (utilisateurs || []).find(x => x.id === id)
  if (!u) return id
  return `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || id
}

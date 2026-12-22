// lib/certification/accesTemporaireExperts.ts
// Accès temporaire des experts externes pendant la surveillance de phase 3
// de certification : ouverture au lancement de la surveillance, clôture à la
// signature du rapport final. Fonctions pures, sans accès au store.
//
// Le code secret complet n'est jamais stocké dans `phases_data` (lisible par
// l'exploitant via la RLS certifications) : seul le code masqué y figure ; le
// code complet vit dans `codes_acces` (RLS admin/inspector uniquement).

import { codeAccesUtils } from '@/lib/codeAccesUtils'
import type { AccesTemporaireExpert, ExpertExterne } from './expertsExternes'

export const DOMAINE_EMAIL_EXPERT = 'externe.anacim.sn'
const TYPE_CODE_ACCES_EXPERT = 'EX'

export interface NouvelAccesExpert extends AccesTemporaireExpert {
  expert_id: string
  nom: string
  code: string
  statut: 'actif'
}

export interface RevocationAccesExpert {
  expert_id: string
  nom: string
  email: string
  code_partiel: string
  surveillance_id?: string
  certification_id?: string
}

export interface DescriptionAccesExpert {
  type: 'expert_externe'
  expert_id: string
  expert_nom: string
  surveillance_id?: string
  certification_id?: string
}

function sansAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

export function genererEmailExpert(nom: string, cle: string): string {
  const slug = sansAccents(nom)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 28) || 'expert'
  const suffixe = cle
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(-8) || 'mission'
  return `expert.${slug}.${suffixe}@${DOMAINE_EMAIL_EXPERT}`
}

/** Un accès est actif tant qu'il n'a pas été clôturé et que la date de début est atteinte. */
export function estAccesTemporaireActif(
  acces: AccesTemporaireExpert | null | undefined,
  maintenant?: string | Date,
): boolean {
  if (!acces || acces.statut !== 'actif') return false
  if (acces.fin_le) return false
  if (acces.debut_le) {
    const debut = new Date(acces.debut_le).getTime()
    const ref = maintenant ? new Date(maintenant).getTime() : Date.now()
    if (Number.isFinite(debut) && debut > ref) return false
  }
  return true
}

/**
 * Ouvre un accès temporaire pour chaque expert sans accès actif sur cette
 * surveillance. Idempotent : un accès déjà actif pour la même surveillance est
 * conservé tel quel (pas de nouveau code généré).
 */
export function activerAccesTemporairesExperts(
  experts: readonly ExpertExterne[],
  options: {
    surveillanceId: string
    certificationId?: string
    debutLe?: string
    codeOaci?: string
    codesExistants?: readonly string[]
    genereCode?: (expert: ExpertExterne, index: number, codesExistants: readonly string[]) => string
  },
): { experts: ExpertExterne[]; nouveaux: NouvelAccesExpert[] } {
  const debut = options.debutLe || new Date().toISOString()
  const existants = new Set((options.codesExistants || []).map(c => String(c || '').trim().toUpperCase()))
  const nouveaux: NouvelAccesExpert[] = []
  const oaci = options.codeOaci || 'XXXX'

  const expertsMaj = experts.map((expert, index) => {
    const courant = expert.acces_temporaire
    if (
      courant
      && courant.surveillance_id === options.surveillanceId
      && estAccesTemporaireActif(courant, debut)
    ) {
      return expert
    }

    const generer = options.genereCode
      || (() => codeAccesUtils.genererCodeUnique([...existants], oaci, TYPE_CODE_ACCES_EXPERT))
    let code = String(generer(expert, index, [...existants]) || '').trim().toUpperCase()
    for (let i = 0; i < 5 && existants.has(code); i++) {
      code = String(generer(expert, index, [...existants]) || '').trim().toUpperCase()
    }
    existants.add(code)

    const acces: AccesTemporaireExpert = {
      email: genererEmailExpert(expert.nom, `${expert.id}-${options.surveillanceId}`),
      code_partiel: codeAccesUtils.masquerCode(code),
      debut_le: debut,
      statut: 'actif',
      surveillance_id: options.surveillanceId,
      ...(options.certificationId ? { certification_id: options.certificationId } : {}),
    }
    nouveaux.push({
      ...acces,
      statut: 'actif',
      expert_id: expert.id,
      nom: expert.nom,
      code,
    })
    return { ...expert, acces_temporaire: acces }
  })

  return { experts: expertsMaj, nouveaux }
}

/**
 * Clôture les accès actifs (par défaut ceux de la surveillance ciblée) à la
 * signature du rapport final. Idempotent : un accès déjà clôturé n'est pas
 * remis dans la liste des révocations.
 */
export function cloreAccesTemporairesExperts(
  experts: readonly ExpertExterne[],
  options: { maintenant?: string; surveillanceId?: string; motif?: string } = {},
): { experts: ExpertExterne[]; revoques: RevocationAccesExpert[] } {
  const maintenant = options.maintenant || new Date().toISOString()
  const motif = options.motif || 'Rapport final signé'
  const revoques: RevocationAccesExpert[] = []

  const expertsMaj = experts.map(expert => {
    const acces = expert.acces_temporaire
    if (!acces || acces.statut !== 'actif') return expert
    if (
      options.surveillanceId
      && acces.surveillance_id
      && acces.surveillance_id !== options.surveillanceId
    ) {
      return expert
    }
    const accesClos: AccesTemporaireExpert = {
      ...acces,
      statut: 'revoque',
      fin_le: maintenant,
      motif,
    }
    revoques.push({
      expert_id: expert.id,
      nom: expert.nom,
      email: acces.email,
      code_partiel: acces.code_partiel,
      ...(acces.surveillance_id ? { surveillance_id: acces.surveillance_id } : {}),
      ...(acces.certification_id ? { certification_id: acces.certification_id } : {}),
    })
    return { ...expert, acces_temporaire: accesClos }
  })

  return { experts: expertsMaj, revoques }
}

export function construireDescriptionAccesExpert(
  expert: Pick<ExpertExterne, 'id' | 'nom'>,
  options: { surveillanceId?: string; certificationId?: string },
): string {
  const meta: DescriptionAccesExpert = {
    type: 'expert_externe',
    expert_id: expert.id,
    expert_nom: expert.nom,
    ...(options.surveillanceId ? { surveillance_id: options.surveillanceId } : {}),
    ...(options.certificationId ? { certification_id: options.certificationId } : {}),
  }
  return JSON.stringify(meta)
}

export function lireDescriptionAccesExpert(description: unknown): DescriptionAccesExpert | null {
  if (typeof description !== 'string' || !description.trim().startsWith('{')) return null
  try {
    const brut = JSON.parse(description) as Record<string, unknown>
    if (brut.type !== 'expert_externe') return null
    const expertId = typeof brut.expert_id === 'string' ? brut.expert_id.trim() : ''
    const nom = typeof brut.expert_nom === 'string' ? brut.expert_nom.trim() : ''
    if (!expertId || !nom) return null
    return {
      type: 'expert_externe',
      expert_id: expertId,
      expert_nom: nom,
      ...(typeof brut.surveillance_id === 'string' && brut.surveillance_id.trim()
        ? { surveillance_id: brut.surveillance_id.trim() } : {}),
      ...(typeof brut.certification_id === 'string' && brut.certification_id.trim()
        ? { certification_id: brut.certification_id.trim() } : {}),
    }
  } catch {
    return null
  }
}

export function estCompteExpertTemporaire(
  user: { acces_temporaire?: { type?: string } | null } | null | undefined,
): boolean {
  return user?.acces_temporaire?.type === 'expert_externe'
}

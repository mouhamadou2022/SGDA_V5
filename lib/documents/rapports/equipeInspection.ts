// lib/documents/rapports/equipeInspection.ts
// Lignes de l'équipe d'inspection affichées sur la page de garde du rapport
// (écran, impression, PDF et Word). Format : « Prénom NOM, grade AGA/specialité,
// Chef d'équipe ». Source unique : équipe réelle de la surveillance + experts.

import { getSurveillanceChefId, getSurveillanceEquipeIds } from '@/lib/surveillanceTeam'

const LABELS_GRADES: Record<string, string> = {
  inspecteur_principal: 'Inspecteur principal',
  inspecteur_titulaire: 'Inspecteur titulaire',
  inspecteur_stagiaire: 'Inspecteur stagiaire',
  cadre_technique: 'Cadre technique',
}

const LABELS_SPECIALITES: Record<string, string> = {
  EXPL: 'Exploitation',
  GC: 'Génie civil',
  GE: 'Génie électrique',
  SLI_RA: 'SLI-RA',
  SLI: 'SLI-RA',
  RA: 'SLI-RA',
}

const LABELS_SERVICES: Record<string, string> = {
  normes_aerodromes: 'Normes aérodromes',
  securite_aerodromes: 'Sécurité aérodromes',
}

function normaliserSpecialite(valeur: unknown): string | null {
  const brut = String(valeur ?? '').trim()
  if (!brut) return null
  if (/^AGA\//i.test(brut)) return `AGA/${brut.replace(/^AGA\//i, '')}`
  const code = brut.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  const label = LABELS_SPECIALITES[code] || LABELS_SPECIALITES[brut.toUpperCase()] || brut
  return `AGA/${label}`
}

function libelleSpecialites(membre: Record<string, any>): string {
  const source = Array.isArray(membre?.specialites)
    ? membre.specialites
    : (typeof membre?.specialites === 'string' && membre.specialites.trim() ? [membre.specialites] : [])
  const labels = source.map(normaliserSpecialite).filter((v: string | null): v is string => Boolean(v))
  if (labels.length > 0) return Array.from(new Set(labels)).join(' · ')
  const service = LABELS_SERVICES[String(membre?.service || membre?.service_rattache || '').trim().toLowerCase()]
  return service ? `AGA/${service}` : ''
}

/** Formate une ligne de la liste « Équipe d'inspection » de la page de garde. */
export function formaterLigneEquipeInspection(
  membre: Record<string, any>,
  opts: { estChef?: boolean; estExpertExterne?: boolean } = {},
): string {
  const nom = `${membre?.prenom || ''} ${membre?.nom || ''}`.trim()
    || String(membre?.nom || '').trim()
    || 'Membre'
  if (opts.estExpertExterne) {
    const precision = [membre?.specialite, membre?.organisme].filter(Boolean).join(' — ')
    return `${nom}, Expert externe${precision ? ` — ${precision}` : ''}`
  }
  const grade = LABELS_GRADES[String(membre?.type_inspecteur || membre?.type || '').trim()] || ''
  const specialite = libelleSpecialites(membre)
  const qualite = [grade, specialite].filter(Boolean).join(' ')
  const base = qualite ? `${nom}, ${qualite}` : nom
  return opts.estChef ? `${base}, Chef d'équipe` : base
}

export interface EquipeInspectionSource {
  surveillance?: Record<string, any> | null
  utilisateurs?: readonly Record<string, any>[] | null
  /** Fiches inspecteurs (grade/spécialités de repli si le compte ne les porte pas). */
  inspecteurs?: readonly Record<string, any>[] | null
  plannings?: readonly Record<string, any>[] | null
  expertsExternes?: readonly Record<string, any>[] | null
}

/**
 * Construit la liste ordonnée des membres de l'équipe d'inspection : chef en
 * premier, puis les membres, puis les experts externes éventuels.
 */
export function construireLignesEquipeInspection(source: EquipeInspectionSource): string[] {
  const { surveillance, utilisateurs = [], inspecteurs = [], plannings = [], expertsExternes = [] } = source
  if (!surveillance) return []
  const equipeIds = getSurveillanceEquipeIds(
    {
      equipe_ids: Array.isArray(surveillance.equipe_ids) ? surveillance.equipe_ids : [],
      chef_id: String(surveillance.chef_id || ''),
      planning_id: surveillance.planning_id,
    },
    (plannings || []) as Array<{ id: string; equipe_ids?: string[]; chef_id?: string; delegations?: Record<string, string> }>,
  )
  const chefId = getSurveillanceChefId(
    {
      equipe_ids: Array.isArray(surveillance.equipe_ids) ? surveillance.equipe_ids : [],
      chef_id: String(surveillance.chef_id || ''),
      planning_id: surveillance.planning_id,
    },
    (plannings || []) as Array<{ id: string; equipe_ids?: string[]; chef_id?: string; delegations?: Record<string, string> }>,
  )
  const ids = [...new Set([...(chefId ? [chefId] : []), ...equipeIds])]
  const lignes: string[] = []
  const dejaVus = new Set<string>()

  for (const id of ids) {
    if (!id || dejaVus.has(id)) continue
    const compte = (utilisateurs || []).find(u => u?.id === id)
    const fiche = (inspecteurs || []).find(f =>
      f?.user_id === id
      || (compte?.inspecteur_id && f?.id === compte.inspecteur_id),
    )
    if (!compte && !fiche) continue
    if (compte?.type_inspecteur === 'expert_externe' || fiche?.type === 'expert_externe') continue
    const specCompte = Array.isArray(compte?.specialites) && compte.specialites.length > 0
      ? compte.specialites
      : null
    const membre = {
      ...(fiche || {}),
      ...(compte || {}),
      prenom: compte?.prenom || fiche?.prenom || '',
      nom: compte?.nom || fiche?.nom || '',
      type_inspecteur: compte?.type_inspecteur || fiche?.type || '',
      specialites: specCompte ?? fiche?.specialites ?? compte?.specialites ?? [],
    }
    dejaVus.add(id)
    lignes.push(formaterLigneEquipeInspection(membre, { estChef: id === chefId }))
  }

  for (const expert of expertsExternes || []) {
    const nom = String(expert?.nom || '').trim()
    if (!nom) continue
    if (lignes.some(ligne => ligne.startsWith(`${nom},`) || ligne === nom)) continue
    lignes.push(formaterLigneEquipeInspection(expert, { estExpertExterne: true }))
  }

  return lignes
}

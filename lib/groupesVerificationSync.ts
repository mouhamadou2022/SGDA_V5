// lib/groupesVerificationSync.ts
// Synchronisation des groupes de vérification entre Planning, Surveillance et
// le dossier certification/homologation lié (phase 3 / phase 2).
// Les écritures passent par les actions du store (source unique).

import { useAppStore } from './store'
import { getDomaineLabel } from './domaines'
import {
  normaliserGroupes,
  validerGroupes,
  construireDelegationsDepuisGroupes,
  membresInternesDesGroupes,
  trouverDossierLieGroupes,
  type GroupeVerification,
} from './certification/groupesVerification'

export interface SynchroniserGroupesArgs {
  planningId?: string | null
  surveillanceId?: string | null
  groupes: GroupeVerification[]
}

/**
 * Reporte les groupes (chef de groupe, domaines, inspecteurs) dans le dossier
 * lié lorsqu'il existe. Retourne true si un dossier a été mis à jour.
 */
export function synchroniserGroupesVersDossierLie({
  planningId,
  surveillanceId,
  groupes,
}: SynchroniserGroupesArgs): boolean {
  const state = useAppStore.getState()
  const lie = trouverDossierLieGroupes(
    { planningId, surveillanceId },
    state.certifications || [],
    state.homologations || [],
  )
  if (!lie) return false
  const propres = normaliserGroupes(groupes)
  const phases = (lie.dossier?.phases_data || {}) as Record<string, any>
  const phasesMaj = {
    ...phases,
    [lie.phaseKey]: {
      ...(phases[lie.phaseKey] || {}),
      groupes: propres,
    },
  }
  if (lie.type === 'certification') {
    state.updateCertification(lie.dossier.id, { phases_data: phasesMaj as any })
  } else {
    state.updateHomologation(lie.dossier.id, { phases_data: phasesMaj as any })
  }
  return true
}

export function idsItemsDuDomaine(hierarchy: any[], code: string): string[] {
  const cible = code.toUpperCase()
  const ids: string[] = []
  const ajouter = (items: any[] | undefined) => {
    for (const item of items || []) if (item?.id) ids.push(String(item.id))
  }
  for (const d of hierarchy || []) {
    const nom = String(d?.nom || d?.id || '').toUpperCase()
    if (!(nom === cible || nom.startsWith(`${cible}_`))) continue
    ajouter(d.items)
    for (const sd of d.sousDomaines || []) {
      ajouter(sd.items)
      for (const ssd of sd.sousSousDomaines || []) ajouter(ssd.items)
    }
  }
  return ids
}

export interface AppliquerGroupesSurveillanceArgs {
  surveillanceId: string
  groupes: GroupeVerification[]
  utilisateurId?: string | null
}

/**
 * Applique les groupes à une surveillance : persistance des groupes, équipe,
 * création/mise à jour des délégations (domaine → chef de groupe), planning
 * lié et dossier certification/homologation.
 */
export async function appliquerGroupesASurveillance({
  surveillanceId,
  groupes,
  utilisateurId,
}: AppliquerGroupesSurveillanceArgs): Promise<{ ok: boolean; erreur?: string }> {
  const state = useAppStore.getState()
  const surveillance = state.surveillances.find(s => s.id === surveillanceId)
  if (!surveillance) return { ok: false, erreur: 'Surveillance introuvable' }
  const propres = normaliserGroupes(groupes)
  const erreurs = validerGroupes(propres)
  if (erreurs.length > 0) return { ok: false, erreur: erreurs[0] }

  const membres = membresInternesDesGroupes(propres)
  const equipe = [...new Set([
    ...(surveillance.equipe_ids || []),
    ...(surveillance.chef_id ? [surveillance.chef_id] : []),
    ...membres,
  ].filter(Boolean))]
  await state.updateSurveillance(surveillance.id, { groupes: propres, equipe_ids: equipe })

  // Déléguer chaque domaine au chef de son groupe (source unique = table delegations)
  const delegationsGroupes = construireDelegationsDepuisGroupes(propres)
  const hierarchy = state.checklistHierarchy?.[surveillance.id] || surveillance.checklist_hierarchy || []
  const existantes = state.getDelegationsBySurveillance(surveillance.id)
  const now = new Date().toISOString()
  for (const [domaine, chefId] of Object.entries(delegationsGroupes)) {
    const code = domaine.toUpperCase()
    const ids = idsItemsDuDomaine(hierarchy as any[], code)
    const existante = existantes.find(d => String(d.domaine || '').toUpperCase() === code)
    if (existante) {
      state.updateDelegation(existante.id, {
        assigne_a: chefId,
        chef_id: surveillance.chef_id,
        domaine_nom: getDomaineLabel(code),
        ...(ids.length > 0 ? { items_ids: ids, items_count: ids.length } : {}),
        derniere_activite: now,
        derniere_sync: now,
      })
    } else {
      state.addDelegation({
        surveillance_id: surveillance.id,
        aerodrome_id: surveillance.aerodrome_id,
        chef_id: surveillance.chef_id,
        domaine: code,
        domaine_nom: getDomaineLabel(code),
        type_surveillance: surveillance.type,
        assigne_a: chefId,
        assigne_par: utilisateurId || '',
        items_ids: ids,
        items_count: ids.length,
        progression: 0,
        statut: 'assigne',
        assigne_le: now,
        derniere_activite: now,
        derniere_sync: now,
      })
    }
  }

  // Maintenir le planning lié cohérent.
  if (surveillance.planning_id) {
    const planning = state.plannings.find(p => p.id === surveillance.planning_id)
    if (planning) {
      const delegationsMaj: Record<string, string> = { ...(planning.delegations || {}) }
      const anciensDomaines = construireDelegationsDepuisGroupes(
        normaliserGroupes((surveillance as any).groupes),
      )
      for (const domaine of Object.keys(anciensDomaines)) delete delegationsMaj[domaine]
      Object.assign(delegationsMaj, delegationsGroupes)
      await state.updatePlanning(planning.id, {
        groupes: propres,
        equipe_ids: equipe,
        delegations: delegationsMaj,
      })
    }
  }
  synchroniserGroupesVersDossierLie({
    planningId: surveillance.planning_id,
    surveillanceId: surveillance.id,
    groupes: propres,
  })
  return { ok: true }
}

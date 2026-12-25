// lib/planning-lancement.ts — Lancement planning → surveillance
// Briques pures extraites de PlanningModule.handleLancer (comportement
// identique) : calcul de portée, construction de la surveillance,
// conversion des délégations, mapping du type checklist, message
// exploitants, pré-remplissage IA. L'orchestration async (store, router)
// vit dans components/modules/planning/useLancerSurveillance.ts.

import { normalizePlanningType } from './planning';
import { genererCSV } from './csv';
import {
  releveChecklistPAC,
  peutRecevoirDelegation,
  nomCompteDelegable,
  qualiteCompte,
  type EcartAvecPac,
  type SourceQualite,
  type CompteDelegable,
} from './domaines';
import { checklistMemory, type TypeInspection } from './checklistMemory';
import { Planning, Surveillance, Delegation, Utilisateur, DomaineChecklist, ChecklistItem } from './store'

// Noeud de hiérarchie checklist (DomaineChecklist → SousDomaine →
// SousSousDomaine) : tous les champs optionnels pour couvrir les trois
// niveaux dans le prefill récursif.
export interface NoeudPrefillChecklist {
  id?: string;
  nom?: string;
  items?: ChecklistItem[];
  sousDomaines?: NoeudPrefillChecklist[];
  sousSousDomaines?: NoeudPrefillChecklist[];
  isExpanded?: boolean;
  ordre?: number;
}

/** Portée complète au lancement (certification : tous les domaines techniques). */
export function calculerPorteeLancement(
  type: Planning['type'],
  portee: string[] | undefined,
  sgsApplicable: boolean,
): string[] {
  if (type === 'certification') {
    return porteeCertification(undefined, sgsApplicable)
  }
  if (type === 'homologation') {
    return porteeHomologation(portee, sgsApplicable)
  }
  return portee || []
}

/** Domaines techniques d'infrastructure couverts par les IT. */
export const DOMAINES_TECHNIQUES_IT = ['SLI', 'PHY', 'OLS', 'RA', 'ELEC', 'MFP'] as const

/**
 * Portée certification selon le cycle (règle métier) :
 * - initiale : IT (infra) + SOP (procédures) + SGS + COP ;
 * - renouvellement : OPS seul (procédures liées : maintenance PHY,
 *   SLI, RA…) + SGS + COP.
 * Sans info de cycle, on garde la portée complète (initiale, prudent).
 */
export function porteeCertification(
  cycle: 'initiale' | 'renouvellement' | undefined,
  sgsApplicable: boolean,
): string[] {
  const sgs = sgsApplicable ? ['SGS'] : []
  if (cycle === 'renouvellement') return [...sgs, 'OPS', 'COP']
  return [...sgs, ...DOMAINES_TECHNIQUES_IT, 'COP', 'OPS']
}

/**
 * Portée homologation (règle métier) : SGS si applicable + tous les
 * autres domaines lus depuis la fiche aérodrome (ici : la portée
 * planifiée, qui en est le reflet).
 */
export function porteeHomologation(
  porteePlanifiee: string[] | undefined,
  sgsApplicable: boolean,
): string[] {
  const portee = porteePlanifiee || []
  return sgsApplicable && !portee.includes('SGS') ? ['SGS', ...portee] : portee
}

/** Corps de la surveillance créée au lancement (id/dates générés par le slice). */
export function buildNouvelleSurveillance(
  planning: Planning,
  porteeComplete: string[],
  dateDebutISO: string,
  dateFinISO: string,
): Omit<Surveillance, 'id' | 'created_at' | 'updated_at'> {
  return {
    aerodrome_id: planning.aerodrome_id,
    planning_id: planning.id,
    type: normalizePlanningType(planning.type) as Surveillance['type'],
    portee: porteeComplete,
    equipe_ids: planning.equipe_ids || [],
    chef_id: planning.chef_id || '',
    date_debut: dateDebutISO,
    date_fin: dateFinISO,
    statut: 'en_cours',
  }
}

/** Convertit les délégations préparatoires du planning en Delegation[] (id généré par le slice). */
export function convertirDelegationsPlanning(
  planning: Planning,
  surveillanceId: string,
  chefId: string,
  hierarchy: DomaineChecklist[],
  userId: string,
  now: string,
): Omit<Delegation, 'id'>[] {
  const mapping = planning.delegations as Record<string, string> | undefined
  if (!mapping || Object.keys(mapping).length === 0) return []
  const sortie: Omit<Delegation, 'id'>[] = []
  for (const [domaine, inspecteurId] of Object.entries(mapping)) {
    if (!inspecteurId) continue
    const itemsIds = hierarchy.flatMap(d =>
      d.nom?.toUpperCase() === domaine.toUpperCase()
        ? (d.items || []).map(i => i.id)
        : []
    )
    sortie.push({
      surveillance_id: surveillanceId,
      aerodrome_id: planning.aerodrome_id,
      chef_id: planning.chef_id || chefId,
      domaine: domaine.toUpperCase(),
      domaine_nom: domaine.toUpperCase(),
      assigne_a: inspecteurId,
      assigne_par: userId || planning.chef_id || '',
      items_ids: itemsIds,
      progression: 0,
      statut: 'assigne',
      assigne_le: now,
      derniere_activite: now,
      derniere_sync: now,
    })
  }
  return sortie
}

/** Mapping type planning normalisé → type checklist (ne jamais hardcoder 'programmee'). */
export function resoudreTypeSurveillance(normalizedType: string): TypeInspection {
  return normalizedType === 'inopine' ? 'inopine'
    : normalizedType === 'maintien' ? 'maintien'
    : normalizedType === 'certification' ? 'certification'
    : normalizedType === 'homologation' ? 'homologation'
    : normalizedType === 'suivi_ecarts' ? 'suivi_ecarts'
    : normalizedType === 'mise_oeuvre_pac' ? 'mise_oeuvre_pac'
    : 'periodique'
}

/** Corps du message envoyé aux exploitants au lancement. */
export function construireMessageExploitants(args: {
  typeLabel: string;
  domainesLabels: string;
  dateDebut: string;
  dateFin: string;
  equipeNoms: string;
  aeroCode: string;
}): string {
  return `Une surveillance ${args.typeLabel} est programmée du ${args.dateDebut} au ${args.dateFin} sur ${args.aeroCode}.\nDomaines: ${args.domainesLabels}\nÉquipe: ${args.equipeNoms}\nPréparez vos documents et registres pour l'équipe ANACIM.`
}

/** Noms "Prénom Nom" (repli id) pour l'affichage équipe. */
export function nomsEquipe(equipeIds: string[], utilisateurs: Utilisateur[]): string {
  return equipeIds.map((id: string) => {
    const u = utilisateurs.find(x => x.id === id)
    return u ? `${u.prenom} ${u.nom}` : id
  }).join(', ')
}

export interface ContextePrefill {
  aerodromeId: string;
  typeSurv: TypeInspection;
  profil?: { score_global: number; tendance: string };
}

/**
 * Pré-remplit les items de la hiérarchie avec les prédictions IA
 * (checklistMemory). Mute en place, retourne `true` si modifié.
 */
export function appliquerPredictionsPrefill(
  hierarchy: NoeudPrefillChecklist[],
  ctx: ContextePrefill,
): boolean {
  let changed = false
  const renseigner = (
    item: ChecklistItem,
    domaineNom: string,
    sousDomaineNom: string,
  ) => {
    try {
      const pred = checklistMemory.getPredictionForItem(
        ctx.aerodromeId,
        ctx.typeSurv,
        domaineNom,
        sousDomaineNom,
        '',
        { id: item.id || '', numero: item.numero || '', point_verification: item.point_verification || '' },
        ctx.profil,
      )
      if (pred && pred.prediction) {
        item.resultat = pred.prediction
        item.prediction = pred.prediction
        item.confiance = pred.confiance || 70
        item.justification = pred.justification || ''
        changed = true
      }
    } catch { /* ignorer les items sans prédiction */ }
  }
  const prefillItems = (domaines: NoeudPrefillChecklist[]) => {
    for (const domaine of domaines) {
      for (const item of domaine.items || []) {
        renseigner(item, domaine.nom || '', '')
      }
      if (domaine.sousDomaines) prefillItems(domaine.sousDomaines)
      if (domaine.sousSousDomaines) {
        for (const ssd of domaine.sousSousDomaines) {
          for (const item of (ssd.items || [])) {
            renseigner(item, domaine.nom || '', ssd.nom || '')
          }
        }
      }
    }
  }
  prefillItems(hierarchy)
  return changed
}

/** Garde : seul le chef d'équipe désigné peut lancer. */
export function peutLancer(userId: string | undefined, chefId: string | undefined): boolean {
  return !!userId && !!chefId && chefId === userId
}

/**
 * Écarts à PAC accepté d'un site (retard-accepté inclus) : seuls éligibles
 * à la checklist PAC. Règle canonique : releveChecklistPAC (lib/domaines.ts).
 */
export function ecartsPACAcceptes<T extends EcartAvecPac>(ecarts: T[] | undefined, aerodromeId: string): T[] {
  return (ecarts || []).filter(e =>
    e.aerodrome_id === aerodromeId && releveChecklistPAC(e),
  )
}

/** Identité minimale pour la résolution compte ↔ fiche inspecteur. */
export interface IdentiteMission {
  id?: string
  inspecteur_id?: string
}
export interface FicheInspecteurLien {
  id: string
  user_id?: string
}

/**
 * Toutes les identités d'un utilisateur : compte + fiche inspecteur liée
 * (dans les deux sens). Source unique — les gardes ci-dessous l'utilisent
 * tous, pour ne jamais perdre ce correctif (chef stocké tantôt en id
 * utilisateur, tantôt en id inspecteur selon le chemin de création).
 */
export function identitesUtilisateur(
  user: IdentiteMission | null | undefined,
  inspecteurs: FicheInspecteurLien[] | undefined,
): string[] {
  const ids = new Set<string>()
  if (user?.id) ids.add(user.id)
  if (user?.inspecteur_id) ids.add(user.inspecteur_id)
  const lie = (inspecteurs || []).find(i => i.user_id === user?.id)
  if (lie) ids.add(lie.id)
  return [...ids]
}

/**
 * Garde UNIQUE « est chef du planning » : accepte le compte comme la fiche
 * inspecteur liée. Remplace les comparaisons brutes `chef_id === user.id`
 * dispersées (tableau, cartes, modal, lancement).
 */
export function estChefDePlanning(
  user: IdentiteMission | null | undefined,
  inspecteurs: FicheInspecteurLien[] | undefined,
  planning: { chef_id?: string },
): boolean {
  const chefId = planning.chef_id
  if (!user?.id || !chefId) return false
  return identitesUtilisateur(user, inspecteurs).includes(chefId)
}

/** Garde UNIQUE « membre de l'équipe » (même résolution d'identité). */
export function estMembreEquipePlanning(
  user: IdentiteMission | null | undefined,
  inspecteurs: FicheInspecteurLien[] | undefined,
  planning: { chef_id?: string; equipe_ids?: string[] },
): boolean {
  if (!user?.id || !planning.chef_id) return false
  const ids = identitesUtilisateur(user, inspecteurs)
  return (planning.equipe_ids || []).some(id => ids.includes(id))
}

/**
 * Garde UNIQUE — préparation réservée à l'équipe de surveillance :
 * seul le chef d'équipe désigné ou un membre de l'équipe peut préparer.
 * L'admin/gestionnaire hors équipe reste en lecture seule, même avant
 * désignation (il désigne l'équipe via la modification du planning).
 */
export function peutPreparerSurveillance(
  user: IdentiteMission | null | undefined,
  inspecteurs: FicheInspecteurLien[] | undefined,
  planning: { chef_id?: string; equipe_ids?: string[] },
): boolean {
  return estChefDePlanning(user, inspecteurs, planning)
    || estMembreEquipePlanning(user, inspecteurs, planning)
}

function estCritique(niveauAlerte: string | undefined | null, prioriteDecision: string | undefined | null): boolean {
  return niveauAlerte === 'critique' || prioriteDecision === 'critique'
}

/**
 * Délais de la suggestion IA pilotés par le risque (au lieu du +7/+9 fixe) :
 * critique → mission rapprochée, haute → semaine suivante.
 */
export function delaisSuggestionIA(
  niveauAlerte: string | undefined | null,
  prioriteDecision: string | undefined | null,
): { debutJours: number; finJours: number } {
  return estCritique(niveauAlerte, prioriteDecision)
    ? { debutJours: 3, finJours: 5 }
    : { debutJours: 7, finJours: 9 }
}

/**
 * Exigences d'équipe pilotées par le risque : mission critique → niveau
 * confirmé minimum et équipe renforcée (3 mini).
 */
export function exigencesEquipe(
  niveauAlerte: string | undefined | null,
  prioriteDecision: string | undefined | null,
): { niveauMin?: 'confirme' | 'expert'; tailleMin?: number } {
  return estCritique(niveauAlerte, prioriteDecision)
    ? { niveauMin: 'confirme', tailleMin: 3 }
    : {}
}

/**
 * Familles de templates du kit par type de mission (préfixes d'ID) —
 * source unique (remplace les ternaires dupliqués aux 3 points de sélection).
 * Règles architecte : IT = domaines techniques d'infrastructure (SLI, RA,
 * PHY, MFP…), SOP = procédures de mise en œuvre, COP ∈ certification
 * (jamais validation de site), HMG ∈ homologation.
 */
export function filtresTemplatesParType(type: string): string[] {
  if (type === 'certification') return ['IT', 'SOP', 'SGS', 'COP']
  // Homologation : la checklist HMG est prioritaire, avec repli sur la
  // checklist de surveillance continue partagée (QSC_HMG) si elle est le
  // seul document disponible.
  if (type === 'homologation') return ['HMG', 'QSC', 'IT', 'SOP', 'SGS']
  // Surveillance continue : la même checklist que l'homologation (HMG_QSC…)
  // est réutilisée, QSC restant prioritaire pour les aérodromes certifiés.
  if (type === 'maintien') return ['QSC', 'HMG', 'SGS']
  return ['QSC', 'HMG']
}

export interface SuggestionPlanifiable {
  aerodrome_id: string;
  type: Planning['type'];
  date_debut: string;
  date_fin: string;
  portee: string[];
  equipe_ids: string[];
  chef_id: string;
  priorite: Planning['priorite'];
  objectifs: string;
}

/**
 * Construit un planning depuis une suggestion AERORISQ (valider ET ajuster
 * fabriquaient le même objet — dédupliqué ici).
 */
export function buildPlanningFromSuggestion(
  suggestion: SuggestionPlanifiable,
  now: string,
): Planning {
  return {
    id: crypto.randomUUID(),
    aerodrome_id: suggestion.aerodrome_id,
    type: suggestion.type,
    date_debut: suggestion.date_debut,
    date_fin: suggestion.date_fin,
    portee: suggestion.portee,
    equipe_ids: suggestion.equipe_ids,
    chef_id: suggestion.chef_id,
    statut: 'planifiee',
    priorite: suggestion.priorite,
    objectifs: suggestion.objectifs,
    est_proposition: false,
    annee_cible: new Date(suggestion.date_debut).getFullYear(),
    created_at: now,
    updated_at: now,
  }
}

/**
 * Délégations du planning dont le délégué n'a pas qualité signataire
 * (observateur) : à réassigner avant lancement. Règle verrouillée.
 */
export function validerQualiteDelegations<
  TFiche extends { id?: string; user_id?: string } & SourceQualite,
  TCpte extends CompteDelegable,
>(
  mapping: Record<string, string> | undefined,
  fiches: readonly TFiche[] | undefined,
  comptes: readonly TCpte[] | undefined,
): Array<{ domaine: string; inspecteurId: string; nom: string }> {
  if (!mapping) return []
  return Object.entries(mapping)
    .filter(([, inspecteurId]) => !!inspecteurId)
    .filter(([, inspecteurId]) => {
      const compte = (comptes || []).find(c => c.id === inspecteurId)
      return !peutRecevoirDelegation(fiches, compte)
    })
    .map(([domaine, inspecteurId]) => ({
      domaine: String(domaine).toUpperCase(),
      inspecteurId,
      nom: nomCompteDelegable((comptes || []).find(c => c.id === inspecteurId)),
    }))
}

/**
 * Garde mission-sans-signataire : l'équipe (chef compris) doit compter au
 * moins un titulaire ou principal — sinon personne ne peut signer.
 */
export function equipeASignataire<
  TFiche extends { id?: string; user_id?: string } & SourceQualite,
  TCpte extends CompteDelegable,
>(
  equipeIds: string[] | undefined,
  chefId: string | undefined,
  fiches: readonly TFiche[] | undefined,
  comptes: readonly TCpte[] | undefined,
): boolean {
  const ids = new Set([...(equipeIds || []), ...(chefId ? [chefId] : [])])
  for (const id of ids) {
    const compte = (comptes || []).find(c => c.id === id)
    if (qualiteCompte(fiches, compte) !== 'observateur') return true
  }
  return false
}

/** Ligne CSV d'export (en-têtes + lignes depuis les plannings enrichis). */
export function buildExportCSV(
  headers: string[],
  rows: (string | number | undefined | null)[][],
): string {
  return genererCSV(headers, rows, { separateur: ',', bom: false })
}

// lib/ia/skills/cycleVie.ts
// Machine à états pure du cycle de vie d'un Skill / de ses versions.
//   brouillon → valide → actif → desactive
//   - validation technique : brouillon → valide ;
//   - activation : valide (validée techniquement) → actif ;
//   - désactivation : actif → desactive ;
//   - restauration : desactive (déjà validée et auditée) → actif.
//
// La validation technique, la revue méthodologique et la vérification des
// références sont TROIS contrôles distincts. La validation technique n'est
// jamais présentée comme une certification de conformité réglementaire.
// La revue duale (méthodologie + références) n'est exigée pour l'activation
// que si `IA_SKILLS_VALIDATION_DUAL=true`.

import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import { confidentialiteCompatible } from './constantes'
import { verifierCompletudeTechnique } from './validation'
import type {
  ContenuSkill,
  DecisionRevueSkill,
  IdentiteSkill,
  StatutRevueSkill,
  StatutSkill,
  TypeRevueSkill,
} from './types'

export interface VersionPourCycle {
  statut: StatutSkill
  validePar: string | null
  valideLe: string | null
  methodologieRevueStatut: StatutRevueSkill
  referencesRevueStatut: StatutRevueSkill
}

export interface ControleCycle {
  ok: boolean
  erreurs: string[]
}

function resultat(erreurs: string[]): ControleCycle {
  return { ok: erreurs.length === 0, erreurs }
}

/**
 * Contrôles de validation technique et d'activation :
 *  - complétude de la méthode (structure minimale) ;
 *  - cohérence tâche AI Gateway ↔ plancher de confidentialité du Skill.
 */
export function controlerValidationTechnique(
  identite: Pick<IdentiteSkill, 'tacheGateway' | 'confidentialiteMin'>,
  contenu: ContenuSkill,
): ControleCycle {
  const erreurs = verifierCompletudeTechnique(contenu)
  const tache = CATALOGUE_TACHES_IA[identite.tacheGateway]
  if (!tache) {
    erreurs.push('tâche AI Gateway inconnue')
  } else if (!confidentialiteCompatible(tache.confidentialite, identite.confidentialiteMin)) {
    erreurs.push(
      `plancher de confidentialité « ${identite.confidentialiteMin} » incompatible avec la tâche « ${identite.tacheGateway} » (${tache.confidentialite})`,
    )
  }
  return resultat(erreurs)
}

export function controlerValidationTechniqueTransition(version: VersionPourCycle): ControleCycle {
  if (version.statut !== 'brouillon') {
    return resultat(['seule une version brouillon peut être validée techniquement'])
  }
  return resultat([])
}

function erreursRevuesDuales(version: VersionPourCycle): string[] {
  const erreurs: string[] = []
  if (version.methodologieRevueStatut !== 'validee') {
    erreurs.push('revue méthodologique non validée')
  }
  if (version.referencesRevueStatut !== 'validee') {
    erreurs.push('vérification des références non validée')
  }
  return erreurs
}

export function controlerActivation(
  version: VersionPourCycle,
  options: { validationDuale: boolean },
): ControleCycle {
  const erreurs: string[] = []
  if (version.statut === 'actif') {
    return resultat(['version déjà active'])
  }
  if (!version.validePar || !version.valideLe) {
    erreurs.push('validation technique requise avant activation')
  }
  if (version.statut !== 'valide' && version.statut !== 'desactive') {
    erreurs.push(`activation impossible depuis le statut « ${version.statut} »`)
  }
  if (version.statut === 'desactive') {
    // Une version désactivée n'est restaurable que si elle a déjà été validée.
    if (!version.validePar || !version.valideLe) {
      erreurs.push('seule une version déjà validée et auditée peut être restaurée')
    }
  }
  if (options.validationDuale) {
    erreurs.push(...erreursRevuesDuales(version))
  }
  return resultat(erreurs)
}

export function controlerDesactivation(version: Pick<VersionPourCycle, 'statut'>): ControleCycle {
  if (version.statut !== 'actif') {
    return resultat(['seule une version active peut être désactivée'])
  }
  return resultat([])
}

/** Une revue métier/réglementaire ne porte que sur une version validée techniquement. */
export function controlerRevueMetier(
  version: VersionPourCycle,
  revue: { type: TypeRevueSkill; decision: DecisionRevueSkill },
  options: { validationDuale: boolean },
): ControleCycle {
  const erreurs: string[] = []
  if (version.statut === 'brouillon') {
    erreurs.push('validez techniquement la version avant la revue métier ou réglementaire')
  }
  if (!version.validePar || !version.valideLe) {
    erreurs.push('revue métier/réglementaire impossible sans validation technique')
  }
  const statutActuel = revue.type === 'methodologie'
    ? version.methodologieRevueStatut
    : version.referencesRevueStatut
  if (revue.decision === 'validee' && statutActuel === 'validee') {
    erreurs.push('revue déjà validée pour cette version')
  }
  if (revue.decision === 'retiree' && statutActuel === 'non_revue') {
    erreurs.push('aucune revue validée à retirer')
  }
  if (
    revue.decision !== 'validee'
    && version.statut === 'actif'
    && options.validationDuale
  ) {
    erreurs.push('désactivez la version avant de retirer une revue requise par la validation duale')
  }
  return resultat(erreurs)
}

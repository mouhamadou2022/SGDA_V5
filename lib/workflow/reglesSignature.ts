// lib/workflow/reglesSignature.ts — Logique pure du workflow (saga)
// Règles de fusion des signatures et de calcul d'avancement checklist.
// Déplacé depuis lib/store/workflowSlice.ts : aucun changement de
// comportement, uniquement testable isolément.

import type { Surveillance } from '../store/surveillancesSlice';
import type { SignatureInfo } from '../store';

export interface NouvelleSignature {
  signataire_id: string;
  signataire_nom: string;
  signature_url: string;
  checklist?: SignatureInfo['checklist'];
}

/**
 * Fusion des signatures — dédoublonnage par (signataire, checklist) : une
 * re-signature de la même checklist remplace la précédente, mais signer une
 * autre checklist ajoute une entrée sans écraser les autres. Les signatures
 * historiques sans `checklist` sont considérées comme « standard ».
 */
export function fusionnerSignatures(
  existantes: SignatureInfo[] | undefined,
  opts: NouvelleSignature,
  now: string,
): SignatureInfo[] {
  const checklistNouvelle = opts.checklist || 'standard'
  const nouvelle: SignatureInfo = {
    signataire_id: opts.signataire_id,
    signataire_nom: opts.signataire_nom,
    date_signature: now,
    signature_url: opts.signature_url,
    checklist: checklistNouvelle,
  }
  return [
    ...(existantes || []).filter(s =>
      !(s.signataire_id === opts.signataire_id && (s.checklist || 'standard') === checklistNouvelle)
    ),
    nouvelle,
  ]
}

export interface ContexteAvancement {
  statut: Surveillance['statut'];
  portee: string[];
  /** IDs distincts des inspecteurs délégués sur la surveillance. */
  delegatedIds: string[];
  /** Signatures de la checklist standard après fusion. */
  signatures: SignatureInfo[];
  marqueSgs: boolean;
  sgsEvaluationPrepa?: unknown;
  sgsEvaluationSigneeLe?: string | null;
  scoreGlobalExistant?: number | null;
  scoreGlobalPropose?: number | null;
  /** Signatures de la checklist « Suivi des écarts » après fusion. */
  signaturesSuivi?: SignatureInfo[];
  /** Signatures de la checklist « Mise en œuvre PAC » après fusion. */
  signaturesPac?: SignatureInfo[];
  /** Checklists réellement utilisées (non vides). Défauts : règle historique. */
  utiliseStandard?: boolean;
  utiliseSuivi?: boolean;
  utilisePac?: boolean;
  /** Signataire nominatif requis (continuité) pour Suivi/PAC ; null = un autorisé. */
  signataireSuiviRequis?: string | null;
  signatairePacRequis?: string | null;
  signatairesSuiviAutorises?: string[];
  signatairesPacAutorises?: string[];
}

export interface DecisionAvancement {
  peutAvancer: boolean;
  raison?: string;
}

/**
 * Prérequis par partie de la portée :
 *  - SGS      : sgs_evaluation_signee_le — requis uniquement si un workflow
 *               d'éval SGS existe (éval transférée ou signature en cours) ;
 *  - standard : score_global renseigné (posé par la checklist standard).
 */
export function evaluerAvancement(ctx: ContexteAvancement): DecisionAvancement {
  const signedIds = new Set(ctx.signatures.map(s => s.signataire_id))
  const allDelegatedSigned = ctx.delegatedIds.every(id => signedIds.has(id))

  const hasPortee = ctx.portee.length > 0
  const sgsWorkflow = ctx.marqueSgs || !!ctx.sgsEvaluationPrepa || !!ctx.sgsEvaluationSigneeLe
  const needSgs = hasPortee && ctx.portee.includes('SGS') && sgsWorkflow
  // Règle historique par défaut (tests / anciens appels) : portée non-SGS = standard requis.
  const needStd = ctx.utiliseStandard ?? (hasPortee && ctx.portee.some(c => c !== 'SGS'))
  const sgsDone = !needSgs || ctx.marqueSgs || !!ctx.sgsEvaluationSigneeLe
  const stdDone = !needStd ||
    ctx.signatures.length > 0 ||
    ctx.scoreGlobalPropose != null ||
    ctx.scoreGlobalExistant != null

  const signeSelonAttendu = (
    signatures: SignatureInfo[] | undefined,
    requisId: string | null | undefined,
    autorises: string[] | undefined,
  ): boolean => {
    const liste = signatures || []
    if (liste.length === 0) return false
    if (requisId) return liste.some(s => s.signataire_id === requisId)
    if (autorises && autorises.length > 0) return liste.some(s => autorises.includes(s.signataire_id))
    return true
  }
  const suiviDone = !ctx.utiliseSuivi || signeSelonAttendu(
    ctx.signaturesSuivi,
    ctx.signataireSuiviRequis,
    ctx.signatairesSuiviAutorises,
  )
  const pacDone = !ctx.utilisePac || signeSelonAttendu(
    ctx.signaturesPac,
    ctx.signatairePacRequis,
    ctx.signatairesPacAutorises,
  )

  const peutAvancer =
    ['planifiee', 'en_cours'].includes(ctx.statut) &&
    allDelegatedSigned &&
    sgsDone &&
    stdDone &&
    suiviDone &&
    pacDone

  let raison: string | undefined
  if (!peutAvancer && ['planifiee', 'en_cours'].includes(ctx.statut)) {
    if (!allDelegatedSigned) raison = "En attente des signatures des autres membres délégués"
    else if (!sgsDone) raison = "L'évaluation SGS doit être signée avant de continuer"
    else if (!stdDone) raison = "La checklist standard doit être signée avant de continuer"
    else if (!suiviDone) raison = "La checklist « Suivi des écarts » doit être signée avant de continuer"
    else if (!pacDone) raison = "La checklist « Mise en œuvre PAC » doit être signée avant de continuer"
  }
  return { peutAvancer, raison }
}

export interface PatchSignatureDelegation {
  statut: 'checklist_signee';
  progression: 100;
  checklist_signature_url?: string;
  checklist_signe_le: string;
  derniere_activite: string;
  derniere_sync: string;
}

/** Patch d'avancement automatique des délégations du signataire. */
export function buildPatchSignatureDelegation(
  signatureUrl: string | undefined,
  now: string,
): PatchSignatureDelegation {
  return {
    statut: 'checklist_signee',
    progression: 100,
    checklist_signature_url: signatureUrl,
    checklist_signe_le: now,
    derniere_activite: now,
    derniere_sync: now,
  }
}

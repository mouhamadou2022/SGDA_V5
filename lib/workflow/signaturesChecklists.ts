// lib/workflow/signaturesChecklists.ts
// Règles de signature par checklist (standard / suivi des écarts / PAC) :
//  - une surveillance mixte n'est « checklist signée » que lorsque TOUTES les
//    checklists réellement utilisées (non vides) sont signées ;
//  - standard : délégués qualifiés + chef (règle historique) ;
//  - suivi / PAC : l'inspecteur de continuité du suivi (celui qui a rédigé les
//    écarts / évalué les PAC) s'il est disponible et dans l'équipe ; sinon le
//    chef ou un titulaire/principal de l'équipe ;
//  - observateurs exclus ; un onglet vide n'est jamais requis.

import type { Surveillance } from '../store/surveillancesSlice'
import type { Delegation, Ecart, Inspecteur, SignatureInfo, Utilisateur } from '../store'
import { qualiteCompte } from '../domaines'
import { determinerInspecteurContinuiteSuivi } from './continuiteSuivi'
import { deciderChecklistsSurveillance } from './decisionChecklists'

export type ChecklistSignatureKind = 'standard' | 'suivi_ecarts' | 'pac'

export interface ContexteSignaturesChecklist {
  utilisateurs?: readonly Utilisateur[] | null
  inspecteurs?: readonly Inspecteur[] | null
  ecarts?: readonly Ecart[] | null
  delegations?: readonly Delegation[] | null
}

export interface SignataireAttendu {
  /** Signataire nominativement requis (continuité). null = un signataire parmi `autorises`. */
  requisId: string | null
  /** IDs qualifiés autorisés à signer. Vide = tout inspecteur qualifié (hydratation partielle). */
  autorises: string[]
  libelle: string
  mode: 'continuite' | 'equipe' | 'delegues'
  nom?: string
}

export const LIBELLES_CHECKLISTS_SIGNATURE: Record<ChecklistSignatureKind, string> = {
  standard: 'Checklist standard',
  suivi_ecarts: 'Suivi des écarts',
  pac: 'Mise en œuvre PAC',
}

export function signaturesChecklist(
  surveillance: Pick<Surveillance, 'signatures_checklist'>,
  kind: ChecklistSignatureKind,
): SignatureInfo[] {
  return (surveillance.signatures_checklist || []).filter(sig =>
    (sig.checklist || 'standard') === kind,
  )
}

/** Checklists réellement utilisées par la surveillance (les onglets vides sont ignorés). */
export function checklistsUtilisees(
  surveillance: Pick<Surveillance, 'aerodrome_id' | 'type' | 'portee' | 'checklist_hierarchy' | 'checklist_suivi_ecarts' | 'checklist_pac'>,
  ecarts?: readonly Ecart[] | null,
): ChecklistSignatureKind[] {
  // Source unique : le moteur de décision des checklists (mission, portée,
  // briques réellement renseignées, écarts actifs relevant PAC / Suivi).
  // Les onglets vides sans écart rattaché restent ignorés.
  const ecartsActifs = (ecarts || []).filter(
    e => e.aerodrome_id === surveillance.aerodrome_id && e.statut !== 'cloture',
  )
  return deciderChecklistsSurveillance({
    type: surveillance.type,
    portee: surveillance.portee,
    ecartsActifs,
    checklistsPersistees: {
      suivi_ecarts: (surveillance.checklist_suivi_ecarts?.items?.length ?? 0) > 0,
      pac: (surveillance.checklist_pac?.items?.length ?? 0) > 0,
    },
  }).utilisees as ChecklistSignatureKind[]
}

function estQualifie(id: string | undefined | null, ctx: ContexteSignaturesChecklist): boolean {
  if (!id) return false
  const compte = (ctx.utilisateurs || []).find(u => u.id === id)
  // Compte absent du store (hydratation partielle) : ne jamais exclure silencieusement.
  if (!compte) return true
  return qualiteCompte(ctx.inspecteurs || [], compte) !== 'observateur'
}

function nomCompte(id: string | undefined | null, ctx: ContexteSignaturesChecklist): string {
  if (!id) return ''
  const u = (ctx.utilisateurs || []).find(x => x.id === id)
  if (!u) return id
  return `${u.prenom || ''} ${u.nom || ''}`.trim() || u.email || id
}

export function delegationsQualifieesSurveillance(
  surveillanceId: string,
  ctx: ContexteSignaturesChecklist,
): string[] {
  return [...new Set(
    (ctx.delegations || [])
      .filter(d => d.surveillance_id === surveillanceId && d.assigne_a)
      .map(d => d.assigne_a)
      .filter(id => estQualifie(id, ctx)),
  )]
}

/** IDs qualifiés de l'équipe (chef, membres, délégués), observateurs exclus. */
export function identifiantsEquipeQualifies(
  surveillance: Pick<Surveillance, 'id' | 'chef_id' | 'equipe_ids'>,
  ctx: ContexteSignaturesChecklist,
): string[] {
  const delegues = delegationsQualifieesSurveillance(surveillance.id, ctx)
  return [...new Set([
    surveillance.chef_id,
    ...(surveillance.equipe_ids || []),
    ...delegues,
  ].filter(Boolean))]
    .filter(id => estQualifie(id, ctx))
}

/** Signataires requis pour la checklist standard (délégués + chef s'il y a délégation). */
export function signatairesRequisStandard(
  surveillance: Pick<Surveillance, 'id' | 'chef_id' | 'equipe_ids'>,
  ctx: ContexteSignaturesChecklist,
): string[] {
  const delegues = delegationsQualifieesSurveillance(surveillance.id, ctx)
  if (delegues.length === 0) return []
  const requis = [...delegues]
  if (surveillance.chef_id && !requis.includes(surveillance.chef_id) && estQualifie(surveillance.chef_id, ctx)) {
    requis.push(surveillance.chef_id)
  }
  return requis
}

/**
 * Signataire attendu pour une checklist de suivi / PAC.
 * L'inspecteur de continuité est prioritaire s'il est disponible et membre de
 * l'équipe (ou si aucune équipe n'est désignée). Sinon : chef / titulaire.
 */
export function resoudreSignataireChecklist(
  surveillance: Pick<Surveillance, 'id' | 'aerodrome_id' | 'chef_id' | 'equipe_ids' | 'type' | 'portee' | 'checklist_hierarchy' | 'checklist_suivi_ecarts' | 'checklist_pac'>,
  kind: ChecklistSignatureKind,
  ctx: ContexteSignaturesChecklist,
): SignataireAttendu {
  const equipe = identifiantsEquipeQualifies(surveillance, ctx)

  if (kind === 'standard') {
    const requis = signatairesRequisStandard(surveillance, ctx)
    return {
      requisId: null,
      autorises: requis.length > 0 ? requis : equipe,
      libelle: requis.length > 0
        ? 'les inspecteurs délégués qualifiés et le chef d’équipe'
        : 'un inspecteur titulaire ou principal de l’équipe',
      mode: requis.length > 0 ? 'delegues' : 'equipe',
    }
  }

  const continuite = determinerInspecteurContinuiteSuivi({
    aerodromeId: surveillance.aerodrome_id,
    ecarts: ctx.ecarts,
    utilisateurs: ctx.utilisateurs,
    inspecteurs: ctx.inspecteurs,
  })
  const continuiteDansEquipe = !!continuite && (
    equipe.length === 0 ? estQualifie(continuite.userId, ctx) : equipe.includes(continuite.userId)
  )
  if (continuite?.disponible && continuiteDansEquipe) {
    return {
      requisId: continuite.userId,
      autorises: [continuite.userId],
      libelle: `${continuite.nom} — continuité du suivi`,
      mode: 'continuite',
      nom: continuite.nom,
    }
  }

  const chefQualifie = !!surveillance.chef_id && equipe.includes(surveillance.chef_id)
  const nomChef = chefQualifie ? nomCompte(surveillance.chef_id, ctx) : undefined
  return {
    requisId: null,
    autorises: equipe,
    libelle: chefQualifie
      ? `${nomChef} (chef d’équipe) ou un inspecteur titulaire/principal de l’équipe`
      : 'un inspecteur titulaire ou principal de l’équipe',
    mode: 'equipe',
    nom: nomChef,
  }
}

export function signatureAutorisee(attendu: SignataireAttendu, signerId: string | undefined | null): boolean {
  if (!signerId) return false
  if (attendu.requisId) return attendu.requisId === signerId
  if (attendu.autorises.length > 0) return attendu.autorises.includes(signerId)
  return true
}

export function estChecklistSignee(
  surveillance: Pick<Surveillance, 'id' | 'aerodrome_id' | 'chef_id' | 'equipe_ids' | 'type' | 'portee' | 'checklist_hierarchy' | 'checklist_suivi_ecarts' | 'checklist_pac' | 'signatures_checklist'>,
  kind: ChecklistSignatureKind,
  ctx: ContexteSignaturesChecklist,
): boolean {
  const signatures = signaturesChecklist(surveillance, kind)
  if (signatures.length === 0) return false

  if (kind === 'standard') {
    const requis = signatairesRequisStandard(surveillance, ctx)
    if (requis.length === 0) return signatures.length > 0
    const signes = new Set(signatures.map(s => s.signataire_id))
    return requis.every(id => signes.has(id))
  }

  const attendu = resoudreSignataireChecklist(surveillance, kind, ctx)
  return signatures.some(s => signatureAutorisee(attendu, s.signataire_id))
}

export function estToutesChecklistsSignees(
  surveillance: Pick<Surveillance, 'id' | 'aerodrome_id' | 'chef_id' | 'equipe_ids' | 'type' | 'portee' | 'checklist_hierarchy' | 'checklist_suivi_ecarts' | 'checklist_pac' | 'signatures_checklist'>,
  ctx: ContexteSignaturesChecklist,
): boolean {
  return checklistsUtilisees(surveillance, ctx.ecarts).every(k => estChecklistSignee(surveillance, k, ctx))
}

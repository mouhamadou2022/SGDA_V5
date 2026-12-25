// lib/workflow/signaturesEcarts.ts
// Règles de complétude de la signature des écarts STANDARD (hors SGS).
// Source unique partagée par la navigation (choix Écarts/SGS) et les tests.
// Un écart standard n'est considéré signé que lorsque TOUS les délégués
// qualifiés (domaines non SGS, table delegations + planning) et le chef
// d'équipe ont signé — une signature partielle ne doit jamais suffire.

import { qualiteCompte } from '../domaines'

export interface DelegationEcartsLike {
  surveillance_id?: string | null
  domaine?: string | null
  assigne_a?: string | null
}

export interface PlanningEcartsLike {
  id?: string | null
  delegations?: Record<string, string> | null
}

export interface FicheQualiteLike {
  id?: string | null
  user_id?: string | null
  type?: string | null
  type_inspecteur?: string | null
}

export interface CompteQualiteLike {
  id?: string | null
  inspecteur_id?: string | null
  type?: string | null
  type_inspecteur?: string | null
  role?: string | null
  statut?: string | null
}

export interface SignatureEcartLike {
  signataire_id?: string | null
}

export interface SurveillanceEcartsLike {
  id: string
  chef_id?: string | null
  planning_id?: string | null
  signatures_ecarts?: readonly SignatureEcartLike[] | null
}

export interface ContexteSignaturesEcarts {
  utilisateurs?: readonly CompteQualiteLike[] | null
  inspecteurs?: readonly FicheQualiteLike[] | null
  delegations?: readonly DelegationEcartsLike[] | null
  plannings?: readonly PlanningEcartsLike[] | null
}

/**
 * Signataires requis pour les écarts standard :
 * - tous les délégués qualifiés de la table `delegations` hors domaine SGS ;
 * - les délégations du planning lié (legacy) ;
 * - le chef d'équipe dès lors que des domaines non SGS sont délégués.
 * Observateurs exclus (règle R3 / qualitéCompte).
 */
export function signatairesRequisEcartsStandard(
  surveillance: SurveillanceEcartsLike,
  ctx: ContexteSignaturesEcarts,
): string[] {
  const idsTable = (ctx.delegations || [])
    .filter(d => d.surveillance_id === surveillance.id)
    .filter(d => String(d.domaine || '').toUpperCase() !== 'SGS')
    .map(d => d.assigne_a)
    .filter((id): id is string => !!id)

  const planning = (ctx.plannings || []).find(p => p.id === surveillance.planning_id)
  const idsPlanning = Object.values(planning?.delegations || {}).filter(
    (id): id is string => !!id,
  )

  if (idsTable.length > 0 && surveillance.chef_id) idsTable.push(surveillance.chef_id)

  const candidats = [...new Set([...idsTable, ...idsPlanning])]
  return candidats.filter(id => {
    const compte = (ctx.utilisateurs || []).find(u => u.id === id)
    // Hydratation partielle : ne jamais exclure silencieusement un compte absent.
    if (!compte) return true
    return qualiteCompte(
      (ctx.inspecteurs || []) as Parameters<typeof qualiteCompte>[0],
      compte as Parameters<typeof qualiteCompte>[1],
    ) !== 'observateur'
  })
}

/**
 * Vrai si la partie standard des écarts est signée par tous les requis.
 * Sans délégation (aucun requis), une signature suffit.
 */
export function ecartsStandardSignes(
  surveillance: SurveillanceEcartsLike,
  ctx: ContexteSignaturesEcarts,
): boolean {
  const signatures = surveillance.signatures_ecarts || []
  if (signatures.length === 0) return false
  const requis = signatairesRequisEcartsStandard(surveillance, ctx)
  if (requis.length === 0) return true
  const signes = new Set(signatures.map(s => s.signataire_id).filter(Boolean))
  return requis.every(id => signes.has(id))
}

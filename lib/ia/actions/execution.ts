// lib/ia/actions/execution.ts
// Exécution côté client d'une action décidée par le serveur : confirmation
// humaine obligatoire pour toute écriture, puis appel du registre d'outils
// existant (stores inchangés — Phase 2). L'écriture serveur arrive en Phase 3.

'use client'

import { trouverOutil, type ContexteOutils } from '@/lib/ia/pilote/outils'
import type { StatutExecutionAction } from './types'

export interface ResultatExecutionActionIA {
  outil: string
  statut: StatutExecutionAction
  detail?: string
  resultat?: unknown
}

function analyserResultatOutil(brut: string): { erreur?: string; detail?: string; resultat?: unknown } {
  let resultat: any = null
  try { resultat = JSON.parse(brut) } catch { /* résultat non JSON */ }
  if (resultat && typeof resultat === 'object') {
    if (resultat.erreur) return { erreur: String(resultat.erreur), resultat }
    const detail = resultat.note
      || resultat.message
      || (resultat.fichier ? `Fichier généré : ${resultat.fichier}` : '')
      || (resultat.reference ? `Référence : ${resultat.reference}` : '')
    return { detail: detail ? String(detail) : undefined, resultat }
  }
  const texte = String(brut || '').trim()
  return { detail: texte.slice(0, 400) || undefined, resultat }
}

export async function executerPlanActionIA(params: {
  outil: string
  parametres: Record<string, string>
  confirmer: (outil: string, args: Record<string, unknown>) => Promise<boolean>
  contexte: ContexteOutils
  signal?: AbortSignal
}): Promise<ResultatExecutionActionIA> {
  const outil = trouverOutil(params.outil)
  if (!outil) {
    return { outil: params.outil, statut: 'erreur', detail: `Outil d’action inconnu : ${params.outil}.` }
  }
  if (params.signal?.aborted) {
    return { outil: outil.nom, statut: 'refusee', detail: 'Action interrompue.' }
  }
  const args: Record<string, unknown> = { ...params.parametres }
  if (outil.ecriture) {
    const confirme = await params.confirmer(outil.nom, args)
    if (params.signal?.aborted || !confirme) {
      return { outil: outil.nom, statut: 'refusee', detail: 'Action non confirmée.' }
    }
  }
  try {
    const brut = await outil.executer(args, params.contexte)
    const analyse = analyserResultatOutil(brut)
    if (analyse.erreur) {
      return { outil: outil.nom, statut: 'erreur', detail: analyse.erreur, resultat: analyse.resultat }
    }
    return { outil: outil.nom, statut: 'executee', detail: analyse.detail, resultat: analyse.resultat }
  } catch (erreur) {
    return {
      outil: outil.nom,
      statut: 'erreur',
      detail: (erreur as Error)?.message || 'Erreur d’exécution de l’action.',
    }
  }
}

/** Message final : texte du modèle (jamais codé en dur) + compte-rendu factuel d'exécution. */
export function composerMessageAction(params: {
  message?: string
  justification?: string
  outil: string
  statut: StatutExecutionAction
  detail?: string
}): string {
  const entete = (params.message || params.justification || '').trim()
  const statutLisible = params.statut === 'executee'
    ? 'exécutée'
    : params.statut === 'refusee'
      ? 'refusée (non exécutée)'
      : 'en erreur'
  const lignes = [
    ...(entete ? [entete, ''] : []),
    '---',
    `**Action AERORISQ :** ${params.outil} — ${statutLisible}`,
  ]
  if (params.detail) lignes.push(`**Détail :** ${params.detail}`)
  return lignes.join('\n').trim()
}

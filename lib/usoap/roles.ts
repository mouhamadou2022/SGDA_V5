// lib/usoap/roles.ts
// Contrôles de rôle du module USOAP CMA – AGA :
// - admin = superviseur / contrôleur qualité (validations et décisions) ;
// - inspector = contributeur AERORISQ (production, corrections, suggestions) ;
// - dg_anacim = lecture seule stratégique (API DG dédiée).

import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'

export function estAdminUsoap(acteur?: ActeurUsoap | null): boolean {
  return acteur?.role === 'admin'
}

export function estProducteurUsoap(acteur?: ActeurUsoap | null): boolean {
  return acteur?.role === 'admin' || acteur?.role === 'inspector'
}

/** Lève une erreur 403 si l'acteur n'est pas administrateur ANACIM. */
export function exigerAdminUsoap(acteur: ActeurUsoap): void {
  if (!estAdminUsoap(acteur)) {
    throw new ErreurUsoap(
      'Action de contrôle ou de validation réservée à l’administrateur ANACIM. Utilisez une contribution (correction, suggestion ou demande de preuve).',
      403,
      'VALIDATION_ADMIN_REQUISE',
    )
  }
}

/** Lève une erreur 403 si l'acteur n'est ni admin ni inspecteur. */
export function exigerProducteurUsoap(acteur: ActeurUsoap): void {
  if (!estProducteurUsoap(acteur)) {
    throw new ErreurUsoap('Action réservée aux rôles admin et inspector.', 403, 'ROLE_INSUFFISANT')
  }
}

/** Étapes PAC dont la validation est réservée à l'admin (4, 5, 6). */
export const ETAPES_PAC_VALIDATION_ADMIN = [
  'mise_en_oeuvre_demontree',
  'efficacite_verifiee',
  'deficience_resolue',
] as const

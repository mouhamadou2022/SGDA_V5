// lib/ia/capacites/contexteApplicationStore.ts
// Accès Zustand pour le contexte application (client uniquement).
'use client'

import { useAppStore } from '@/lib/store'
import {
  construireContexteApplication,
  type ContexteApplication,
  type EtatApplicationDonnees,
} from './contexteApplication'

export function construireContexteApplicationDepuisStore(question: string, role?: string): ContexteApplication {
  const etat = useAppStore.getState() as unknown as EtatApplicationDonnees
  // Les dossiers techniques sont strictement réservés à admin/inspector.
  const peutVoirDossiers = role === 'admin' || role === 'inspector'
  return construireContexteApplication(question, {
    aerodromes: etat.aerodromes,
    profilsRisque: etat.profilsRisque,
    ecarts: etat.ecarts,
    surveillances: etat.surveillances,
    plannings: etat.plannings,
    certifications: etat.certifications,
    homologations: etat.homologations,
    evenements: etat.evenements,
    dossiers: peutVoirDossiers ? etat.dossiers : undefined,
    formations: etat.formations,
  })
}

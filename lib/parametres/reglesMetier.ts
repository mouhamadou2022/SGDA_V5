// lib/parametres/reglesMetier.ts — Règles métier paramétrables par l'admin
// (charge de travail, délais des écarts & PAC, calibration, planification).
// Les valeurs par défaut reproduisent exactement les constantes historiques :
// aucun comportement ne change tant que l'admin n'a pas modifié un réglage.
// Stocké dans app_settings (clé `regles_metier`) + cache localStorage.

import { NIVEAUX_RISQUE_ECART } from '../config'

export type NiveauEcart = 'critique' | 'eleve' | 'moyen' | 'faible'

export interface DelaisNiveauEcart {
  delai_pac: number
  delai_regularisation: number
  delai_evaluation_pac: number
  delai_evaluation_preuves: number
}

export interface ReglesMetier {
  charge: {
    heuresParJour: number
    joursOuvresParMois: number
    seuilAlerteCharge: number
    seuilSurchargeSurveillancesMois: number
  }
  ecarts: {
    delais: Record<NiveauEcart, DelaisNiveauEcart>
  }
  calibration: {
    seuilMae: number
    seuilBiais: number
    couvertureMin: number
  }
  planning: {
    anticipationRenouvellementCertificationJours: number
    dureeRenouvellementCertificationJours: number
    /** Plafond de missions de surveillance par aérodrome et par exercice. */
    maxMissionsParAerodromeAn: number
    /** Score minimal de pertinence (0-100) pour proposer une mission. */
    seuilPertinenceMin: number
    /** Deux propositions d'un même aérodrome à moins de X jours sont fusionnées. */
    fenetreFusionJours: number
  }
  exemptions: {
    /** Nombre maximal de demandes d'exemption par dossier (défaut 5). */
    nombreMaxDemandes: number
  }
}

export const REGLES_METIER_SETTING_KEY = 'regles_metier'
export const REGLES_METIER_STORAGE_KEY = 'sgda-regles-metier'

function delaisDepuisConfig(): Record<NiveauEcart, DelaisNiveauEcart> {
  const copie = {} as Record<NiveauEcart, DelaisNiveauEcart>
  for (const niveau of ['critique', 'eleve', 'moyen', 'faible'] as const) {
    const d = NIVEAUX_RISQUE_ECART[niveau]
    copie[niveau] = {
      delai_pac: d.delai_pac,
      delai_regularisation: d.delai_regularisation,
      delai_evaluation_pac: d.delai_evaluation_pac,
      delai_evaluation_preuves: d.delai_evaluation_preuves,
    }
  }
  return copie
}

export const DEFAULT_REGLES_METIER: ReglesMetier = {
  charge: {
    heuresParJour: 7,
    joursOuvresParMois: 22,
    seuilAlerteCharge: 80,
    seuilSurchargeSurveillancesMois: 4,
  },
  ecarts: {
    delais: delaisDepuisConfig(),
  },
  calibration: {
    seuilMae: 10,
    seuilBiais: 5,
    couvertureMin: 85,
  },
  planning: {
    anticipationRenouvellementCertificationJours: 120,
    dureeRenouvellementCertificationJours: 5,
    maxMissionsParAerodromeAn: 3,
    seuilPertinenceMin: 45,
    fenetreFusionJours: 45,
  },
  exemptions: {
    nombreMaxDemandes: 5,
  },
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* valeurs par défaut */ }
  }
  return {}
}

function nombre(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

function borner(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)))
}

export function normaliserReglesMetier(raw: unknown): ReglesMetier {
  const r = asRecord(raw)
  const charge = asRecord(r.charge)
  const ecarts = asRecord(r.ecarts)
  const delaisRaw = asRecord(ecarts.delais)
  const calibration = asRecord(r.calibration)
  const planning = asRecord(r.planning)
  const exemptions = asRecord(r.exemptions)

  const delais = {} as Record<NiveauEcart, DelaisNiveauEcart>
  for (const niveau of ['critique', 'eleve', 'moyen', 'faible'] as const) {
    const d = asRecord(delaisRaw[niveau])
    const def = DEFAULT_REGLES_METIER.ecarts.delais[niveau]
    delais[niveau] = {
      delai_pac: borner(nombre(d.delai_pac, def.delai_pac), 1, 365),
      delai_regularisation: borner(nombre(d.delai_regularisation, def.delai_regularisation), 1, 365),
      delai_evaluation_pac: borner(nombre(d.delai_evaluation_pac, def.delai_evaluation_pac), 1, 365),
      delai_evaluation_preuves: borner(nombre(d.delai_evaluation_preuves, def.delai_evaluation_preuves), 1, 365),
    }
  }

  return {
    charge: {
      heuresParJour: borner(nombre(charge.heuresParJour, DEFAULT_REGLES_METIER.charge.heuresParJour), 1, 12),
      joursOuvresParMois: borner(nombre(charge.joursOuvresParMois, DEFAULT_REGLES_METIER.charge.joursOuvresParMois), 10, 31),
      seuilAlerteCharge: borner(nombre(charge.seuilAlerteCharge, DEFAULT_REGLES_METIER.charge.seuilAlerteCharge), 50, 100),
      seuilSurchargeSurveillancesMois: borner(nombre(charge.seuilSurchargeSurveillancesMois, DEFAULT_REGLES_METIER.charge.seuilSurchargeSurveillancesMois), 1, 30),
    },
    ecarts: { delais },
    calibration: {
      seuilMae: borner(nombre(calibration.seuilMae, DEFAULT_REGLES_METIER.calibration.seuilMae), 1, 50),
      seuilBiais: borner(nombre(calibration.seuilBiais, DEFAULT_REGLES_METIER.calibration.seuilBiais), 1, 30),
      couvertureMin: borner(nombre(calibration.couvertureMin, DEFAULT_REGLES_METIER.calibration.couvertureMin), 50, 99),
    },
    planning: {
      anticipationRenouvellementCertificationJours: borner(
        nombre(planning.anticipationRenouvellementCertificationJours, DEFAULT_REGLES_METIER.planning.anticipationRenouvellementCertificationJours), 30, 365),
      dureeRenouvellementCertificationJours: borner(
        nombre(planning.dureeRenouvellementCertificationJours, DEFAULT_REGLES_METIER.planning.dureeRenouvellementCertificationJours), 1, 30),
      maxMissionsParAerodromeAn: borner(
        nombre(planning.maxMissionsParAerodromeAn, DEFAULT_REGLES_METIER.planning.maxMissionsParAerodromeAn), 1, 12),
      seuilPertinenceMin: borner(
        nombre(planning.seuilPertinenceMin, DEFAULT_REGLES_METIER.planning.seuilPertinenceMin), 0, 100),
      fenetreFusionJours: borner(
        nombre(planning.fenetreFusionJours, DEFAULT_REGLES_METIER.planning.fenetreFusionJours), 0, 180),
    },
    exemptions: {
      nombreMaxDemandes: borner(
        nombre(exemptions.nombreMaxDemandes, DEFAULT_REGLES_METIER.exemptions.nombreMaxDemandes), 1, 50),
    },
  }
}

export function validerReglesMetier(regles: ReglesMetier): string[] {
  const erreurs: string[] = []
  const c = regles.charge
  if (!Number.isFinite(c.heuresParJour) || c.heuresParJour < 1 || c.heuresParJour > 12) {
    erreurs.push('Les heures travaillées par jour doivent être comprises entre 1 et 12.')
  }
  if (!Number.isFinite(c.joursOuvresParMois) || c.joursOuvresParMois < 10 || c.joursOuvresParMois > 31) {
    erreurs.push('Les jours ouvrés par mois doivent être compris entre 10 et 31.')
  }
  if (!Number.isFinite(c.seuilAlerteCharge) || c.seuilAlerteCharge < 50 || c.seuilAlerteCharge > 100) {
    erreurs.push('Le seuil d’alerte de charge doit être compris entre 50 et 100 %.')
  }
  if (!Number.isFinite(c.seuilSurchargeSurveillancesMois) || c.seuilSurchargeSurveillancesMois < 1 || c.seuilSurchargeSurveillancesMois > 30) {
    erreurs.push('Le seuil de surcharge (surveillances/mois) doit être compris entre 1 et 30.')
  }
  for (const niveau of ['critique', 'eleve', 'moyen', 'faible'] as const) {
    const d = regles.ecarts.delais[niveau]
    for (const [cle, valeur] of Object.entries(d)) {
      if (!Number.isFinite(valeur) || valeur < 1 || valeur > 365) {
        erreurs.push(`Délai ${cle} (${niveau}) invalide : entre 1 et 365 jours.`)
      }
    }
  }
  if (!Number.isFinite(regles.calibration.seuilMae) || regles.calibration.seuilMae < 1 || regles.calibration.seuilMae > 50) {
    erreurs.push('Le seuil MAE doit être compris entre 1 et 50.')
  }
  if (!Number.isFinite(regles.calibration.seuilBiais) || regles.calibration.seuilBiais < 1 || regles.calibration.seuilBiais > 30) {
    erreurs.push('Le seuil de biais doit être compris entre 1 et 30.')
  }
  if (!Number.isFinite(regles.calibration.couvertureMin) || regles.calibration.couvertureMin < 50 || regles.calibration.couvertureMin > 99) {
    erreurs.push('La couverture minimale IC95 doit être comprise entre 50 et 99 %.')
  }
  for (const [cle, valeur] of Object.entries(regles.planning)) {
    const max = cle === 'maxMissionsParAerodromeAn' ? 12
      : cle === 'seuilPertinenceMin' ? 100
      : cle === 'fenetreFusionJours' ? 180
      : 365
    const min = cle === 'fenetreFusionJours' || cle === 'seuilPertinenceMin' ? 0 : 1
    if (!Number.isFinite(valeur) || valeur < min || valeur > max) {
      erreurs.push(`Paramètre de planification ${cle} invalide.`)
    }
  }
  if (!Number.isFinite(regles.exemptions?.nombreMaxDemandes)
    || regles.exemptions.nombreMaxDemandes < 1
    || regles.exemptions.nombreMaxDemandes > 50) {
    erreurs.push('Le nombre maximal de demandes d’exemption par dossier doit être compris entre 1 et 50.')
  }
  return erreurs
}

function copieDefautsRegles(): ReglesMetier {
  return normaliserReglesMetier(DEFAULT_REGLES_METIER)
}

export function lireReglesMetierCache(): ReglesMetier {
  if (typeof window === 'undefined') return copieDefautsRegles()
  try {
    const raw = window.localStorage.getItem(REGLES_METIER_STORAGE_KEY)
    if (!raw) return copieDefautsRegles()
    return normaliserReglesMetier(JSON.parse(raw))
  } catch {
    return copieDefautsRegles()
  }
}

let courant: ReglesMetier = lireReglesMetierCache()

function recomputeCurrent(next: ReglesMetier) {
  courant = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(REGLES_METIER_STORAGE_KEY, JSON.stringify(next))
    } catch { /* stockage indisponible */ }
  }
}

export function appliquerReglesMetier(raw: unknown): ReglesMetier {
  const next = normaliserReglesMetier(raw)
  recomputeCurrent(next)
  return next
}

export function ecrireReglesMetierCache(regles: ReglesMetier): void {
  recomputeCurrent(normaliserReglesMetier(regles))
}

/** Lecture rapide (sans coût) par les moteurs et écrans métier. */
export function lireReglesMetier(): ReglesMetier {
  return courant
}

export function getDelaisNiveauxRisqueEcart(): Record<NiveauEcart, DelaisNiveauEcart> {
  return courant.ecarts.delais
}

/** Nombre maximal de demandes d'exemption autorisées par dossier (défaut 5). */
export function getNombreMaxDemandesExemption(): number {
  return courant.exemptions.nombreMaxDemandes
}

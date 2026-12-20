// lib/ia/gateway/politique.ts
// Catalogue des tâches IA + résolution de la politique de routage/confidentialité.
// Serveur uniquement (les routes API appellent executerTacheIA).

import type {
  DefinitionTacheIA,
  NiveauConfidentialite,
  PolitiqueTacheIA,
  TacheIA,
} from './types'

export const CATALOGUE_TACHES_IA: Record<TacheIA, DefinitionTacheIA> = {
  assistant_public: {
    id: 'assistant_public',
    libelle: 'Assistant public du portail Invité',
    confidentialite: 'public',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  supervision_publique: {
    id: 'supervision_publique',
    libelle: 'Synthèse publique de supervision',
    confidentialite: 'public',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  quiz_public: {
    id: 'quiz_public',
    libelle: 'Quiz éducatif public',
    confidentialite: 'public',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  chat_interne: {
    id: 'chat_interne',
    libelle: 'Chat interne AERORISQ (contexte métier résumé)',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  copilote_document: {
    id: 'copilote_document',
    libelle: 'Copilote Inspecteur (documents joints)',
    confidentialite: 'confidentiel',
    localFirstDefaut: true,
    cloudAutoriseDefaut: false,
  },
  redaction_ecart: {
    id: 'redaction_ecart',
    libelle: 'Rédaction / reformulation d’écart',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  analyse_risque: {
    id: 'analyse_risque',
    libelle: 'Analyse de profil de risque',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  analyse_evenement: {
    id: 'analyse_evenement',
    libelle: 'Analyse d’événement de sécurité',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  synthese_risque: {
    id: 'synthese_risque',
    libelle: 'Synthèse de risque',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  recommandations: {
    id: 'recommandations',
    libelle: 'Recommandations et points de vigilance',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  bowtie: {
    id: 'bowtie',
    libelle: 'Analyse Bow-Tie',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  plan_actions: {
    id: 'plan_actions',
    libelle: 'Plan d’actions inspecteur',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  rapport_surveillance: {
    id: 'rapport_surveillance',
    libelle: 'Rapport de surveillance',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  certification: {
    id: 'certification',
    libelle: 'Certification / homologation',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  checklist: {
    id: 'checklist',
    libelle: 'Checklist terrain',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  registre: {
    id: 'registre',
    libelle: 'Registre réglementaire',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  generation_contenu: {
    id: 'generation_contenu',
    libelle: 'Génération de contenu / document',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  analyse_generique: {
    id: 'analyse_generique',
    libelle: 'Analyse IA générique',
    confidentialite: 'interne',
    localFirstDefaut: true,
    cloudAutoriseDefaut: true,
  },
  transcription_audio: {
    id: 'transcription_audio',
    libelle: 'Transcription audio (dictée)',
    confidentialite: 'confidentiel',
    localFirstDefaut: true,
    cloudAutoriseDefaut: false,
  },
}

export const TACHES_IA = Object.keys(CATALOGUE_TACHES_IA) as TacheIA[]

const AGENT_VERS_TACHE: Record<string, TacheIA> = {
  assistant: 'chat_interne',
  risk: 'analyse_risque',
  ecart: 'redaction_ecart',
  rapport: 'rapport_surveillance',
  registre: 'registre',
  certification: 'certification',
  checklist: 'checklist',
  inspecteur: 'analyse_generique',
  copilote: 'copilote_document',
  suggestionML: 'analyse_generique',
}

export function estTacheIA(valeur: unknown): valeur is TacheIA {
  return typeof valeur === 'string' && Object.prototype.hasOwnProperty.call(CATALOGUE_TACHES_IA, valeur)
}

export function normaliserTache(valeur: unknown): TacheIA | undefined {
  return estTacheIA(valeur) ? valeur : undefined
}

export function tacheDepuisRequete(tache: unknown, agentId?: unknown): TacheIA {
  const explicite = normaliserTache(tache)
  if (explicite) return explicite
  if (typeof agentId === 'string' && AGENT_VERS_TACHE[agentId]) {
    return AGENT_VERS_TACHE[agentId]
  }
  return 'analyse_generique'
}

function envBool(valeur: string | undefined, defaut: boolean): boolean {
  if (valeur === undefined || valeur.trim() === '') return defaut
  const v = valeur.trim().toLowerCase()
  if (['true', '1', 'oui', 'yes', 'on'].includes(v)) return true
  if (['false', '0', 'non', 'no', 'off'].includes(v)) return false
  return defaut
}

function lireListe(valeur: string | undefined): string[] | undefined {
  if (!valeur) return undefined
  const items = valeur
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
  return items.length > 0 ? items : undefined
}

function normaliserConfidentialite(valeur: string | undefined): NiveauConfidentialite | undefined {
  if (!valeur) return undefined
  const v = valeur.trim().toLowerCase()
  if (v === 'public' || v === 'interne' || v === 'confidentiel') return v
  return undefined
}

export interface OptionsPolitique {
  agentId?: string
  env?: Record<string, string | undefined>
}

/**
 * Résout la politique d'exécution d'une tâche IA.
 *
 * Gouvernance (kill switches) :
 *  - SGDA_IA_DISABLED=true / IA_GATEWAY_DISABLED=true : coupe toute l'IA.
 *  - IA_GATEWAY_DISABLED_TASKS=chat_interne,checklist : coupe des tâches.
 *  - IA_GATEWAY_DISABLED_AGENTS=risk,ecart : coupe des agents.
 *
 * Souveraineté :
 *  - local-first par défaut (SGDA_LOCAL_FIRST=false pour inverser).
 *  - le cloud n'est appelé que si un provider est explicitement activé
 *    (IA_ENABLE_* côté providers) ET si la politique de la tâche l'autorise.
 *  - confidentialité : public = cloud ok ; interne = cloud ok sauf
 *    IA_GATEWAY_ALLOW_INTERNAL_CLOUD=false ; confidentiel = cloud bloqué sauf
 *    IA_GATEWAY_ALLOW_CONFIDENTIEL_CLOUD=true (ou tâche dans IA_GATEWAY_CLOUD_TASKS).
 *  - overrides : IA_GATEWAY_LOCAL_ONLY=true / IA_GATEWAY_LOCAL_ONLY_TASKS,
 *    IA_GATEWAY_CLOUD_TASKS, IA_GATEWAY_PROVIDERS / IA_GATEWAY_PROVIDERS_<TACHE>.
 */
export function resoudrePolitiqueTache(
  tache: TacheIA,
  options: OptionsPolitique = {},
): PolitiqueTacheIA {
  const env = options.env ?? process.env
  const definition = CATALOGUE_TACHES_IA[tache] ?? CATALOGUE_TACHES_IA.analyse_generique

  const overrideConf = normaliserConfidentialite(
    env[`IA_GATEWAY_CONFIDENTIALITE_${tache.toUpperCase()}`],
  )
  const confidentialite = overrideConf ?? definition.confidentialite

  const localFirst = envBool(env.SGDA_LOCAL_FIRST, definition.localFirstDefaut)

  let cloudAutorise: boolean
  let motifCloud: string
  if (confidentialite === 'public') {
    cloudAutorise = true
    motifCloud = 'tâche publique : cloud autorisé si un provider est explicitement activé'
  } else if (confidentialite === 'interne') {
    cloudAutorise = envBool(env.IA_GATEWAY_ALLOW_INTERNAL_CLOUD, true)
    motifCloud = cloudAutorise
      ? 'tâche interne : cloud autorisé (provider explicitement activé requis)'
      : 'tâche interne : cloud bloqué par IA_GATEWAY_ALLOW_INTERNAL_CLOUD=false'
  } else {
    // Le niveau confidentiel est bloqué par défaut, y compris si le niveau a
    // été forcé par override sur une tâche initialement interne.
    cloudAutorise = envBool(env.IA_GATEWAY_ALLOW_CONFIDENTIEL_CLOUD, false)
    motifCloud = cloudAutorise
      ? 'tâche confidentielle : cloud explicitement autorisé (IA_GATEWAY_ALLOW_CONFIDENTIEL_CLOUD=true)'
      : 'tâche confidentielle : cloud bloqué (local uniquement ; IA_GATEWAY_ALLOW_CONFIDENTIEL_CLOUD=true pour autoriser)'
  }

  const tachesCloud = lireListe(env.IA_GATEWAY_CLOUD_TASKS)
  if (tachesCloud?.includes(tache.toLowerCase())) {
    cloudAutorise = true
    motifCloud = 'cloud explicitement autorisé pour cette tâche (IA_GATEWAY_CLOUD_TASKS)'
  }

  if (envBool(env.IA_GATEWAY_LOCAL_ONLY, false)) {
    cloudAutorise = false
    motifCloud = 'cloud désactivé globalement (IA_GATEWAY_LOCAL_ONLY=true)'
  }
  const tachesLocalOnly = lireListe(env.IA_GATEWAY_LOCAL_ONLY_TASKS)
  if (tachesLocalOnly?.includes(tache.toLowerCase())) {
    cloudAutorise = false
    motifCloud = 'cloud désactivé pour cette tâche (IA_GATEWAY_LOCAL_ONLY_TASKS)'
  }

  let providersAutorises = lireListe(env[`IA_GATEWAY_PROVIDERS_${tache.toUpperCase()}`])
  if (!providersAutorises) providersAutorises = lireListe(env.IA_GATEWAY_PROVIDERS)

  const globalDisabled = envBool(
    env.SGDA_IA_DISABLED ?? env.IA_GATEWAY_DISABLED,
    false,
  )
  const tachesDesactivees = lireListe(env.IA_GATEWAY_DISABLED_TASKS)
  const agentsDesactives = lireListe(env.IA_GATEWAY_DISABLED_AGENTS)
  const agentId = options.agentId?.trim()

  let desactivee = false
  let motifDesactivation: string | undefined
  if (globalDisabled) {
    desactivee = true
    motifDesactivation =
      'IA désactivée globalement (SGDA_IA_DISABLED=true / IA_GATEWAY_DISABLED=true). '
      + 'Les modules fonctionnent en mode déterministe sans IA.'
  } else if (tachesDesactivees?.includes(tache.toLowerCase())) {
    desactivee = true
    motifDesactivation = `Tâche IA désactivée par configuration : ${tache}`
  } else if (agentId && agentsDesactives?.includes(agentId.toLowerCase())) {
    desactivee = true
    motifDesactivation = `Agent IA désactivé par configuration : ${agentId}`
  }

  return {
    tache,
    libelle: definition.libelle,
    confidentialite,
    localFirst,
    cloudAutorise,
    providersAutorises,
    desactivee,
    motifDesactivation,
    motifCloud,
  }
}

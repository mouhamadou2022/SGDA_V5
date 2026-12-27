// lib/documents/rapportIA/redacteur.ts
// Rédaction IA d'un rapport : paquet de données réelles → AI Gateway (JSON
// structuré) → validation/normalisation. Le modèle ne calcule aucun chiffre.

'use client'

import { aiClient } from '@/lib/ia/aiClient'
import type { ProgressionIA } from '@/lib/ia/gateway/types'
import { extraireJsonObjet } from '@/lib/ia/actions/catalogue'
import {
  collecterPaquetRapport,
  collecterPaquetRapportDepuisStore,
  type DemandePaquetRapport,
  type PaquetDonneesRapport,
} from '@/lib/documents/rapports/donnees'
import {
  normaliserRapportIA,
  verifierExplicationsRapport,
  type RapportIANormalise,
} from '@/lib/documents/rapports/modele'
import { enrichirRapportAvecPaquet } from '@/lib/documents/rapports/moteurRapport'
import type { FormatRapportExport } from '@/lib/documents/rapports/modele'
import {
  construireMessageRedactionRapport,
  PROMPT_REDACTION_RAPPORT,
} from './prompt'

export interface OptionsRedactionRapport {
  paquet: PaquetDonneesRapport
  consigne?: string
  format?: FormatRapportExport
  redacteur?: string
  signal?: AbortSignal
  onProgression?: (progression: ProgressionIA) => void
}

export interface ResultatRedactionRapport {
  ok: boolean
  rapport?: RapportIANormalise
  error?: string
  code?: string
  modele?: string
  fournisseur?: string
  dureeMs?: number
}

const TACHE_RAPPORT = 'generation_contenu'

export async function redigerRapportIA(options: OptionsRedactionRapport): Promise<ResultatRedactionRapport> {
  const { paquet } = options
  const paquetEffectif: PaquetDonneesRapport = {
    ...paquet,
    ...(options.consigne ? { instruction: options.consigne } : {}),
  }
  const repli = {
    titre: paquet.metaSuggeree.titre,
    ...(paquet.metaSuggeree.sousTitre ? { sousTitre: paquet.metaSuggeree.sousTitre } : {}),
    ...(paquet.metaSuggeree.reference ? { reference: paquet.metaSuggeree.reference } : {}),
    date: new Date(paquet.dateDonnees).toLocaleDateString('fr-FR'),
    module: paquet.moduleLibelle,
    ...(paquet.metaSuggeree.aerodrome ? { aerodrome: paquet.metaSuggeree.aerodrome } : {}),
    ...(options.redacteur ? { redacteur: options.redacteur } : {}),
  }

  const appel = async (erreurPrecedente?: string) => aiClient.call({
    tache: TACHE_RAPPORT,
    agentId: 'rapport',
    systemPrompt: PROMPT_REDACTION_RAPPORT,
    userMessage: construireMessageRedactionRapport(paquetEffectif, {
      format: options.format,
      redacteur: options.redacteur,
      erreurPrecedente,
    }),
    temperature: 0.2,
    maxTokens: 6000,
    responseFormat: 'json_object',
    timeoutMs: 120000,
    signal: options.signal,
    ...(options.onProgression ? { onProgression: options.onProgression } : {}),
  })

  const premiere = await appel()
  if (premiere.annule || options.signal?.aborted) {
    return { ok: false, code: 'ANNULE', error: 'Requête annulée.' }
  }
  if (!premiere.ok || !premiere.content) {
    return {
      ok: false,
      code: 'IA_INDISPONIBLE',
      error: premiere.error || 'Rédaction IA indisponible.',
      ...(premiere.modele ? { modele: premiere.modele } : {}),
      ...(premiere.fournisseur ? { fournisseur: premiere.fournisseur } : {}),
      ...(premiere.dureeMs != null ? { dureeMs: premiere.dureeMs } : {}),
    }
  }

  let brut = extraireJsonObjet(premiere.content)
  let validation = brut
    ? normaliserRapportIA(brut, repli)
    : { ok: false as const, code: 'JSON_ILLISIBLE', message: 'Le modèle n’a pas renvoyé un objet JSON exploitable.' }
  let rapportValide: RapportIANormalise | null = validation.ok ? validation.rapport : null
  const erreurQualite = validation.ok
    ? verifierExplicationsRapport(validation.rapport)
    : validation.message

  // Une seule tentative de correction si le JSON/structure est invalide ou si
  // des données ne sont pas suffisamment expliquées.
  if (!rapportValide || erreurQualite) {
    const seconde = await appel(erreurQualite || undefined)
    if (seconde.annule || options.signal?.aborted) {
      return { ok: false, code: 'ANNULE', error: 'Requête annulée.' }
    }
    if (seconde.ok && seconde.content) {
      brut = extraireJsonObjet(seconde.content)
      const validation2 = brut
        ? normaliserRapportIA(brut, repli)
        : { ok: false as const, code: 'JSON_ILLISIBLE', message: 'Le modèle n’a pas renvoyé un objet JSON exploitable.' }
      if (validation2.ok) {
        const erreur2 = verifierExplicationsRapport(validation2.rapport)
        if (!erreur2 || !rapportValide) rapportValide = validation2.rapport
        if (!erreur2) {
          // Rapport conforme : on le retient.
        }
      } else if (!rapportValide) {
        validation = validation2
      }
    }
  }

  if (!rapportValide) {
    const code = validation.ok ? 'QUALITE_INSUFFISANTE' : validation.code
    const message = validation.ok
      ? (erreurQualite || 'Le rapport ne respecte pas les règles d’explication des données.')
      : validation.message
    return {
      ok: false,
      code,
      error: message,
      ...(premiere.modele ? { modele: premiere.modele } : {}),
      ...(premiere.fournisseur ? { fournisseur: premiere.fournisseur } : {}),
      ...(premiere.dureeMs != null ? { dureeMs: premiere.dureeMs } : {}),
    }
  }

  // Moteur unique : garantit les graphiques (≥ 2 quand les données le permettent)
  // et l'analyse approfondie (tendances, vigilances, orientations) dans tous les
  // modules, sans jamais écraser les blocs rédigés par l'IA.
  const rapportEnrichi = enrichirRapportAvecPaquet(rapportValide, paquetEffectif)

  return {
    ok: true,
    rapport: rapportEnrichi,
    ...(premiere.modele ? { modele: premiere.modele } : {}),
    ...(premiere.fournisseur ? { fournisseur: premiere.fournisseur } : {}),
    ...(premiere.dureeMs != null ? { dureeMs: premiere.dureeMs } : {}),
  }
}

/** Collecte le paquet réel depuis le store puis rédige le rapport. */
export async function redigerRapportDepuisContexte(params: DemandePaquetRapport & {
  format?: FormatRapportExport
  redacteur?: string
  signal?: AbortSignal
  onProgression?: (progression: ProgressionIA) => void
}): Promise<ResultatRedactionRapport> {
  const paquet = await collecterPaquetRapportDepuisStore({
    module: params.module,
    aerodromeId: params.aerodromeId,
    surveillanceId: params.surveillanceId,
    instruction: params.instruction,
    date: params.date,
  })
  return redigerRapportIA({
    paquet,
    consigne: params.instruction,
    format: params.format,
    redacteur: params.redacteur,
    signal: params.signal,
    onProgression: params.onProgression,
  })
}

/** Rédaction depuis un état fourni (tests / usages hors store). */
export async function redigerRapportDepuisEtat(
  demande: DemandePaquetRapport,
  etat: Parameters<typeof collecterPaquetRapport>[1],
  options: Omit<OptionsRedactionRapport, 'paquet'> = {},
): Promise<ResultatRedactionRapport> {
  const paquet = collecterPaquetRapport(demande, etat)
  return redigerRapportIA({ paquet, ...options })
}

// lib/ia/orchestrateur/planificateur.ts
// Planificateur pur de l'AERORISQ AI Orchestrator.
// Ne définit AUCUN nouveau modèle ni nouvel agent :
//  - les agents viennent de `agentCatalogue` (source unique du registre) ;
//  - les modèles viennent de `modelOrchestrator` (sélection parmi l'existant) ;
//  - les tâches viennent du catalogue `AI Gateway` existant.
// Module pur, synchrone, testable (aucun appel réseau).

import { findAgent } from '@/lib/ia/registry/agentCatalogue'
import { modelOrchestrator } from '@/lib/ia/engines/modelOrchestrator'
import { CATALOGUE_TACHES_IA } from '@/lib/ia/gateway/politique'
import type { TacheIA } from '@/lib/ia/gateway/types'
import { retirerDiacritiques } from '@/lib/domaines'
import {
  resoudreSkills,
  type OptionsResolutionSkills,
} from '@/lib/ia/skills/resolution'
import type { CandidatSkill, NiveauComplexite } from '@/lib/ia/skills/types'
import { outilsMcpPourIntention } from './outilsIntention'
import type {
  DemandeOrchestrateur,
  EtapePlanOrchestrateur,
  IntentionOrchestrateur,
  PlanOrchestrationIA,
  SkillPlanifie,
} from './typesTaches'

interface ConfigurationIntention {
  agentPrincipal: string
  agentsAssocies: string[]
  tacheGateway: TacheIA
  ragRequis: boolean
  libelle: string
}

// Table de routage uniquement : pointe vers les agents et tâches existants.
const ROUTAGE_INTENTIONS: Record<IntentionOrchestrateur, ConfigurationIntention> = {
  risque: {
    agentPrincipal: 'risk',
    agentsAssocies: ['inspecteur', 'suggestionML'],
    tacheGateway: 'analyse_risque',
    ragRequis: false,
    libelle: 'Analyse de risque / profil C1-C5',
  },
  ecart: {
    agentPrincipal: 'ecart',
    agentsAssocies: ['checklist', 'risk'],
    tacheGateway: 'redaction_ecart',
    ragRequis: true,
    libelle: 'Écarts, PAC et preuves',
  },
  surveillance: {
    agentPrincipal: 'rapport',
    agentsAssocies: ['checklist', 'ecart'],
    tacheGateway: 'rapport_surveillance',
    ragRequis: false,
    libelle: 'Surveillance et rapport',
  },
  planning: {
    agentPrincipal: 'inspecteur',
    agentsAssocies: ['suggestionML', 'assistant'],
    tacheGateway: 'chat_interne',
    ragRequis: false,
    libelle: 'Planning et programmation',
  },
  certification: {
    agentPrincipal: 'certification',
    agentsAssocies: ['registre'],
    tacheGateway: 'certification',
    ragRequis: true,
    libelle: 'Certification',
  },
  homologation: {
    agentPrincipal: 'certification',
    agentsAssocies: ['registre'],
    tacheGateway: 'certification',
    ragRequis: true,
    libelle: 'Homologation',
  },
  checklist: {
    agentPrincipal: 'checklist',
    agentsAssocies: ['inspecteur'],
    tacheGateway: 'checklist',
    ragRequis: false,
    libelle: 'Checklist terrain',
  },
  registre: {
    agentPrincipal: 'registre',
    agentsAssocies: ['certification'],
    tacheGateway: 'registre',
    ragRequis: true,
    libelle: 'Registre réglementaire',
  },
  evenement: {
    agentPrincipal: 'inspecteur',
    agentsAssocies: ['risk', 'ecart'],
    tacheGateway: 'analyse_evenement',
    ragRequis: true,
    libelle: 'Événement de sécurité',
  },
  dossier: {
    agentPrincipal: 'assistant',
    agentsAssocies: ['inspecteur', 'registre'],
    tacheGateway: 'analyse_generique',
    ragRequis: true,
    libelle: 'Dossiers techniques',
  },
  formation: {
    agentPrincipal: 'registre',
    agentsAssocies: ['inspecteur'],
    tacheGateway: 'analyse_generique',
    ragRequis: false,
    libelle: 'Formation et compétences',
  },
  dg: {
    agentPrincipal: 'inspecteur',
    agentsAssocies: ['risk', 'suggestionML'],
    tacheGateway: 'synthese_risque',
    ragRequis: false,
    libelle: 'Cockpit stratégique DG (lecture seule)',
  },
  portail: {
    agentPrincipal: 'assistant',
    agentsAssocies: ['registre'],
    tacheGateway: 'chat_interne',
    ragRequis: false,
    libelle: 'Portail exploitant',
  },
  document: {
    agentPrincipal: 'assistant',
    agentsAssocies: ['registre'],
    tacheGateway: 'analyse_generique',
    ragRequis: true,
    libelle: 'Analyse documentaire',
  },
  general: {
    agentPrincipal: 'assistant',
    agentsAssocies: ['inspecteur'],
    tacheGateway: 'chat_interne',
    ragRequis: false,
    libelle: 'Demande générale',
  },
}

export const INTENTIONS_ORCHESTRATEUR = Object.keys(ROUTAGE_INTENTIONS) as IntentionOrchestrateur[]

export function estIntentionOrchestrateur(valeur: unknown): valeur is IntentionOrchestrateur {
  return typeof valeur === 'string'
    && Object.prototype.hasOwnProperty.call(ROUTAGE_INTENTIONS, valeur)
}

function normaliser(texte: string): string {
  return retirerDiacritiques((texte || '').toLowerCase())
}

/**
 * Classification déterministe de l'intention (mots-clés normalisés).
 * L'ordre est significatif : les intentions les plus spécifiques d'abord.
 */
export function classifierIntention(requete: string): IntentionOrchestrateur {
  const q = normaliser(requete)
  if (!q.trim()) return 'general'

  if (/\b(homologation|homologations|homologuer)\b/.test(q)) return 'homologation'
  if (/\b(certifications?|certifier|agrement|decision d'homologation|lettre officielle)\b/.test(q)) return 'certification'
  if (/\b(ecarts?|pac|plan d'action|action corrective|preuve|non-conformite|non conformite)\b/.test(q)) return 'ecart'
  if (/\b(checklists?|item|sa\/ns|resultat attendu|question de controle)\b/.test(q)) return 'checklist'
  if (/\b(evenement|evenements|incident|accident|collision|incursion|anomalie)\b/.test(q)) return 'evenement'
  if (/\b(dossier|dossiers|instruction)\b/.test(q)) return 'dossier'
  if (/\b(formation|formations|competence|competences|habilite|habilitation|besoin en formation)\b/.test(q)) return 'formation'
  if (/\b(plannings?|planifie|planifier|programme|programmer|programmation|calendrier|mission a programmer)\b/.test(q)) return 'planning'
  if (/\b(registres?|reglementation|reglementaire|ras\s*\d+|annexe\s*\d+|oaci|norme|texte)\b/.test(q)) return 'registre'
  if (/\b(surveillances?|inspection|rapport de surveillance|rapport)\b/.test(q)) return 'surveillance'
  if (/\b(risques?|score|profil|c1|c2|c3|c4|c5|maturite|sgs|prediction|tendance)\b/.test(q)) return 'risque'
  if (/\b(portail exploitant|espace exploitant|portail de l'exploitant|mes echeances|mes ecarts|mon aerodrome)\b/.test(q)) return 'portail'
  if (/\b(dg|directeur general|direction generale|synthese nationale|cockpit strategique|portail dg)\b/.test(q)) return 'dg'
  if (/\b(documents?|fichier|pdf|piece jointe|kit inspecteur|kit)\b/.test(q)) return 'document'
  return 'general'
}

/**
 * Construit le plan d'orchestration : agent principal existant, tâche gateway
 * existante, RAG si nécessaire, sélection du modèle existant (si profil fourni)
 * et validation humaine obligatoire.
 */
export function planifierOrchestrationIA(
  demande: DemandeOrchestrateur,
  optionsSkills?: OptionsResolutionSkills & {
    skillsActifs?: CandidatSkill[]
    complexite?: NiveauComplexite
    limiteSkills?: number
  },
): PlanOrchestrationIA {
  const requete = (demande.requete || '').trim()
  const intention = estIntentionOrchestrateur(demande.intention)
    ? demande.intention
    : classifierIntention(requete)
  const config = ROUTAGE_INTENTIONS[intention]

  const agentPrincipal = findAgent(config.agentPrincipal) ?? findAgent('assistant')!
  const agentsAssocies = config.agentsAssocies
    .map(id => findAgent(id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a))

  const ragRequis = demande.utiliserRag ?? config.ragRequis

  // Réutilise le modelOrchestrator existant (aucun nouveau modèle défini).
  const modeleAnalyse = demande.profil
    ? modelOrchestrator.selectModel({
        profil: demande.profil,
        entityType: typeof demande.contexte?.type_entite === 'string'
          ? demande.contexte.type_entite
          : undefined,
        historicalLength: typeof demande.contexte?.historicalLength === 'number'
          ? demande.contexte.historicalLength
          : 0,
        hasEvents: Boolean(demande.contexte?.hasEvents),
        hasEcarts: Boolean(demande.contexte?.hasEcarts),
      })
    : undefined

  const etapes: EtapePlanOrchestrateur[] = [
    {
      id: 'contexte',
      libelle: 'Cadrage de la demande',
      type: 'contexte',
      description: `Intention détectée : ${config.libelle}. Agent existant ciblé : ${agentPrincipal.nom}.`,
      agentId: agentPrincipal.id,
    },
  ]

  const outilsPrevus = outilsMcpPourIntention(intention)
  if (outilsPrevus.length > 0) {
    etapes.push({
      id: 'outils',
      libelle: 'Consultation des données SGDA (lecture seule)',
      type: 'outil',
      description: `Outils MCP candidats (soumis au flag, à l’activation et à l’allowlist de rôle) : ${outilsPrevus.join(', ')}.`,
      outil: outilsPrevus.join(', '),
    })
  }

  if (ragRequis) {
    etapes.push({
      id: 'rag',
      libelle: 'Recherche réglementaire (Knowledge Layer)',
      type: 'rag',
      description: 'Interroge le RAG hybride existant (BM25 + trigrammes + embeddings locaux optionnels) et cite les extraits du Kit.',
    })
  }

  if (modeleAnalyse) {
    etapes.push({
      id: 'modele',
      libelle: 'Sélection du modèle existant (modelOrchestrator)',
      type: 'modele',
      description: `Modèle retenu : ${modeleAnalyse.selected} (confiance ${modeleAnalyse.confidence}) — ${modeleAnalyse.reason}.`,
    })
  }

  etapes.push({
    id: 'gateway',
    libelle: 'Exécution via AI Gateway souverain',
    type: 'gateway',
    description: `Appel de la tâche « ${config.tacheGateway} » avec l'identité de l'agent « ${agentPrincipal.id} » (local-first, confidentialité, journalisation).`,
    agentId: agentPrincipal.id,
    tacheIA: config.tacheGateway,
  })

  etapes.push({
    id: 'validation',
    libelle: 'Validation humaine obligatoire',
    type: 'validation',
    description: 'L’orchestrateur produit une aide à la décision : aucune écriture, clôture, certification ou sanction n’est décidée automatiquement.',
  })

  const raisons: string[] = [
    `Intention « ${intention} » classée par mots-clés (${config.libelle}).`,
    `Agent principal existant : ${agentPrincipal.nom} (${agentPrincipal.id}).`,
  ]
  if (agentsAssocies.length > 0) {
    raisons.push(`Agents existants complémentaires : ${agentsAssocies.map(a => a.nom).join(', ')}.`)
  }
  if (outilsPrevus.length > 0) raisons.push(`Données SGDA mobilisables en lecture seule : ${outilsPrevus.join(', ')}.`)
  if (ragRequis) raisons.push('Contexte réglementaire requis : recherche Knowledge Layer activée.')
  if (modeleAnalyse) {
    raisons.push(`Modèle existant sélectionné par modelOrchestrator : ${modeleAnalyse.selected} (confiance ${modeleAnalyse.confidence}).`)
  }
  raisons.push('Validation humaine obligatoire avant toute action réglementaire.')

  const confidentialiteTache = CATALOGUE_TACHES_IA[config.tacheGateway].confidentialite
  let skillsPlanifies: SkillPlanifie[] | undefined
  if (optionsSkills?.skillsActifs && optionsSkills.skillsActifs.length > 0) {
    const resolution = resoudreSkills(
      {
        requete,
        intention,
        tacheGateway: config.tacheGateway,
        confidentialiteTache,
        complexite: optionsSkills.complexite,
        limite: optionsSkills.limiteSkills,
      },
      optionsSkills.skillsActifs,
      { strategie: optionsSkills.strategie, limites: optionsSkills.limites },
    )
    if (resolution.selections.length > 0) {
      const parId = new Map(optionsSkills.skillsActifs.map(s => [s.id, s]))
      const retenus = resolution.selections
        .map(selection => {
          const candidat = parId.get(selection.id)
          return candidat
            ? { id: candidat.id, nom: candidat.nom, version: selection.version, empreinte: candidat.empreinte }
            : null
        })
        .filter((s): s is SkillPlanifie => Boolean(s))
      if (retenus.length > 0) {
        skillsPlanifies = retenus
        raisons.push(`Compétences AERORISQ mobilisées : ${retenus.map(s => `${s.id} (v${s.version})`).join(', ')}.`)
      }
    }
  }

  return {
    intention,
    agentPrincipal,
    agentsAssocies,
    tacheGateway: config.tacheGateway,
    confidentialiteTache,
    ragRequis,
    modeleAnalyse,
    etapes,
    ...(skillsPlanifies ? { skills: skillsPlanifies } : {}),
    validationHumaineRequise: true,
    raisons,
  }
}

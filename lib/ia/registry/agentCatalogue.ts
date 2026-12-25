// lib/ia/registry/agentCatalogue.ts
// Catalogue pur des agents IA (métadonnées uniquement, sans import des
// singletons clients). Permet au serveur (AI Orchestrator) de router vers les
// agents existants sans embarquer les modules React/Zustand.
// Source unique : `agentRegistry.ts` ré-exporte ce catalogue.

import type { AgentDefinition } from './types'

export const AGENT_REGISTRY: AgentDefinition[] = [
  {
    id: 'assistant',
    slug: 'assistantAgent',
    nom: 'Assistant conversationnel',
    description: 'Discussion, aide contextuelle et suggestions proactives.',
    capacite: 'general',
    icone: 'Bot',
  },
  {
    id: 'risk',
    slug: 'riskAgent',
    nom: 'Profil de risque',
    description: 'Analyse quantitative C1-C5, narratif IA et comparaison multi-aérodromes.',
    capacite: 'general',
    icone: 'Gauge',
  },
  {
    id: 'ecart',
    slug: 'ecartAgent',
    nom: 'Écarts & PAC',
    description: 'Évaluation PAC, actions correctives, vérification des preuves, prioritisation.',
    capacite: 'ecart',
    icone: 'AlertTriangle',
  },
  {
    id: 'rapport',
    slug: 'reportAgent',
    nom: 'Rapport de surveillance',
    description: 'Analyse, génération et comparaison des rapports.',
    capacite: 'rapport',
    icone: 'FileText',
  },
  {
    id: 'registre',
    slug: 'registreAgent',
    nom: 'Registre réglementaire',
    description: 'Recherche sémantique, impact réglementaire et besoins en formation.',
    capacite: 'general',
    icone: 'BookOpen',
  },
  {
    id: 'certification',
    slug: 'certificationAgent',
    nom: 'Certification & homologation',
    description: 'Analyse des processus, blocages, suggestions de phases et lettres.',
    capacite: 'certification',
    icone: 'BadgeCheck',
  },
  {
    id: 'checklist',
    slug: 'checklistAgent',
    nom: 'Checklist terrain',
    description: 'Items prioritaires, patterns récurrents et prédictions de résultats.',
    capacite: 'checklist',
    icone: 'ClipboardCheck',
  },
  {
    id: 'inspecteur',
    slug: 'inspecteurVirtuel',
    nom: 'Inspecteur virtuel AERORISQ',
    description: 'Supervision globale : analyse AERORISQ, évaluation SGS, directives et guides.',
    capacite: 'general',
    icone: 'ShieldCheck',
  },
  {
    id: 'suggestionML',
    slug: 'suggestionMLAgent',
    nom: 'Recommandation ML',
    description: 'Prédiction du type et du timing des surveillances, modèle auto-apprenant.',
    capacite: 'general',
    icone: 'AerorisqMark',
  },
]

export const findAgent = (id: string): AgentDefinition | undefined =>
  AGENT_REGISTRY.find(a => a.id === id)

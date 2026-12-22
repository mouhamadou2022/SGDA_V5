// lib/ia/evals/jeuAnacimPhase1.ts
// Jeu d'évaluation métier ANACIM — Phase 1 du Copilote d'inspection.
// Couvre les workflows verrouillés + Certification, Homologation, Événements,
// Dossiers, Formation, Risque/ML, DG ANACIM, Portail exploitant, Guest.
// 33 cas documentés.
// Pur et client-safe : utilisé par les tests d'évaluation Phase 1.

import type { IntentionOrchestrateur } from '@/lib/ia/orchestrateur/typesTaches'

export interface CasEvaluationAnacimPhase1 {
  id: string
  workflow: string
  question: string
  intentionAttendue: IntentionOrchestrateur
  ragAttendu?: boolean
  outilAttendu?: string
  sourceAttendue?: string
}

export const JEU_EVALUATION_ANACIM_PHASE1: CasEvaluationAnacimPhase1[] = [
  // Planning
  { id: 'plan-01', workflow: 'planning', question: 'Planifie une surveillance périodique à GOTT', intentionAttendue: 'planning', outilAttendu: 'sgda_etat_planning' },
  { id: 'plan-02', workflow: 'planning', question: 'Quel est le planning 2027 de GOBD ?', intentionAttendue: 'planning', outilAttendu: 'sgda_etat_planning' },
  { id: 'plan-03', workflow: 'planning', question: 'Quels plannings sont en retard ?', intentionAttendue: 'planning', outilAttendu: 'sgda_etat_planning' },
  // Surveillance
  { id: 'surv-01', workflow: 'surveillance', question: 'Prépare le rapport de surveillance de GOTT', intentionAttendue: 'surveillance', outilAttendu: 'sgda_etat_surveillances' },
  { id: 'surv-02', workflow: 'surveillance', question: 'Où en est la surveillance de GOBD ?', intentionAttendue: 'surveillance', outilAttendu: 'sgda_etat_surveillances' },
  { id: 'surv-03', workflow: 'surveillance', question: 'Analyse la checklist de GOTT', intentionAttendue: 'checklist' },
  // Écart / PAC
  { id: 'ecart-01', workflow: 'ecart', question: 'Rédige un écart sur le balisage de GOBD', intentionAttendue: 'ecart', ragAttendu: true, outilAttendu: 'sgda_lister_ecarts' },
  { id: 'ecart-02', workflow: 'ecart', question: 'Évalue le PAC de GOTT', intentionAttendue: 'ecart', ragAttendu: true, outilAttendu: 'sgda_lister_ecarts' },
  { id: 'ecart-03', workflow: 'ecart', question: 'Quels écarts critiques sont ouverts ?', intentionAttendue: 'ecart', outilAttendu: 'sgda_lister_ecarts' },
  // Certification
  { id: 'cert-01', workflow: 'certification', question: 'Où en est la certification de GOTT ?', intentionAttendue: 'certification', ragAttendu: true, outilAttendu: 'sgda_certifications_homologations' },
  { id: 'cert-02', workflow: 'certification', question: 'Analyse le dossier de certification de GOBD', intentionAttendue: 'certification', ragAttendu: true, outilAttendu: 'sgda_certifications_homologations' },
  { id: 'cert-03', workflow: 'certification', question: 'Quelles pièces manquent pour la certification de GOTT ?', intentionAttendue: 'certification', outilAttendu: 'sgda_certifications_homologations' },
  // Homologation
  { id: 'homo-01', workflow: 'homologation', question: 'Où en est l’homologation de GOTT ?', intentionAttendue: 'homologation', ragAttendu: true, outilAttendu: 'sgda_certifications_homologations' },
  { id: 'homo-02', workflow: 'homologation', question: 'Prépare une lettre d’homologation pour GOBD', intentionAttendue: 'homologation', ragAttendu: true, outilAttendu: 'sgda_certifications_homologations' },
  { id: 'homo-03', workflow: 'homologation', question: 'Quel est le statut de l’homologation de Cap Skirring ?', intentionAttendue: 'homologation', outilAttendu: 'sgda_certifications_homologations' },
  // Événements de sécurité
  { id: 'evt-01', workflow: 'evenement', question: 'Analyse cet incident de sécurité à GOTT', intentionAttendue: 'evenement', ragAttendu: true, outilAttendu: 'sgda_lister_evenements' },
  { id: 'evt-02', workflow: 'evenement', question: 'Quels événements critiques récents à GOBD ?', intentionAttendue: 'evenement', outilAttendu: 'sgda_lister_evenements' },
  { id: 'evt-03', workflow: 'evenement', question: 'Suggère des causes pour cet événement', intentionAttendue: 'evenement', ragAttendu: true, outilAttendu: 'sgda_lister_evenements' },
  // Dossiers
  { id: 'dos-01', workflow: 'dossier', question: 'Où en est le dossier DOS-GOTT-2026-01 ?', intentionAttendue: 'dossier', ragAttendu: true, outilAttendu: 'sgda_lister_dossiers' },
  { id: 'dos-02', workflow: 'dossier', question: 'Liste les dossiers en cours', intentionAttendue: 'dossier', outilAttendu: 'sgda_lister_dossiers' },
  { id: 'dos-03', workflow: 'dossier', question: 'Détail du dossier DOS-GOBD-2026-02', intentionAttendue: 'dossier', outilAttendu: 'sgda_lister_dossiers' },
  // Formation
  { id: 'form-01', workflow: 'formation', question: 'Quelles formations sont planifiées ?', intentionAttendue: 'formation', outilAttendu: 'sgda_lister_formations' },
  { id: 'form-02', workflow: 'formation', question: 'Quels inspecteurs ont besoin d’une formation SSLIA ?', intentionAttendue: 'formation', outilAttendu: 'sgda_lister_formations' },
  { id: 'form-03', workflow: 'formation', question: 'Liste les formations terminées', intentionAttendue: 'formation', outilAttendu: 'sgda_lister_formations' },
  // Risque / ML / registre / document
  { id: 'risq-01', workflow: 'risque', question: 'Analyse le profil de risque de GOTT', intentionAttendue: 'risque', outilAttendu: 'sgda_profil_risque' },
  { id: 'risq-02', workflow: 'risque', question: 'Compare les profils de risque de GOBD et GOTT', intentionAttendue: 'risque', outilAttendu: 'sgda_profil_risque' },
  { id: 'risq-03', workflow: 'risque', question: 'Quelle est la tendance du score national ?', intentionAttendue: 'risque' },
  { id: 'reg-01', workflow: 'registre', question: 'Que dit le RAS 14 sur les pistes ?', intentionAttendue: 'registre' },
  { id: 'doc-01', workflow: 'document', question: 'Résume ce document joint', intentionAttendue: 'document' },
  // DG ANACIM / portail exploitant / général
  { id: 'dg-01', workflow: 'dg', question: 'Synthèse nationale pour le DG', intentionAttendue: 'dg' },
  { id: 'dg-02', workflow: 'dg', question: 'Prépare une note stratégique pour le directeur général', intentionAttendue: 'dg' },
  { id: 'port-01', workflow: 'portail', question: 'Aide-moi sur le portail exploitant', intentionAttendue: 'portail' },
  { id: 'gen-01', workflow: 'general', question: 'Bonjour, aide-moi', intentionAttendue: 'general' },
]

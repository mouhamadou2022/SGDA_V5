// lib/moduleCatalog.ts — Catalogue lisible des modules (libellés, rôles).
// Sert aux paramètres « modules par utilisateur » sans dupliquer les règles de
// navigation de AppNav. Les permissions restent définies dans lib/config.ts.

import { modulesPourRole } from './config'

export interface ModuleCatalogEntry {
  id: string
  label: string
  group: string
  roles: readonly string[]
}

export const MODULE_CATALOG: readonly ModuleCatalogEntry[] = [
  { id: 'dashboard', label: 'Tableau de Bord', group: 'Pilotage', roles: ['admin', 'inspector', 'dg_anacim', 'dg_operator', 'focal_operator', 'staff_operator', 'guest'] },
  { id: 'aerodromes', label: 'Aérodromes', group: 'Référentiels', roles: ['admin', 'inspector', 'dg_operator'] },
  { id: 'certification', label: 'Certification', group: 'Référentiels', roles: ['admin', 'inspector'] },
  { id: 'homologation', label: 'Homologation', group: 'Référentiels', roles: ['admin', 'inspector'] },
  { id: 'planning', label: 'Planning', group: 'Surveillance', roles: ['admin', 'inspector'] },
  { id: 'surveillance', label: 'Surveillance', group: 'Surveillance', roles: ['admin', 'inspector'] },
  { id: 'plans-actions', label: 'Écarts & PAC', group: 'Surveillance', roles: ['admin', 'inspector'] },
  { id: 'usoap-aga', label: 'USOAP CMA – AGA', group: 'Surveillance', roles: ['admin', 'inspector'] },
  { id: 'registres', label: 'Registres', group: 'Ressources', roles: ['admin', 'inspector'] },
  { id: 'dossiers', label: 'Dossiers', group: 'Ressources', roles: ['admin', 'inspector'] },
  { id: 'formation', label: 'Formation', group: 'Ressources', roles: ['admin', 'inspector'] },
  { id: 'kit', label: 'Kit Inspecteur', group: 'Ressources', roles: ['admin', 'inspector'] },
  { id: 'evenements', label: 'Événements', group: 'Surveillance', roles: ['admin', 'inspector'] },
  { id: 'enquetes', label: 'Enquêtes', group: 'Surveillance', roles: ['admin', 'inspector'] },
  { id: 'messagerie', label: 'Messagerie', group: 'Échanges', roles: ['admin', 'inspector'] },
  { id: 'risque', label: 'Profil Risque', group: 'Analyse', roles: ['admin', 'inspector', 'focal_operator'] },
  { id: 'charge', label: 'Charge Travail', group: 'Analyse', roles: ['admin', 'inspector'] },
  { id: 'ml-monitoring', label: 'ML Monitoring', group: 'Analyse', roles: ['admin', 'inspector'] },
  { id: 'agents', label: 'AERORISQ WORKPLACE', group: 'Analyse', roles: ['admin', 'inspector', 'dg_anacim', 'guest'] },
  { id: 'utilisateurs', label: 'Utilisateurs', group: 'Administration', roles: ['admin'] },
  { id: 'audit', label: 'Journal Audit', group: 'Administration', roles: ['admin'] },
  { id: 'codes', label: "Codes d'Accès", group: 'Administration', roles: ['admin'] },
  { id: 'parametres', label: 'Paramètres', group: 'Administration', roles: ['admin', 'inspector', 'dg_anacim', 'dg_operator', 'focal_operator', 'staff_operator', 'guest'] },
  { id: 'dg-pilotage-securite', label: 'Pilotage Sécurité', group: 'Pilotage', roles: ['dg_anacim'] },
  { id: 'dg-conformite-controle', label: 'Conformité & Contrôle', group: 'Pilotage', roles: ['dg_anacim'] },
  { id: 'dg-decisions-impact', label: 'Décisions & Impact', group: 'Pilotage', roles: ['dg_anacim'] },
  { id: 'dg-usoap-aga', label: 'Pilotage stratégique USOAP CMA – AGA', group: 'Pilotage', roles: ['dg_anacim'] },
  { id: 'signatures', label: 'Signatures DG', group: 'Pilotage', roles: ['dg_anacim'] },
  { id: 'operator-dashboard', label: 'Mon Dashboard', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'operator-situation-securite', label: 'Situation Sécurité', group: 'Portail exploitant', roles: ['dg_operator'] },
  { id: 'operator-conformite-echeances', label: 'Conformité & Échéances', group: 'Portail exploitant', roles: ['dg_operator'] },
  { id: 'operator-impact-decisions', label: 'Impact & Décisions', group: 'Portail exploitant', roles: ['dg_operator'] },
  { id: 'operator-planning', label: 'Mon Planning', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'operator-ecarts', label: 'Écarts & PAC', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'operator-certification', label: 'Certification', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'operator-homologation', label: 'Homologation', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'operator-evenements', label: 'Événements', group: 'Portail exploitant', roles: ['focal_operator', 'staff_operator'] },
  { id: 'operator-documentations', label: 'Kit Références', group: 'Ressources', roles: ['focal_operator', 'staff_operator', 'guest'] },
  { id: 'operator-enquetes', label: 'Enquêtes', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'operator-archives', label: 'Archives', group: 'Ressources', roles: ['focal_operator'] },
  { id: 'operator-messagerie', label: 'Messagerie', group: 'Échanges', roles: ['dg_operator', 'focal_operator', 'staff_operator'] },
  { id: 'operator-self-assessment', label: 'Auto-évaluation', group: 'Portail exploitant', roles: ['focal_operator'] },
  { id: 'staff-dashboard', label: 'Mon Aérodrome', group: 'Pilotage', roles: ['staff_operator'] },
  { id: 'guest-dashboard', label: 'Consultation', group: 'Pilotage', roles: ['guest'] },
  { id: 'operator-pac-consolide', label: 'PAC (Consolidation)', group: 'Portail exploitant', roles: ['focal_operator'] },
] as const

export const MODULE_IDS: string[] = MODULE_CATALOG.map(m => m.id)
export const MODULES_PROTEGES = ['dashboard', 'parametres'] as const

export function libelleModule(id: string): string {
  return MODULE_CATALOG.find(m => m.id === id)?.label || id
}

/** Modules proposés à un rôle donné (catalogue lisible, sans les alias dashboard). */
export function modulesPourUtilisateur(role?: string | null): ModuleCatalogEntry[] {
  if (!role) return []
  const ids = modulesPourRole(role)
  if (ids.includes('*')) {
    return MODULE_CATALOG.filter(m => m.roles.includes('admin'))
  }
  return MODULE_CATALOG.filter(m => ids.includes(m.id))
}

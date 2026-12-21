// lib/ia/mcp/catalogue.ts
// Catalogue des outils MCP AERORISQ (L2) — LECTURE SEULE.
// Source unique des définitions (nom, description, schéma d'entrée).
// L'activation réelle et l'allowlist de rôles sont stockées en base
// (`ia_mcp_tools`) et contrôlées à chaque appel.
// Un outil ne peut jamais être ouvert au-delà de `rolesMax` (fail-safe).

import { ROLES_MCP_AUTORISES, type DefinitionOutilMcp, type RoleMcp } from './types'

export const OUTILS_MCP: DefinitionOutilMcp[] = [
  {
    nom: 'sgda_lister_aerodromes',
    titre: 'Lister les aérodromes',
    description: 'Liste les aérodromes du réseau ANACIM avec score de risque, niveau et maturité SGS (filtres optionnels type, region, limite).',
    ecriture: false,
    rolesMax: ['admin', 'inspector', 'dg_anacim'],
    schemaEntree: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'international ou national (optionnel)' },
        region: { type: 'string', description: 'Région (optionnel)' },
        limite: { type: 'number', description: 'Maximum de résultats (1 à 30, défaut 15)' },
      },
      additionalProperties: false,
    },
  },
  {
    nom: 'sgda_profil_risque',
    titre: 'Profil de risque d’un site',
    description: 'Retourne le profil de risque C1-C5, le score global, le niveau, la tendance et le nombre d’écarts ouverts pour un aérodrome (code OACI ou nom).',
    ecriture: false,
    rolesMax: ['admin', 'inspector', 'dg_anacim'],
    schemaEntree: {
      type: 'object',
      properties: {
        site: { type: 'string', description: 'Code OACI ou nom de l’aérodrome' },
      },
      required: ['site'],
      additionalProperties: false,
    },
  },
  {
    nom: 'sgda_lister_ecarts',
    titre: 'Lister les écarts ouverts',
    description: 'Liste les écarts non clôturés (site, gravité et limite optionnels), triés par gravité.',
    ecriture: false,
    rolesMax: ['admin', 'inspector', 'dg_anacim'],
    schemaEntree: {
      type: 'object',
      properties: {
        site: { type: 'string', description: 'Code OACI ou nom (optionnel)' },
        gravite: { type: 'string', description: 'critique, eleve, moyen, faible (optionnel)' },
        limite: { type: 'number', description: 'Maximum de résultats (1 à 50, défaut 15)' },
      },
      additionalProperties: false,
    },
  },
  {
    nom: 'sgda_etat_surveillances',
    titre: 'État des surveillances',
    description: 'Liste les surveillances (site et statut optionnels) avec type, dates et statut.',
    ecriture: false,
    rolesMax: ['admin', 'inspector', 'dg_anacim'],
    schemaEntree: {
      type: 'object',
      properties: {
        site: { type: 'string', description: 'Code OACI ou nom (optionnel)' },
        statut: { type: 'string', description: 'Statut de surveillance (optionnel)' },
        limite: { type: 'number', description: 'Maximum de résultats (1 à 50, défaut 15)' },
      },
      additionalProperties: false,
    },
  },
  {
    nom: 'sgda_lister_dossiers',
    titre: 'Lister les dossiers',
    description: 'Liste les dossiers techniques avec référence, titre, catégorie, statut, progression et date limite.',
    ecriture: false,
    // Les dossiers sont internes admin/inspecteur (RLS dossiers_select) :
    // jamais ouverts à dg_anacim ni aux exploitants.
    rolesMax: ['admin', 'inspector'],
    schemaEntree: {
      type: 'object',
      properties: {
        statut: { type: 'string', description: 'en_attente, en_cours, termine, archive (optionnel)' },
        categorie: { type: 'string', description: 'Catégorie de dossier (optionnel)' },
        limite: { type: 'number', description: 'Maximum de résultats (1 à 50, défaut 15)' },
      },
      additionalProperties: false,
    },
  },
]

export function estOutilMcpConnu(nom: unknown): nom is string {
  return typeof nom === 'string' && OUTILS_MCP.some(o => o.nom === nom)
}

export function definitionOutilMcp(nom: string): DefinitionOutilMcp | undefined {
  return OUTILS_MCP.find(o => o.nom === nom)
}

export function estRoleMcp(valeur: unknown): valeur is RoleMcp {
  return typeof valeur === 'string'
    && (ROLES_MCP_AUTORISES as readonly string[]).includes(valeur)
}

export function normaliserRolesMcp(valeurs: unknown): RoleMcp[] {
  if (!Array.isArray(valeurs)) return []
  const uniques: RoleMcp[] = []
  for (const valeur of valeurs) {
    if (estRoleMcp(valeur) && !uniques.includes(valeur)) uniques.push(valeur)
  }
  return uniques.sort((a, b) => ROLES_MCP_AUTORISES.indexOf(a) - ROLES_MCP_AUTORISES.indexOf(b))
}

/**
 * Restreint une allowlist demandée au périmètre maximal de l'outil.
 * Retourne toujours un sous-ensemble de `rolesMax` : impossible d'élargir.
 */
export function rolesMcpAutorisesMax(nom: string, valeurs: unknown): RoleMcp[] {
  const definition = definitionOutilMcp(nom)
  if (!definition) return []
  return normaliserRolesMcp(valeurs).filter(role => definition.rolesMax.includes(role))
}

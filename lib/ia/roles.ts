// lib/ia/roles.ts
// Périmètre d'accès à l'IA AERORISQ.
//
// Décision métier ANACIM : l'IA générative (Copilote, orchestrateur, analyse,
// synthèse, actions assistées, MCP, corrections) est réservée aux agents de
// l'ANACIM :
//   - admin     : usage complet + gouvernance ;
//   - inspector : usage opérationnel + corrections ;
//   - dg_anacim : consultation / lecture seule.
//
// Les rôles exploitants (dg_operator, focal_operator, staff_operator) n'ont
// pas accès aux endpoints IA : ils conservent leurs workflows métier et
// soumettent eux-mêmes leurs preuves, PAC et formulaires. En cas d'accident
// ou d'incident, l'ANACIM ne doit ni produire ni se substituer aux actions de
// l'exploitant (« juge et partie »).
//
// Ce garde-fou est appliqué côté serveur par requireAuth(..., ROLES_IA_ANACIM)
// sur toutes les routes /api/ia/* et /api/ai/*.

export const ROLES_IA_ANACIM = ['admin', 'inspector', 'dg_anacim'] as const

/** Rôles autorisés à modifier la mémoire d'apprentissage / les corrections. */
export const ROLES_IA_CORRECTIONS = ['admin', 'inspector'] as const

/** Rôles autorisés à exécuter une action IA (écriture soumise à confirmation). */
export const ROLES_IA_ACTIONS = ['admin', 'inspector'] as const

# AERORISQ — Périmètre d’accès à l’IA par rôle

> **Décision ANACIM (22/12/2026)** : l’IA AERORISQ reste côté ANACIM. Les exploitants ne disposent pas d’IA générative ni d’assistant conversationnel ; ils conservent leurs workflows métier existants et soumettent eux-mêmes leurs preuves, PAC et formulaires.

## Rôles autorisés

| Rôle | Accès IA | Détail |
|---|---|---|
| `admin` | Complet + gouvernance | Copilote, orchestrateur, MCP, actions avec confirmation, corrections, Skills/Agents/MCP |
| `inspector` | Opérationnel | Copilote, orchestrateur, MCP, actions avec confirmation, corrections |
| `dg_anacim` | Lecture seule | Copilote/orchestrateur filtré (agrégats/statuts autorisés, jamais de dossiers détaillés), aucune correction ni action |
| `dg_operator`, `focal_operator`, `staff_operator` | **Aucun** | Portail exploitant inchangé : soumission preuves/PAC/formulaires, consultation, messagerie |
| `guest` | Portail public existant uniquement | Assistant public d’accueil (`/api/aerorisq/assistant`) et vue découverte ; aucun endpoint `/api/ia/*` ni `/api/ai/*` |

## Raison métier

En cas d’accident ou d’incident, l’ANACIM ne doit pas être « juge et partie » en produisant l’IA ou les actions à la place de l’exploitant. L’exploitant doit soumettre lui-même ses preuves, PAC et réponses ; l’ANACIM analyse, contrôle et décide.

## Application technique

- Constantes centrales : `lib/ia/roles.ts` (`ROLES_IA_ANACIM`, `ROLES_IA_CORRECTIONS`, `ROLES_IA_ACTIONS`).
- Toutes les routes `app/api/ia/**` et `app/api/ai/**` appellent `requireAuth(request, …)` avec une liste de rôles explicite ; aucune route IA n’est ouverte à un rôle exploitant.
- Un refus de rôle renvoie `403` avec `code: 'ROLE_NON_AUTORISE'`. Le client `aiClient` traite ce code comme un refus déterministe et retombe immédiatement sur le texte déterministe (pas de retry).
- Les cartes « langage clair » de la vue exploitant restent fonctionnelles avec leur **fallback déterministe** (aucun appel IA). L’endpoint de collecte de feedback `/api/aerorisq/langage-clair` reste inchangé pour les fonctionnalités existantes.
- Garde-fou automatisé : `lib/__tests__/iaRolesAcces.test.ts` vérifie qu’aucune route IA n’utilise `requireAuth` sans rôle et qu’aucun rôle exploitant n’y figure.

## Non-régression

- Aucun changement des workflows verrouillés (Planning, Surveillance, Écart) ni du Portail exploitant.
- Aucune écriture IA nouvelle.
- Les vues exploitant continuent d’afficher les textes déterministes et les actions de soumission existantes.

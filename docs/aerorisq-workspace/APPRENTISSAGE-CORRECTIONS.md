# AERORISQ — Apprentissage par les corrections utilisateurs

> **Statut** : Phase 2 — livrée le 22/12/2026.
> **Principe** : l’utilisateur corrige une réponse du Copilote ; la correction validée est mémorisée puis réinjectée en few-shot ciblé dans les réponses futures. Contrôlée, traçable et réversible par un administrateur.

---

## 1. Parcours utilisateur

1. Dans le **Copilote Inspecteur**, l’inspecteur ou l’administrateur clique sur 👎 sous une réponse.
2. Il saisit la correction attendue puis **« Envoyer la correction »**.
3. La correction est enregistrée dans `ia_corrections` avec :
   - la question d’origine,
   - la réponse IA initiale,
   - la correction attendue,
   - le module (`agent-copilote`), l’agent (`copilote`), l’intention et l’aérodrome éventuels,
   - l’auteur et son rôle.
4. La correction est **active immédiatement** (rôles de confiance `admin`/`inspector`), avec possibilité pour un admin de la **rejeter**, la **réactiver** ou la **supprimer**.
5. Le DG ANACIM reste en lecture seule : il ne peut pas soumettre de correction.

## 2. Injection dans les prompts

- **Orchestrateur** (`lib/ia/orchestrateur/orchestrateurTaches.ts`) : chargement des corrections validées via `chargerMemoireCorrections`, sélection des plus pertinentes pour la question/intention/aérodrome, injection d’un bloc `[MÉMOIRE DE CORRECTIONS VALIDÉES]` dans le prompt système.
- **Chemin de repli / pièces jointes** (`/api/ia/analyze`) : même mémoire injectée pour l’agent `copilote`.
- **Traçabilité** : les identifiants utilisés sont journalisés dans `ia_gateway_logs.metadata.corrections_utilisees` et affichés dans « Capacités mobilisées » (`Mémoire de corrections validées (n)`).

## 3. Gouvernance admin

- **Paramètres → AERORISQ Agents & MCP → onglet « Corrections apprises »** :
  - compteurs (total, validées, en attente, rejetées) ;
  - filtre par statut ;
  - lecture question / réponse initiale / correction ;
  - actions Valider, Rejeter, Réactiver, Supprimer (confirmation accessible).
- API : `GET/POST /api/ia/admin/corrections` (rôle `admin` uniquement).
- Audit : `ia_corrections_audit` (création, validation, rejet, suppression, réouverture).
- RLS : accès réservé au rôle `admin` ; le runtime serveur utilise `service_role`.

## 4. Sécurité et garde-fous

- Aucune correction n’est injectée si elle est rejetée ou supprimée.
- Déduplication par `module + agent + question normalisée` : une nouvelle correction sur la même question met à jour l’entrée.
- Sélection ciblée : la mémoire n’est mobilisée que si la question est proche (mots-clés/intention/aérodrome) — pas d’injection globale de toutes les corrections.
- Le prompt rappelle que la mémoire ne doit jamais servir à inventer une donnée absente du contexte actuel.
- Aucune écriture dans les workflows métier ; aucune modification des données SGDA.

## 5. Migration base de données

Appliquer `supabase/sql/22_aerorisq_corrections.sql` dans Supabase SQL Editor (ou l’agrégat `SGDA_v5_FINAL_COMPLET.sql` régénéré).

Tables créées :
- `ia_corrections` (mémoire des corrections) ;
- `ia_corrections_audit` (journal des décisions admin).

## 6. Tests

- `lib/__tests__/correctionsIa.test.ts` : rôles, validation, déduplication, rejet/validation, sélection pertinente, format few-shot.
- `lib/__tests__/orchestrateurTaches.test.ts` : injection de la mémoire dans le prompt et journalisation.

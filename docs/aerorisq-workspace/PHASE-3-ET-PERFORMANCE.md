# AERORISQ — Phase 3, packaging souverain et préparation au passage à l’échelle

> **Statut** : Phase 3 livrée (22/12/2026) — prêt pour recette réelle et déploiement pilote auprès des inspecteurs ANACIM.

## 1. Finitions IA

- **Empreinte de feedback basée sur le contenu** : `/api/ia/training` calcule un SHA-256 de `module + agent + texte normalisé` (`lib/ia/training/feedbackHash.ts`) au lieu de la seule longueur.
- **Corrections validées → cas d’évaluation** : chaque correction enregistrée/validée crée ou met à jour un cas dans le jeu `Corrections Copilote (validées)` (`ia_eval_sets` / `ia_eval_cases`) pour la non-régression ; un rejet/suppression désactive le cas (`lib/ia/corrections/evalCorrections.ts`).
- **Mémoire de corrections multi-modules** : `moduleCorrectionsParDefaut()` cible le module/agent émetteur ; `/api/ia/analyze` accepte `module` + `agentId`, l’orchestrateur aussi (`DemandeOrchestrateur.module/agentId`), et `aiClient` transmet `module`.

## 2. Recherche multi-documents sourcée avec preuves cliquables

- `lib/ia/rag/preuves.ts` transforme les extraits RAG en `PreuveSource` (document, version, référence, section/page, extrait, URL du document et URL avec `#page=`).
- `/api/ia/rag/rechercher` retourne `preuves` en plus des extraits/contexte.
- **AERORISQ WORKPLACE → onglet « Recherche sourcée »** (`RechercheSourcesAerorisq.tsx`) : recherche multi-documents, filtrage par domaine, liste de preuves cliquables, panneau de preuve active, ouverture du document à la page, copie de référence.
- Accessible aux rôles IA ANACIM (`admin`, `inspector`, `dg_anacim`).

## 3. Tableau de bord qualité IA par workflow

- `lib/ia/qualite/statistiques.ts` agrège les métadonnées Gateway : volume, taux de succès, latence moyenne/p95, tokens, part local/cloud, principales erreurs, par workflow et par tâche.
- `/api/ia/qualite?jours=30` (admin / DG ANACIM) ajoute les scores d’évaluation Skills, corrections et votes.
- **Paramètres → AERORISQ Agents & MCP → onglet « Qualité IA »** (`TableauBordQualiteIA.tsx`).

## 4. Packaging souverain ANACIM

- `lib/ia/souverainete/manifeste.ts` + `/api/ia/souverainete` (admin) : garanties (local-first, aucun prompt en base, embeddings locaux, IA réservée aux rôles ANACIM, MCP lecture seule…), flags runtime (sans secret), observations local/cloud, procédures de rollback.
- **Paramètres → onglet « Souveraineté »** : visualisation + téléchargement du manifeste JSON.
- `npm run check:souverainete` : vérification statique (périmètre IA, routes gardées, journal sans prompt, jetons interop hashés, schéma SQL, aucun secret en dur). Ajouté à la CI.

## 5. Interopérabilité encadrée (connecteurs signés)

- Migration SQL 26 : `interop_connecteurs` (jeton hashé SHA-256, préfixe, scopes, expiration, aérodrome, actif) et `interop_audit`.
- API admin : `GET/POST /api/interop/connecteurs`, `PATCH/DELETE /api/interop/connecteurs/[id]`. Jeton brut affiché **une seule fois**.
- API externe lecture seule (Bearer `sgda_live_…`, rate limit, audit) :
  - `GET /api/interop/v1/aerodromes` (scope `lecture:aerodromes`) ;
  - `GET /api/interop/v1/etat-aerodrome` (scope `lecture:etat_aerodrome`, agrégats sans données personnelles ni dossiers).
- **Paramètres → onglet « Interopérabilité »** : création, scopes, expiration, révocation, dernier appel.

## 6. Performance / passage à l’échelle

- Index SQL ajoutés (migration 26) sur les filtres réels : `ecarts(aerodrome_id, statut/niveau)`, `surveillances(aerodrome_id, date_debut/statut)`, `plannings`, `dossiers(statut, date_limite, updated_at)`, `notifications(user_id, sent_at)`, `evenements_securite(aerodrome_id, date)`, campagnes et suivi réglementaire.
- Requêtes bornées : journal qualité limité à 5000 lignes paginées, logs Gateway limités, recherche RAG bornée (`maxChunks`/`maxChars`).
- Capacité cible : **20+ aérodromes, dizaines de surveillances, centaines d’écarts et de dossiers** — volume compatible avec les limites actuelles du store et des index.
- Recette recommandée avant tests inspecteurs :
  1. exécuter `supabase/sql/26_aerorisq_phase3_interop_performance.sql` ;
  2. `npm run typecheck && npm test -- --runInBand && npm run sql:check && npm run check:souverainete` ;
  3. build production ;
  4. smoke-test des 4 workflows verrouillés (Planning, Surveillance, Écart, Portail exploitant) + parcours IA (Copilote, recherche sourcée, qualité, souveraineté, interop) ;
  5. tester un connecteur avec scope limité et vérifier l’audit `interop_audit`.

## 7. Tests

- `lib/__tests__/iaPhase3.test.ts` : hash feedback, preuves cliquables, statistiques qualité, manifeste souverain, jetons/scopes interop.
- `lib/__tests__/sqlModulaire.test.ts` : 26 parties, sections 34–43 présentes.

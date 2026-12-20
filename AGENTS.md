# Agent Context — SGDA V5

## Conventions de design

### Composant Card (`components/ui/card.tsx`)
- **Unique composant de carte** à utiliser dans tous les modules.
- Variantes :
  - `role` (défaut) — bordure gauche `role-primary`, header avec dégradé.
  - `level` — bordure gauche colorée selon `levelColor` (`danger`, `warning`, `primary`, `success`).
  - `alert` — fond pastel selon `alertBg` (90/10). À réserver aux alertes critiques.
- **Texte** : `text-foreground` (noir) partout, sauf labels très secondaires.
- Ne jamais utiliser `text-muted-foreground` pour du contenu principal.

### Pondération C1-C5
- Les poids par défaut sont **C1:20, C2:25, C3:20, C4:20, C5:15** (`DEFAULT_WEIGHTS` dans `lib/ia/weightController.ts`).
- `calculateGlobalScore()` dans `lib/risque.ts` accepte un paramètre `weights` optionnel. Sans lui, utilise les défauts.
- Le cron `recalculate-risk` charge les poids appris depuis `ia_thresholds` avant d'appeler `calculateGlobalScore`.
- Ne jamais hardcoder les poids dans `calculateGlobalScore` — toujours passer par le paramètre `weights`.
- Fichiers de référence : `lib/risque.ts`, `lib/risque/bowTieEngine.ts`, `lib/ia/weightController.ts`.

### Niveaux de risque
- `getRiskLevel(score)` retourne des **MAJUSCULES** (`FAIBLE`, `MOYEN`, `ELEVE`, `CRITIQUE`) — clés de `RISK_LEVELS` (`lib/risque.ts`), utilisées pour l'indexation (ex. `RISK_LEVELS[niveau]`).
- Pour des minuscules (`critique`, `eleve`, `moyen`, `faible`, type `NiveauRisque`), utiliser `mapScoreToRiskLevel(score)` (`lib/risque.ts`).
- Mapper vers les classes CSS via `RISK_LEVELS` (`lib/risque.ts`).

### Maturité SGS
- Afficher le label `getSgsMaturiteLabel(c1)` (N1-N5) partout où C1 est présenté.

## Fichiers critiques
- `lib/risque.ts` — logique de calcul du score global et pondération.
- `components/ui/card.tsx` — composant carte unique.
- `lib/ia/index.ts` — logique des agents IA (ne pas inverser les conditions).
- `supabase/sql/*.sql` — **schéma de référence modulaire** (18 parties ordonnées `01` → `18`, exécutables une par une dans Supabase SQL Editor, < 30 Ko chacune). Source de vérité DB.
- `SGDA_v5_FINAL_COMPLET.sql` — agrégat **généré** depuis `supabase/sql/` par `npm run sql:build` (ne pas éditer à la main ; `npm run sql:check` vérifie la cohérence). Les anciens fichiers `migrations/` et `scripts/sql/` ont été archivés puis supprimés.

### TypeInspection (`lib/checklistMemory.ts`)
- Type union pour `type_inspection` : `periodique`, `inopine`, `maintien`, `certification`, `homologation`, `suivi_ecarts`, `mise_oeuvre_pac`, `programmee`, `inopinee`, `speciale`, `surveillance`, `evenement`, `audit_complet`, `urgence`, `ecart`.
- Utilisé dans `ItemHistoryRecord`, `upsertItemHistory`, `getPredictionForItem`, `recordCorrection`, `recordTextModification`, `getSuggestionsDetaillees`.
- Toujours passer le type réel de la surveillance — ne jamais hardcoder `'programmee'`.
- Les 4 hardcodes `'programmee'` ont été corrigés : `checklistAgent.ts` (3) et `learningEngine.ts` (1).
- `TypeSurveillanceKit` (`kitDocAgent.ts`) aligné avec `TypeInspection` (inclut certification, homologation).

## Développement en phases — Isolation des modules validés (CRITIQUE)

> Règle n°1 : **on vérrouille ce qui marche et on ne casse JAMAIS un workflow validé.**
> Phase actuelle : test de 4 workflows — **planning → surveillance → écart → portail exploitant**.
> Pendant cette phase on n'AJOUTE rien : on s'assure que ces workflows fonctionnent, on les corrige, on ne les touche que si nécessaire.

### Modules / workflows « verrouillés » (à préserver absolument)
- **Planning** (création/planification des surveillances).
- **Surveillance** (déroulement, checklist, redaction).
- **Écart** (`/ecarts` et `/ecarts/sgs`, composant `SurveillanceEcartsRedaction`, suggestion IA watch-dog).
- **Portail exploitant** (modules qui se voient côté exploitant).

### Règles obligatoires
1. **Ne rien casser** : avant toute modification, vérifier si le fichier / la fonction touchée est **partagée** par d'autres workflows :
   - `lib/store.ts` (store Zustand global, ~9000 lignes — le plus sensible).
   - `lib/datastore.ts` (couche Supabase/IDB).
   - Composants communs dans `components/` et `components/ui/`.
   - Fichiers critiques listés ci-dessus (`lib/risque.ts`, `components/ui/card.tsx`, `lib/ia/index.ts`, `supabase/sql/*.sql` et l’agrégat `SGDA_v5_FINAL_COMPLET.sql`).
   Si oui → changement à forte attention régression.
2. **Non-régression obligatoire** : après tout changement touchant du code partagé, rejouer le smoke-test des 4 workflows validés avant de considérer la tâche faite.
3. **Smoke-test des 4 workflows** (à exécuter manuellement après modif du code partagé) :
   - Planning → créer/planifier une surveillance.
   - Surveillance → ouvrir la surveillance, dérouler la checklist.
   - Écart → rédiger un écart (IA) sur `/ecarts` et `/ecarts/sgs`, sauvegarder, recharger la page (les brouillons doivent réapparaître).
   - Portail exploitant → vues côté exploitant accessibles et cohérentes.
4. **Pendant une phase de test, on n'ajoute pas de fonctionnalités nouvelles non demandées** : uniquement corrections/bugfix des workflows en cours.
5. Toute modification doit passer `npm run typecheck` + le smoke-test ci-dessus avant d'être considérée terminée.

### Architecture (réflexion en cours — pas d'exécution pendant la stabilisation)
On vise, à terme, un découplage progressif pour réduire le couplage (le store global et le datastore sont les points de friction principaux). **Ce refactor n'est PAS à faire pendant la phase de stabilisation/test** — il sera traité séparément une fois les workflows validés.

## Organisation ANACIM, circuit d'instruction et bureau courrier (référence métier — NON implémenté)

> Statut : **analyse validée par le métier, aucune ligne de code écrite**. Décision actée : rester en **Option A** pendant la stabilisation (les chefs qui assignent/valident reçoivent le rôle `admin` ; `poste`/`service`/`superieur_id` restent descriptifs et ne donnent aucun droit). Ne pas lancer ce chantier sans validation explicite.

### Organigramme réel
`DG → DNAA (Direction de la Navigation Aérienne et des Aérodromes) → Départements (DNSA, DNA) → Services (SSA, SNA) → Bureaux → Inspecteurs`.

- **Règle d'or** : l'organisme est une **donnée** (`poste`, `service`, `superieur_id`), jamais une permission. Ne jamais créer un rôle par grade (`chef_service`, `chef_departement`, `directeur`) : le code vérifie `admin` à ~30 endroits et la RLS `dossiers` est écrite pour `admin`/`inspector`. Un rôle par niveau casserait les workflows verrouillés.
- Changement d'organigramme = mise à jour de fiches + réaffectation/délégation des tâches en cours. Un compte qui a un historique se **désactive** (`statut = inactif`), il ne se supprime pas.
- `poste` actuel (`lib/auth.ts`) : `chef_dnsa`, `chef_ssa`, `chef_sna`, `inspecteur` — à étendre (`dg`, `directeur_dnaa`, `chef_departement`, `chef_bureau`) le jour du chantier.
- `dg_anacim` = portail stratégique (DG + DNAA, lecture seule). Le DNAA doit voir les dossiers et leur état, **sans les traiter** — évolution future, hors phase de test.

### Circuit réel d'un dossier (descente = imputation, remontée = visas, fin = signature)
```
Bureau courrier → Secrétariat DG → DG → DNAA → DNSA → Service → Inspecteur
                                                                    ↓
                    Chef de service (avis + transmet) → Chef DNSA → Chef DNAA → DG (signe → GEL)
```
- Les chefs intermédiaires ne « valident » pas le travail : ils donnent un **avis** et **transmettent**. Seuls l'inspecteur (rapport) et le DG (décision) **signent**.
- Le code actuel ne modélise qu'**un seul saut** (admin → service + inspecteur) et qu'**une seule décision** (`evaluerTravailInspecteur` : valider/retourner). `DossierFeedback.role = 'chef' | 'inspecteur'` ne distingue pas service/département/direction.
- Modèle pressenti (à implémenter plus tard, sans nouveau rôle) : **une seule colonne `circuit jsonb`** sur `dossiers` (même patron que `assignments`/`historique`), avec des étapes `{ niveau, action: impute|avis|transmet|signe|retourne, par_id, par_nom, par_poste (instantané), vers_id?, consigne?, avis?, le }`, et **un seul point de passage** `prochaineEtape(dossier)` (aujourd'hui « tous les admins », demain le N+1 via `superieur_id`). Ne jamais disperser `role === 'admin'` dans le nouveau code : passer par `lib/config.ts` et ce helper.
- Cas **cadre technique** : le dossier peut être imputé à un cadre technique « sous la garde d'un inspecteur qui signe ». `DossierAssignment.collaborateurs` existe déjà pour exprimer rédacteur ≠ signataire. À trancher : un non-`inspector` peut-il être assigné ?

### Immuabilité après signature DG (exigence forte, non garantie aujourd'hui)
Un rapport signé par le DG ne doit **jamais** pouvoir être modifié — la garantie doit être en **base**, pas dans l'UI (aujourd'hui rien ne l'empêche) :
1. empreinte **SHA-256** du PDF + `signe_par` / `signe_le` / `poste` au moment T ;
2. trigger `BEFORE UPDATE` refusant toute écriture sur le rapport si `signe_dg_le IS NOT NULL` (même mécanisme que `trg_protect_dossier_metadata`) ;
3. bucket Storage en **écriture unique** (ni update ni delete) ; correction = **v2** liée à la v1, jamais un écrasement.

⚠️ Le module **Signatures** (`components/modules/signatures/`) est aujourd'hui une **maquette** : documents codés en dur (`doc-1`…`doc-4`), état local, aucune liaison aux dossiers ni écriture en base.

### Bureau courrier — à NE PAS digitaliser
Le **cachet** et la **date** ne sont pas une formalité : c'est ce qui donne sa valeur officielle au document. Appartiennent au bureau courrier : cachet, date faisant foi, numéro d'enregistrement entrée/sortie, remise physique.

- L'application est **en amont** : elle prépare (« prêt à cacheter » + bulletin de transmission) et **enregistre le résultat** du courrier (`numero_enregistrement`, `date_cachet`, `agent_courrier`, scan de la lettre cachetée). Elle ne simule ni ne remplace le cachet.
- Ne **jamais** remplacer le passage au courrier par un « bouton signer » dans l'appli : on supprimerait un métier et la valeur légale du document.

## Build
- `npm run typecheck` doit passer sans erreur avant tout commit.

## Déploiement et branches (`main` + `master`)
- **Deux branches comptent** :
  - **`main`** = branche par défaut sur GitHub → les workflows cron (`.github/workflows/*.yml`, `on: schedule`) s'y exécutent.
  - **`master`** = branche déployée par Vercel.
- Toujours pousser sur **les deux** après un commit :
  `git push origin master:main; git push origin master:master`
  (branche locale par défaut : `master`).
- Ne jamais pousser sur une seule : `main` seule → pas de déploiement Vercel ; `master` seule → crons non exécutés.

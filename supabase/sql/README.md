# Schéma SQL SGDA V5 — parties exécutables

Le schéma de référence est découpé en **29 parties ordonnées**, chacune
suffisamment petite pour être exécutée/sauvegardée dans le SQL Editor Supabase
(< 30 Ko par partie ; limite de sécurité du script : 60 Ko).

`SGDA_v5_FINAL_COMPLET.sql` à la racine reste présent comme **agrégat généré**
pour les tests, l'archivage et `psql`, mais il ne faut plus l'éditer à la main.

## Exécution dans Supabase

1. Ouvrir **SQL Editor** dans Supabase.
2. Exécuter les fichiers dans l'ordre numérique `01` → `29` (un fichier à la
   fois, en collant son contenu puis en cliquant sur **Run**).
3. Chaque partie est **idempotente** (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`,
   `CREATE OR REPLACE`, `ON CONFLICT`, `WHERE NOT EXISTS`) : les réexécuter ne
   détruit aucune donnée.

Pour une base où les lots 0/1/2 ont déjà été exécutés, seules les parties
manquantes ou modifiées doivent être rejouées (par exemple `18_ai_gateway_et_knowledge.sql`).

## Ordre des parties

| Fichier | Contenu |
|---|---|
| `01_socle_et_preamble.sql` | Préambule, prérequis bloquants, colonnes auth/plannings (sections 0, 2, 3) |
| `02_fonctions_triggers_tables_ia.sql` | Index RLS, fonctions `get_user_*`, triggers auth, tables IA (sections 4, 5) |
| `03_rls_activation.sql` | Activation RLS des tables (section 6) |
| `04_rls_policies_1.sql` | Policies RLS 1/3 — utilisateurs à checklist (sections 7.1 à 7.13) |
| `05_rls_policies_2.sql` | Policies RLS 2/3 — enquêtes à registres (sections 7.14 à 7.16) |
| `06_rls_policies_3.sql` | Policies RLS 3/3 — dossiers à ML weights (sections 7.17 à 7.27) |
| `07_permissions_seed.sql` | Permissions et seed admin (sections 8, 9) |
| `08_sgs_paoe.sql` | Évaluation SGS PAOE (section 12) |
| `09_colonnes_coherence_1.sql` | Colonnes de cohérence code ↔ SQL 1/2 (section 13.A à 13.I) |
| `10_colonnes_coherence_2.sql` | Colonnes de cohérence code ↔ SQL 2/2 (section 13.J à 13.Q) |
| `11_evolutions_metier.sql` | Évolutions métier sessions précédentes (sections 14 à 17) |
| `12_analyses_amdec_fta.sql` | Checklist templates, AMDEC, FTA (sections 18 à 20) |
| `13_aerorisq_langage_suivi.sql` | Langage clair AERORISQ, inspecteur virtuel, demandes d'accès (sections 21 à 23) |
| `14_boucle_apprentissage.sql` | Boucle d'apprentissage AERORISQ (section 24) |
| `15_persistance_serveur.sql` | Exemptions, enquêtes, templates, mémoire checklist (sections 25 à 28) |
| `16_calibration_parametres_carriere.sql` | Feedback inspecteur, paramètres, modules, carrière, domaines (sections 29 à 33) |
| `17_verifications_et_annexes.sql` | Vérifications post-exécution et annexes manuelles (sections 10, 1, 11) |
| `18_ai_gateway_et_knowledge.sql` | AI Gateway souverain et Knowledge Layer (sections 34, 35) |
| `19_aerorisq_skills.sql` | AERORISQ Skills : catalogue, versions, audit (section 36) |
| `20_aerorisq_skills_evaluation.sql` | AERORISQ Skills : jeux de tests inspecteurs, exécutions et scoring 5 critères (section 37) |
| `21_aerorisq_agents_mcp.sql` | AERORISQ Agents (composition Skills + RAG) et MCP (outils lecture seule) (section 38) |
| `22_aerorisq_corrections.sql` | AERORISQ — mémoire des corrections utilisateurs validées et audit (section 39) |
| `23_aerorisq_preparation_exploitant.sql` | Auto-évaluation exploitant (réponses standard/SGS séparées) et progression de la checklist de préparation (section 40) |
| `24_aerorisq_campagnes_auto_evaluation.sql` | Campagnes d'auto-évaluation planifiées (dates, report, résultats, transmission) (section 41) |
| `25_aerorisq_mises_a_jour_reglementaires.sql` | Mises à jour réglementaires (parties amendées, échéance, formation) et suivi par aérodrome (section 42) |
| `26_aerorisq_phase3_interop_performance.sql` | Connecteurs d'interopérabilité encadrés (jetons hashés, scopes, audit) et index de performance (section 43) |
| `27_exemptions_liees_ecarts.sql` | Exemptions rattachées aux écarts (ecart_id, contraintes) et suivi des mesures d'atténuation (section 44) |
| `28_groupes_verification.sql` | Groupes de vérification persistés sur plannings et surveillances (section 45) |
| `29_plan_annuel_pertinence.sql` | Plan annuel : source, pertinence, clôture réelle et décision N+1 sur plannings (section 46) |

## Mettre à jour le schéma

1. **Modification courante** : éditer la partie concernée dans `supabase/sql/`.
2. **Nouvelle évolution** : créer un fichier numéroté suivant, par exemple
   `19_ma_nouvelle_evolution.sql`, idempotent et commenté (numéro de section
   suivant : 38, etc.).
3. Régénérer l'agrégat :

   ```bash
   npm run sql:build
   npm run sql:check
   ```

4. Dans Supabase, exécuter uniquement le ou les fichiers modifiés/nouveaux.
5. Committer les parties **et** l'agrégat régénéré.

> Ne jamais éditer `SGDA_v5_FINAL_COMPLET.sql` directement : il est écrasé par
> `npm run sql:build`.

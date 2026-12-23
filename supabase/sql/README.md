# Schéma SQL SGDA V5 — 8 lots consolidés

Le schéma de référence est désormais regroupé en **8 lots ordonnés**, chacun
suffisamment petit pour être exécuté/sauvegardé dans le SQL Editor Supabase
(< 60 Ko par lot). L'ancien agrégat racine `SGDA_v5_FINAL_COMPLET.sql` a été
supprimé : les 8 lots sont la seule source de vérité.

## Exécution dans Supabase

1. Ouvrir **SQL Editor** dans Supabase.
2. Exécuter les fichiers **dans l'ordre `01` → `08`** (un lot à la fois, en
   collant son contenu puis en cliquant sur **Run**).
3. Chaque lot est **idempotent** (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`,
   `CREATE OR REPLACE`, `ON CONFLICT`, `WHERE NOT EXISTS`) : un rejeu complet
   ne détruit aucune donnée. Faire un backup avant une première exécution complète.

## Plan des lots

| Lot | Contenu | Anciennes parties regroupées |
|---|---|---|
| `01_socle_fondations.sql` | Préréglages, fonctions/triggers IA, activation RLS, policies RLS 1/3 | 01 → 04 |
| `02_rls_permissions.sql` | Policies RLS 2/3 et 3/3, permissions, seed admin | 05 → 07 |
| `03_sgs_coherence.sql` | SGS PAOE, colonnes de cohérence code ↔ SQL | 08 → 10 |
| `04_evolutions_metier.sql` | Évolutions métier, AMDEC/FTA, langage AERORISQ | 11 → 13 |
| `05_apprentissage_persistance.sql` | Boucle d'apprentissage, persistance serveur, calibration/carrière | 14 → 16 |
| `06_aerorisq_exploitant.sql` | AI Gateway, Knowledge, Skills/Agents/MCP, corrections, auto-évaluation exploitant | 17 → 25 |
| `07_usoap_referentiel_docs.sql` | Interop/perf, exemptions, groupes de vérification, plan annuel, USOAP référentiel/documents | 26 → 33 |
| `08_usoap_pac_cockpit.sql` | USOAP PAC, cockpit/alertes, RLS, vues, contributions humaines | 34 → 38 |

Chaque lot conserve des marqueurs `-- SOURCE: ancienne partie ...` pour la traçabilité.

## Mettre à jour le schéma

1. **Modification courante** : éditer le lot du domaine concerné dans `supabase/sql/`.
2. **Nouvelle évolution** : l'ajouter à la fin du lot correspondant (idempotent et commenté).
3. Vérifier la structure (8 lots, < 60 Ko, pas d'U+FFFD) :

   ```bash
   npm run sql:build
   npm run sql:check
   ```

4. Dans Supabase, exécuter uniquement le ou les lots modifiés.
5. Committer les lots modifiés.

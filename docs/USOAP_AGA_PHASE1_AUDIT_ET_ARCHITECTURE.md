# Système permanent de pilotage USOAP-CMA / AGA dans AERORISQ

**Document consolidé — Phase 1 (audit/diagnostic) et Phase 2 (architecture cible)**
**Version 2 — cycle USOAP CMA complet, EI dynamique, pilotage graphique PAC, portail DG ANACIM**

> **Statut : proposition soumise à validation explicite.**
> Aucun code applicatif, SQL ou composant n'a été modifié. Seul ce document de travail est mis à jour.
> Aucun développement ne sera engagé avant validation de l'architecture consolidée et des arbitrages listés en §7.

---

## 0. Synthèse des décisions de conception

Le système est un **module autonome USOAP CMA AGA** greffé sur AERORISQ, sans refonte ni modification de la logique des 4 workflows verrouillés (Planning → Surveillance → Écart → Portail exploitant).

Quatre dimensions sont traitées conjointement :

1. **Cycle réel USOAP CMA** : Full Scope OACI → PQ non satisfaisantes et déficiences → élaboration du PAC par l'État → soumission → évaluation/acceptation OACI (ou retour pour complément) → mise en œuvre → progrès et preuves dans l'OLF → ICVM successives → évaluation OACI → actualisation des résultats officiels et de l'EI → nouveau Full Scope / nouveau cycle. Un cycle accepte plusieurs ICVM ; un nouveau Full Scope ouvre un nouveau cycle, notamment quand le référentiel PQ évolue. Chaque mission conserve son périmètre, ses dates, ses résultats et l'édition du référentiel utilisée.
2. **Calcul dynamique de l'EI** : EI officiel OACI et EI interne estimé AERORISQ strictement séparés, calculés pour le domaine AGA, chaque élément critique EC-1 à EC-8 et les PQ prioritaires (PPQ). Formule officielle `EI = (PQ satisfaisantes / PQ applicables) × 100`. Seul un résultat officiel OACI modifie l'EI officiel ; seule une évaluation interne validée modifie l'EI interne. Une PAC déclarée réalisée ne fait jamais augmenter l'EI. Historique de snapshots et recalcul automatique.
3. **Cockpit graphique PAC** : vue globale et par élément critique, distinction des états de soumission OACI (non soumis, soumis/en attente, accepté, retourné pour complément), des 6 étapes de mise en œuvre, indicateurs de performance distincts et documentés, 6 graphiques interactifs avec drill-down (PQ, déficiences, PAC, responsables, échéances, preuves).
4. **Intégration portail DG ANACIM** : pas de portail parallèle. Un espace additif « **PILOTAGE STRATÉGIQUE USOAP CMA – AGA** » dans la navigation existante du DG (`dg_anacim`), en lecture seule, avec situation du cycle, PAC, EI, graphiques, 8 éléments critiques cliquables, chronologie réelle et alertes stratégiques. Les données proviennent des mêmes tables/calculs que le module USOAP AGA (aucune double saisie).

---

## 1. PHASE 1 — Audit et diagnostic consolidés

### 1.1 Briques AERORISQ réutilisables

| Capacité | Existant | Réutilisation USOAP | Limites / précautions |
|---|---|---|---|
| Socle SQL | `supabase/sql/01` → `29`, build/check (`npm run sql:build` / `sql:check`), agrégat `SGDA_v5_FINAL_COMPLET.sql` | Nouvelles parties `30+` idempotentes, < 30 Ko | Tables historiques créées hors parties ; exécution des parties 28 et 29 encore en attente côté utilisateur |
| Auth / rôles | Supabase Auth, `utilisateurs`, `get_user_role()`, `requireAuth(request, roles)` | Réutiliser `admin`, `inspector`, `dg_anacim` sans créer de rôle | RLS existantes orientées aérodrome/rôle ; politiques USOAP nationales dédiées nécessaires |
| Stockage | Bucket `documents` public, `/api/storage/upload` (service_role, 50 Mo, `upsert: true`) | Modèle d'upload à reprendre | Bucket public et écrasement incompatibles avec des originaux de preuve : créer un bucket privé immuable |
| Extraction Office/PDF | `lib/services/officeExtractor.ts` (DOCX/XLSX/PPTX, PizZip + DOMParser, texte à plat), `pdfExtractor.ts` (pdfjs + rendu PNG), `/api/ia/lire-document` (vision) | Extraction des documents de preuve | Le DOCX aplatit les paragraphes et **ne préserve pas les tableaux** ; parseur XML dédié nécessaire pour le référentiel ; formats binaires anciens refusés |
| RAG / Knowledge Layer | `lib/ia/knowledge/*` : chunking normalisé, BM25, trigrammes, boosts, MMR/Jaccard, embeddings Ollama optionnels ; `ia_rag_embeddings` lié à `kit_documents` ; `kit_document_versions` | Réutiliser les algorithmes purs de chunking et scoring | **Ne pas modifier** `ia_rag_embeddings` ni le flux Kit Inspecteur (verrouillé) ; tables USOAP dédiées |
| AI Gateway | `lib/ia/gateway` : catalogue `TacheIA`, politique par tâche `public`/`interne`/`confidentiel`, local-first, journal `ia_gateway_logs` sans prompt | Ajouter des tâches USOAP dédiées, local-first | Aucune tâche IA ne doit conditionner le fonctionnement déterministe |
| Moteur de rapports | `lib/documents/rapports` : modèle normalisé, PDF jsPDF, Word docx, branding ANACIM, preflight qualité | Réutiliser thème et modèle pour les exports | Moteur **client** (`'use client'`), branding navigateur ; génération serveur ou orchestration client à cadrer |
| Graphes / UI | `components/ui/charts/BarChart.tsx`, `PieChart.tsx`, `recharts`, `chart.js`/`react-chartjs-2` déjà installés ; `Card` unique, `Tabs`, `Badge`, `Dialog`, `ModuleHeader`, `DataTable` | Tous les graphiques PAC/EI et le cockpit DG | Aucune nouvelle bibliothèque de graphes nécessaire ; réutiliser l'identité ANACIM existante |
| Exports | PDF/Word checklists, registres, certification, homologation, briefing | Conventions et thème | **Aucune bibliothèque d'écriture XLSX** installée ; `jszip`/`fflate` disponibles pour ZIP |
| Métier verrouillé | plannings, surveillances, checklists, écarts/PAC existants, registres, auto-évaluations, mises à jour réglementaires | Référencement optionnel comme sources documentaires / preuves | Ne pas modifier les cycles existants ; le « PAC » existant est lié à un écart/aérodrome et n'a ni les 6 étapes OACI ni la couverture multi-PQ/multi-structures |

### 1.2 Audit du portail existant du DG ANACIM (`dg_anacim`)

- **Rôle et modules** : `PERMISSIONS.dg_anacim.modules` (`lib/config.ts`) = `dashboard` (résolu vers `dg-dashboard` via `DASHBOARD_BY_ROLE`), `dg-pilotage-securite`, `dg-conformite-controle`, `dg-decisions-impact`, `signatures`, `agents`, `parametres`.
- **Navigation et routage applicatif** : application mono-page avec clé `activeModule` ; entrées dans `components/layout/AppNav.tsx` (`roles: ['dg_anacim']`), libellé dans `components/layout/AppShell.tsx`, chargement paresseux et table des modules dans `app/page.tsx`.
- **Composants existants** : `DgDashboardModule` (Vue Nationale), `PilotageSecuriteModule`, `ConformiteControleModule`, `DecisionsImpactModule` ; tous utilisent `ModuleHeader`, `Card`, `Tabs`, icônes Lucide, identité graphique ANACIM. `DashboardModule` et `JumeauNumeriqueCard` utilisent déjà des graphiques (`components/ui/charts/*`, `recharts`).
- **Source de données actuelle** : ces modules lisent le store Zustand global (`useAppStore` : aérodromes, profils de risque, écarts, surveillances, événements), alimenté au chargement général.
- **Droits** : `dg_anacim` est un rôle de consultation stratégique nationale ; plusieurs RLS existantes l'autorisent en lecture (`get_user_role() IN ('admin','inspector','dg_anacim',...)`) ; les validations et écritures structurantes restent réservées aux rôles habilités (`admin`, `inspector`).
- **Intégration retenue** : ajouter un **module de navigation DG dédié** `dg-usoap-aga` (libellé « Pilotage stratégique USOAP CMA – AGA »), chargé paresseusement, sans modifier les modules DG existants. Il consomme des **API dédiées en lecture seule** (agrégats calculés côté serveur) et **non** le store global, afin de ne pas alourdir `loadInitialData` ni exposer des volumes USOAP dans l'état global. Les mêmes vues/fonctions de calcul sont utilisées par le module USOAP AGA et par les API DG : pas de base parallèle, pas de double saisie.

### 1.3 Constats d'extraction du référentiel officiel AGA 2024

Source : *Questions de protocole de l'USOAP CMA 2024 – AGA – QMSF-007-08/L – septembre 2024 – Révision 2* (DOCX et PDF).

- **Tableau 0** : répartition par domaine — AGA = **153 PQ** (LEG 23, ORG 13, PEL 100, OPS 136, AIR 198, AIG 84, ANS 128, AGA 153, PNS 16, total 851).
- **Tableau 1** : résumé des amendements 2020 → 2024, 154 lignes.
- **Tableau 2** : **153 PQ uniques**, de `8.001` à `8.941`, colonnes : n° PQ ; Question de protocole (texte verbatim) ; Directives pour l'examen des preuves (texte verbatim, notes à l'auditeur incluses) ; Référence OACI ; PPQ (`Oui` sur 40 PQ) ; ÉC (ÉC-1 à ÉC-8, toujours renseigné).
- **Conséquences** : les textes des questions et directives sont stockés **sans reformulation ni troncature** ; un parseur XML des tableaux DOCX est indispensable ; le contrôle de complétude vérifie 153 numéros uniques et le remplissage des colonnes obligatoires ; le référentiel est dynamique et versionné (aucun figement permanent de l'édition 2024).

### 1.4 Contraintes techniques structurantes

- `lib/store.ts`, `lib/datastore.ts`, `components/ui/*`, `lib/risque.ts`, `lib/ia/index.ts`, `supabase/sql/*.sql` et l'agrégat sont critiques/partagés : le module USOAP est isolé (tables `usoap_*`, services `lib/usoap/*`, routes `app/api/usoap/*`, UI `components/modules/usoap-aga/*`).
- Aucune file d'attente persistante n'existe : créer `usoap_jobs` (bail, reprise, tentatives, idempotence) et un cron dédié.
- Le référentiel actuel n'a pas de notion de cycle, mission, résultat officiel, EI, déficience ni PAC OACI : tout est à créer.
- RLS USOAP explicites ; journal d'audit append-only ; bucket privé dédié ; pas de suppression physique des originaux validés.
- Les traitements déterministes (stockage, extraction, recherche lexicale, évaluations, EI, PAC, cockpit, exports, DG) restent opérationnels sans LLM/API externe ; l'IA est optionnelle, sourcée et jamais auto-appliquée.

---

## 2. Exigences fonctionnelles consolidées (référence normative)

### 2.1 Cycle USOAP CMA

Le système modélise le cycle réel, avec des **faits officiels OACI** et des **travaux internes AERORISQ** clairement séparés :

1. **Audit Full Scope** réalisé par l'OACI (mission officielle, périmètre complet, édition du référentiel utilisée).
2. **Identification des PQ non satisfaisantes et des déficiences** (résultats officiels par PQ + déficiences rattachées à PQ/EC).
3. **Élaboration du PAC** (Corrective Action Plan — appelé aussi PAC dans l'outil) par l'État : plan(s) d'actions correctives couvrant une ou plusieurs PQ, déficiences et structures.
4. **Soumission du PAC à l'OACI** (statut de soumission distinct de la mise en œuvre).
5. **Évaluation et acceptation du PAC par l'OACI** : accepté, retourné pour complément, rejeté, ou en attente d'évaluation.
6. **Mise en œuvre des actions correctives** par l'État.
7. **Renseignement des progrès et des preuves dans l'OLF** (statut de progrès OLF + preuves référencées).
8. **Organisation éventuelle d'une ou plusieurs missions ICVM** par l'OACI dans le même cycle (périmètre propre, dates, résultats, édition du référentiel).
9. **Évaluation des progrès et des preuves par l'OACI** (résultats officiels de mission, résultats par PQ, déficiences résolues).
10. **Actualisation des résultats officiels et de l'EI officiel** (seule une source officielle OACI les modifie).
11. **Éventuel nouvel audit Full Scope** : ouverture d'un nouveau cycle (clôture humaine du cycle précédent), notamment en cas d'évolution du référentiel PQ.

Chaque mission officielle conserve : son cycle, son type (`full_scope` / `icvm`), son numéro d'ordre, son périmètre détaillé (PQ incluses, structures), ses dates, ses résultats officiels, l'édition du référentiel utilisée et ses documents sources. Une mission future n'apparaît dans la chronologie que si elle est **officiellement confirmée par l'OACI**.

### 2.2 EI dynamique

- **EI officiel AGA** : calculé à partir des résultats officiels OACI validés (mission Full Scope, puis résultats cumulés des ICVM successives).
- **EI interne estimé AGA** : calculé à partir des évaluations internes **validées**.
- **EI par élément critique EC-1 à EC-8** et **EI des PQ prioritaires (PPQ)**, dans les deux natures (officiel / interne), avec dénominateur propre.
- Formule officielle : `EI = (Nombre de PQ satisfaisantes / Nombre total de PQ applicables) × 100`.
- Résultats toujours rattachés à l'édition applicable du référentiel, au cycle et, pour l'EI officiel, à la mission source.
- Recalcul automatique à chaque validation de résultat officiel, correction officielle, validation d'évaluation interne ou activation d'édition ; historique append-only des snapshots et consultation des variations dans le temps.
- **Règle impérative** : une PAC déclarée réalisée n'augmente pas l'EI. L'EI interne ne change que par une évaluation interne validée ; l'EI officiel ne change que par un résultat officiel OACI.

### 2.3 PAC : états, étapes et cockpit graphique

- **États de soumission OACI** : `non_soumis`, `soumis_en_attente_evaluation`, `accepte`, `retourne_complement`, `rejete`.
- **6 étapes distinctes de mise en œuvre** : `planifiee` → `en_cours` → `declaree_realisee` → `mise_en_oeuvre_demontree` → `efficacite_verifiee` → `deficience_resolue`.
- Un PAC couvre **plusieurs PQ** et **plusieurs structures** de l'État, et se rattache à une ou plusieurs déficiences.
- Cockpit : global et par EC ; indicateurs de comptage ; 6 graphiques interactifs ; indicateurs de performance distincts (avancement administratif, mise en œuvre démontrée, efficacité vérifiée, résolution effective des déficiences) avec formules documentées ; clic sur un EC → PQ, déficiences, PAC, responsables, échéances, preuves.
- Distinction stricte entre validation interne et confirmation officielle OACI (notamment pour « déficience résolue »).

### 2.4 Historique inter-missions

Vue historique comparative : Full Scope initial → PAC acceptés → mise en œuvre → ICVM successives → déficiences résolues → PQ officiellement reclassées satisfaisantes → évolution de l'EI officiel et de l'EI interne. Comparaison de deux missions successives (améliorations, déficiences persistantes, nouvelles non-conformités, progression des PAC, deltas d'EI par EC et PPQ), graphiques chronologiques.

### 2.5 Portail DG ANACIM

Espace « **PILOTAGE STRATÉGIQUE USOAP CMA – AGA** » intégré au portail existant, en lecture seule pour `dg_anacim` :

- **A. Situation du cycle** : dernier Full Scope, date de dernière mission, situation du cycle, nombre et date de la dernière ICVM, prochaine mission uniquement si confirmée OACI, version du référentiel applicable.
- **B. Situation des PAC** : soumis, acceptés, en attente d'évaluation, retournés pour complément, en cours d'exécution, déclarés réalisés, déficiences avec efficacité vérifiée, PAC en retard.
- **C. Performance EI** : EI officiel, EI interne, EI par EC, EI PPQ, évolution depuis le dernier Full Scope et après chaque ICVM ; séparation visuelle officiel / interne.
- **D. Progression des PAC** : graphiques synthétiques (global, par EC, répartition par statut, mensuel, retards, efficacité à démontrer).
- **E. Éléments critiques EC-1 à EC-8** : EI officiel, EI interne, PQ non satisfaisantes, PAC associés, déficiences résolues, difficultés principales ; clic → détails autorisés.
- **F. Chronologie du cycle** : frise réelle Full Scope → PAC soumis → PAC accepté → mise en œuvre → ICVM 1 → ICVM 2 → … → nouveau Full Scope ; uniquement des événements enregistrés/confirmés.
- **G. Alertes stratégiques** : PAC en retard, PAC non acceptés, déficiences persistantes, EC en difficulté, PPQ non satisfaisantes, preuves d'efficacité manquantes, évolutions défavorables de l'EI.

---

## 3. Architecture cible consolidée

### 3.1 Principes directeurs

1. **Module autonome et additif** : namespace `usoap_`, tables `usoap_*`, services `lib/usoap/*`, routes `app/api/usoap/*`, UI `components/modules/usoap-aga/*` ; aucune modification des tables ni de la logique des workflows verrouillés.
2. **Une seule source de vérité** : le module USOAP et le portail DG lisent les **mêmes tables** et les **mêmes fonctions/vues de calcul**. Aucune table d'indicateurs saisie manuellement, aucune base parallèle. Les snapshots EI sont des historiques de calcul dérivés, pas une source.
3. **Faits officiels OACI ≠ évaluations internes** : tables, statuts, validateurs, badges UI et indicateurs distincts. L'IA et les saisies internes ne créent jamais un statut officiel.
4. **Référentiel dynamique et versionné** : chaque suggestion, résultat, évaluation, mission et export référence une **édition** et une **version de PQ** immuables dans leur texte.
5. **PAC = plan d'action unique** : une entité métier canonique `usoap_pac` (Corrective Action Plan, libellé UI « PAC / PAC OACI »), pour éviter le doublon PAC et la confusion avec les PAC d'écarts existants.
6. **Human-in-the-loop** : activation d'édition, validation de résultat officiel, validation d'évaluation interne, franchissement des étapes PAC structurantes, clôture de cycle, résolution de déficience = actes humains tracés. L'IA propose, suggère, alerte ; elle n'applique jamais.
7. **Déterminisme et résilience** : stockage, extraction, recherche, évaluations, EI, PAC, cockpit, DG, exports fonctionnent sans LLM. Les fonctions IA passent par l'AI Gateway et restent optionnelles, sourcées, journalisées.
8. **Asynchrone, incrémental, reprenable** : file `usoap_jobs` avec bail, reprise, idempotence ; crons GitHub Actions + déclencheur application.

### 3.2 Conventions et glossaire

- **Édition** : ensemble immuable des PQ d'un référentiel à une date (ex. AGA 2024 Révision 2), avec statut de cycle de vie.
- **PQ (nœud stable `usoap_pq`)** : identité inter-éditions permettant le lignage et la continuité des preuves/évaluations. **Version de PQ (`usoap_pq_versions`)** : contenu verbatim dans une édition.
- **EC / ÉC** : éléments critiques. Canonique en base : `EC-1` à `EC-8` (le source officiel note « ÉC-1 » à « ÉC-8 ») ; libellés officiels dans `usoap_elements_critiques`, à confirmer lors de l'import.
- **Cycle** : période USOAP CMA d'un État/domaine, ouverte par un Full Scope et clôturée après les ICVM et la résolution ou le report des déficiences.
- **Mission officielle** : mission OACI (`full_scope` ou `icvm`) réalisée ou confirmée par l'OACI, avec périmètre/édition/date/résultats. Les travaux internes sont des **préparations** (`usoap_preparations`) et des **simulations** (`usoap_simulations`), jamais comptées dans l'EI officiel ni dans la frise officielle.
- **Résultat officiel** : statut OACI enregistré par PQ pour une mission (`satisfaisant`, `non_satisfaisant`, `non_applicable`, `non_evalue`) avec source, référence et validation humaine.
- **Déficience** : constat officiel rattaché à une mission d'origine, une PQ et un EC, pouvant être adressé par un ou plusieurs PAC.
- **PAC** : plan d'actions correctives de l'État, soumis/accepté par l'OACI, composé d'étapes et d'actions, couvrant plusieurs PQ/déficiences/structures.
- **Évaluation interne** : position AERORISQ par PQ (`satisfaisant`, `non_satisfaisant`, `en_cours_analyse`, `a_verifier`, `na` motivé), validée par un humain, indépendante du statut officiel OACI.

### 3.3 Vue d'ensemble des flux

```
RÉFÉRENTIEL OACI (import DOCX/PDF structuré)
  usoap_editions → usoap_pq / usoap_pq_versions / usage EC & PPQ
  comparaison/lignage humain → impacts → activation d'édition

CYCLE USOAP CMA (usage officiel)
  usoap_cycles
    ├─ Full Scope (mission officielle, édition, périmètre 153 PQ)
    │    → usoap_resultats_officiels + usoap_deficiences (PQ non satisfaisantes)
    │    → usoap_ei_snapshots (officiel, domaine/EC/PPQ)
    ├─ PAC (multi-PQ, multi-déficiences, multi-structures)
    │    soumission OACI → acceptation → 6 étapes → preuves
    ├─ ICVM 1..N (missions officielles successives, périmètre propre)
    │    → nouveaux résultats officiels → EI officiel cumulé → comparaison
    └─ clôture → nouveau cycle (édition/référentiel évolué, nouveau Full Scope)

DOCUMENTS & PREUVES
  usage_documents → versions immuables → extraction → chunks → index FTS/BM25
  preuve localisée (page/section/extrait/date/nature/pertinence) → liaisons PQ × 10 rubriques

ÉVALUATIONS INTERNES
  PQ × cycle × édition → validation humaine → EI interne (domaine/EC/PPQ)
  (a_reviser sur événement sans écraser la dernière évaluation validée)

SURVEILLANCE CONTINUE
  faits (résultat officiel, évaluation, preuve, document, PAC, référentiel)
  → événements → règles déterministes → alertes + a_reviser
  → suggestions IA sourcées (jamais auto-appliquées)

PORTAIL DG (même source, lecture seule)
  API /api/usoap/dg/* → vues/fonctions partagées → espace « Pilotage stratégique USOAP CMA – AGA »
```

### 3.4 Modèle de données (tables `usoap_*`, parties SQL 30+)

Toutes les tables : `ENABLE ROW LEVEL SECURITY`, timestamps `timestamptz`, clés UUID, index ciblés, triggers d'audit/événements. Les tables d'historique/audit sont en insertion seule (aucune mise à jour/suppression applicative).

#### A. Référentiel versionné

- **`usoap_editions`** : `id`, `domaine_code` (défaut `AGA`), `code_edition` (ex. `2024`), `libelle`, `revision`, `langue`, `date_edition`, `date_reception`, `source_document_id`, `empreinte_source`, `nb_pq_attendu`, `nb_pq_importees`, `statut` (`brouillon | active | remplacee | archivee`), `metadata`, `importe_par`, `valide_par`, `valide_le`, `created_at`, `updated_at`. **Index unique partiel : une seule édition `active` par domaine.** L'activation est un acte humain validé et tracé.
- **`usoap_elements_critiques`** : `code` PK (`EC-1`..`EC-8`), `libelle`, `libelle_source`, `ordre`, `actif`. Seed référentiel ; libellés officiels OACI à valider.
- **`usoap_pq`** : nœud stable (`id`, `domaine_code`, `code_canonique`, `actif`, timestamps), `UNIQUE(domaine_code, code_canonique)`.
- **`usoap_pq_versions`** : contenu verbatim par édition : `id`, `pq_id`, `edition_id`, `numero_affiche`, `question_texte` NOT NULL, `directives_texte` NOT NULL, `references_oaci`, `ppq` boolean (défaut false), `ec_code` FK `usoap_elements_critiques`, `notes_auditeur` (extrait dérivé sans altération du texte source), `ordre`, `empreinte_contenu`, `statut_ligne` (`active | supprimee | fusionnee | scindee | remplacee`), `metadata`, `created_at`. `UNIQUE(edition_id, numero_affiche)`, `UNIQUE(pq_id, edition_id)`. Trigger interdisant toute modification de texte après validation de l'édition.
- **`usoap_pq_lignage`** : `edition_source_id`, `edition_cible_id`, `pq_source_id`, `pq_cible_id`, `type_relation` (`inchangee | revisee | fusionnee_vers | scindee_depuis | supprimee | ajoutee`), `justification`, `statut` (`propose | valide | rejete`), `propose_par`, `valide_par`, `valide_le`. Validation humaine obligatoire ; aucune application automatique.
- **`usoap_referentiel_imports`** : `edition_id`, `fichier_nom`, `fichier_path`, `sha256`, `statut` (`en_attente | analyse | a_valider | valide | rejete`), `rapport_controle jsonb` (153 attendues, uniques, champs vides, répartition EC/PPQ, écarts), `donnees_brutes jsonb`, `cree_par`, `valide_par`.
- **`usoap_referentiel_amendements`** : lignes du tableau des amendements (numéro ancien/nouveau, type, description, données brutes) rattachées à l'édition ; indices de lignage historiques, jamais appliqués automatiquement aux preuves.
- **`usoap_analyses_impact_referentiel`** + **`usoap_analyses_impact_lignes`** : comparaison d'éditions, impact sur preuves/évaluations/PAC ; décision humaine (`a_revoir | maintenir | reclasser | invalider`), commentaire, traité par/le.

#### B. Cycles, missions officielles, résultats officiels et déficiences

- **`usoap_cycles`** : `id`, `domaine_code`, `code` (unique), `libelle`, `statut` (`en_cours | cloture | archive`), `date_ouverture`, `date_cloture`, `edition_initiale_id`, `created_by`, `valide_par`, `valide_le`, `created_at`, `updated_at`. Index unique partiel : un seul cycle `en_cours` par domaine. L'ouverture/clôture est un acte humain tracé.
- **`usoap_missions`** (missions **officielles OACI** uniquement) : `id`, `cycle_id`, `type_mission` (`full_scope | icvm`), `code_oaci`, `titre`, `ordre_sequence` (1 = Full Scope, 2..N = ICVM), `date_debut`, `date_fin`, `date_confirmation_oaci`, `statut` (`confirmee_oaci | realisee | annulee`), `edition_id` NOT NULL (édition du référentiel utilisée, figée à la création), `perimetre_type` (`complet | partiel | cible`), `perimetre jsonb` (instantané), `document_rapport_id` (document source officiel), `reference_oaci`, `observations`, `cree_par`, `valide_par`, `valide_le`, `created_at`, `updated_at`.
  - Un seul Full Scope par cycle (index unique partiel) : un nouveau Full Scope ouvre un nouveau cycle.
  - Une mission `realisee` exige `date_fin` et au moins un résultat officiel ou un rapport source ; une mission future n'est affichée dans la chronologie que si `statut = 'confirmee_oaci'` et `date_confirmation_oaci` renseignée.
- **`usoap_mission_pq`** : périmètre détaillé : `mission_id`, `pq_id`, `pq_version_id`, `incluse` boolean, `commentaire`, `UNIQUE(mission_id, pq_id)`. Pour un Full Scope, toutes les PQ de l'édition sont incluses par défaut ; pour une ICVM, sous-ensemble explicite.
- **`usoap_resultats_officiels`** : `id`, `cycle_id`, `mission_id`, `pq_id`, `pq_version_id` (détermine l'édition), `statut_officiel` (`satisfaisant | non_satisfaisant | non_applicable | non_evalue`), `date_resultat`, `reference_oaci`, `source_document_id`, `observation`, `actif` boolean, `remplace_id` (self-ref, correction), `statut_enregistrement` (`saisi | valide | corrige`), `saisi_par`, `saisi_le`, `valide_par`, `valide_le`, `created_at`.
  - Unique actif : un seul résultat actif par `(mission_id, pq_id)`.
  - **Append-only** : pas de suppression ; correction = nouveau record avec `remplace_id`, ancien passé `corrige/actif=false` par trigger, audit complet. Seul un résultat validé (`valide`) entre dans l'EI officiel. Aucune donnée interne n'écrit cette table.
- **`usoap_deficiences`** : `id`, `cycle_id`, `mission_origine_id` (Full Scope ou ICVM ayant identifié la déficience), `pq_id`, `pq_version_id`, `ec_code`, `code_officiel`, `libelle`, `description`, `reference_oaci`, `source_document_id`, `date_identification`, `statut_interne` (`ouverte | en_traitement | mise_en_oeuvre_demontree | efficacite_verifiee | resolue_interne`), `statut_officiel` (`ouverte | resolue_oaci`), `date_resolution_interne`, `date_resolution_officielle`, `pac_principal_id`, `saisi_par`, `valide_par`, `valide_le`, timestamps. Le statut interne est dérivé des étapes PAC validées (service/trigger) ; le statut officiel n'est modifié que par un résultat/une confirmation OACI validée.
- **`usoap_resultats_officiels_liens`** (optionnel) : lien entre un résultat officiel et la déficience confirmée/résolue, pour tracer les reclassements.

#### C. Documents, extraction, index et preuves

- **`usoap_documents`** : fiche unique : `id`, `titre`, `type_document`, `emetteur`, `reference`, `version_libelle`, `date_document`, `langue`, `statut_cycle_vie` (`brouillon | actif | remplace | obsolete | archive`), `origine` (`televerse | lien_externe | interne_aerorisq`), `origine_table`, `origine_id`, `url_source`, `fichier_nom`, `fichier_mime`, `fichier_taille`, `version_courante_id`, `empreinte_sha256`, `description`, `metadata`, `created_by`, `deleted_at`, timestamps.
  - `origine = interne_aerorisq` : simple référence à l'entité AERORISQ existante (surveillance, écart, registre, rapport, checklist…) résolue côté serveur, **sans copie physique**. Un document unique peut servir plusieurs PQ.
- **`usoap_document_versions`** : versions immuables : `id`, `document_id`, `numero_version`, `fichier_path` (bucket privé), `fichier_nom`, `fichier_mime`, `fichier_taille`, `sha256`, `date_document`, `motif`, `depose_par`, `depose_le`, `statut` (`active | remplacee | obsolete | archivee`), `UNIQUE(document_id, numero_version)`. Nouvelle version = nouvel objet, jamais d'écrasement.
- **`usoap_document_extractions`** : `document_id`, `version_id`, `methode` (`docx_natif | xlsx_natif | pdf_texte | ocr_vision | saisie_manuel`), `statut`, `texte_integral`, `structure jsonb`, `nb_pages`, `empreinte_texte`, `modele_ia`, `job_id`, `erreur`, `termine_le`.
- **`usoap_document_chunks`** : `document_id`, `version_id`, `extraction_id`, `chunk_id`, `page`, `section`, `paragraphe`, `offset_debut`, `offset_fin`, `texte`, `empreinte`, `ordre`, `tsv tsvector GENERATED ... ('french', coalesce(section,'') || ' ' || texte)` + index GIN. Recherche déterministe SQL full-text + ré-ordonnancement BM25/trigrammes local.
- **`usoap_chunk_embeddings`** (optionnel) : cache local par chunk/modèle si Ollama disponible ; jamais requis.
- **`usoap_rubriques`** : 10 rubriques seed (proposition à valider : 1 Cadre légal et réglementaire ; 2 Politiques, manuels et procédures ; 3 Organisation, rôles et responsabilités ; 4 Programmes, plans et objectifs ; 5 Ressources humaines, formation et compétences ; 6 Ressources techniques, infrastructures et outils ; 7 Enregistrements de mise en œuvre et données d'exploitation ; 8 Activités de surveillance, contrôle et inspections ; 9 Traitement des écarts, actions correctives et amélioration continue ; 10 Preuves d'efficacité et résultats mesurés).
- **`usoap_preuves`** : preuve localisée et réutilisable : `document_id`, `version_id`, `extraction_id`, `chunk_id`, `localisation_texte`, `localisation_jsonb`, `extrait_texte`, `date_preuve`, `nature` (`documentaire | operationnelle | conception | mise_en_oeuvre | efficacite`), `pertinence` (`directe | indirecte | complementaire | faible | non_pertinente`), `etat_validation` (`brouillon | proposee_ia | en_attente | validee | rejetee | obsolete`), `source_creation` (`humain | import | ia_suggestion`), `valide_par`, `valide_le`, `motif_validation`, `obsolete_le`, `metadata`, timestamps.
- **`usoap_pq_preuves`** : liaison preuve ↔ PQ ↔ rubrique : `pq_id`, `preuve_id`, `rubrique_id`, `role` (`preuve_principale | preuve_complementaire`), `commentaire`, `statut_lien` (`actif | retire`), `ajoute_par/le`, `retire_par/le`, `UNIQUE(pq_id, preuve_id, rubrique_id)`. Le dossier PQ = matrice 10 rubriques × preuves liées, avec états de validation et couverture.

#### D. Évaluations internes

- **`usoap_evaluations`** : état courant par `(cycle_id, pq_id, edition_id)` unique : `statut_interne` NOT NULL (`satisfaisant | non_satisfaisant | en_cours_analyse | a_verifier | na`), `justification` (obligatoire si `na`), `synthese`, `statut_interne_valide` (dernier statut validé conservé pour le calcul), `source_decision` (`humain | ia_suggestion`), `etat_cycle_vie` (`brouillon | en_attente_validation | valide | a_reviser | archive`), `a_reviser` boolean, `motif_a_reviser`, `propose_par`, `propose_le`, `valide_par`, `valide_le`, `version` int, timestamps.
  - Un enregistrement `a_reviser` **conserve** le dernier statut validé dans l'EI interne tant qu'un humain n'a pas revalidé (pas de baisse/augmentation automatique).
  - L'IA peut produire une suggestion isolée dans `usoap_suggestions_ia`, jamais une évaluation validée.
- **`usoap_evaluation_historique`** : append-only (`evaluation_id`, `version`, `statut_interne`, `justification`, `synthese`, `etat_cycle_vie`, `a_reviser`, `motif_a_reviser`, `acteur_id`, `acteur_role`, `action`, `commentaire`, `created_at`). Aucune mise à jour/suppression autorisée par RLS pour les rôles applicatifs.

#### E. PAC / PAC OACI (Corrective Action Plans)

- **`usoap_pac`** : `id`, `cycle_id` NOT NULL, `reference` UNIQUE, `titre`, `description`, `origine` (`evaluation_interne | audit_oaci | mission_icvm | revue_documentaire | autre`), `statut_soumission_oaci` (`non_soumis | soumis_en_attente | accepte | retourne_complement | rejete`), `date_soumission`, `date_evaluation_oaci`, `date_acceptation`, `reference_oaci`, `document_soumission_id`, `statut_mise_en_oeuvre` (dérivé : `planifie | en_cours | declare_realise | mise_en_oeuvre_demontree | efficacite_verifiee | deficience_resolue | annule`), `etape_courante` (dérivé), `ec_principal` (EC de la déficience/PQ chef de file, pour agrégats non dupliqués), `echeance_cible`, `responsable_structure_id`, `responsable_id`, `created_by`, `created_at`, `updated_at`, `deleted_at`, `valide_par`, `valide_le`.
  - La soumission OACI et la mise en œuvre sont **deux axes distincts** : un PAC peut être accepté et non démarré, ou retourné pour complément.
- **`usoap_pac_pq`** : couverture multi-PQ : `pac_id`, `pq_id`, `pq_version_id`, `commentaire`, `UNIQUE(pac_id, pq_id)`.
- **`usoap_pac_deficiences`** : `pac_id`, `deficience_id`, `role` (`principale | complementaire`), `UNIQUE(pac_id, deficience_id)`.
- **`usoap_pac_structures`** : `pac_id`, `structure_id`, `role` (`responsable | appui | concernee`), `commentaire` ; un seul rôle `responsable` par PAC (index unique partiel) pour les agrégats par structure.
- **`usoap_structures`** : `id`, `nom`, `code`, `type` (`direction | service | bureau | exploitant | autre`), `parent_id`, `actif`. Descriptif uniquement, sans effet de permission (conforme à la règle organisation ANACIM).
- **`usoap_pac_actions`** (décomposition optionnelle) : `pac_id`, `ordre`, `libelle`, `description`, `responsable_id`, `structure_id`, `date_debut_prevue`, `date_fin_prevue`, `date_fin_reelle`, `statut` (`planifiee | en_cours | realisee | verifiee`).
- **`usoap_pac_etapes`** : les 6 étapes : `pac_id`, `etape` (`planifiee | en_cours | declaree_realisee | mise_en_oeuvre_demontree | efficacite_verifiee | deficience_resolue`), `statut` (`a_faire | en_cours | atteinte | non_atteinte | non_applicable`), `date_prevue`, `date_atteinte`, `declaree_par`, `realisee_par`, `validee_par`, `validee_le`, `niveau_validation` (`interne | officielle_oaci`), `commentaire`, `ordre`, `UNIQUE(pac_id, etape)`.
  - Transitions contrôlées (service + trigger) : une étape ne peut être `atteinte` que si la précédente est `atteinte` ou `non_applicable` justifié ; `declaree_realisee` = déclaration de la structure responsable ; `mise_en_oeuvre_demontree` et `efficacite_verifiee` exigent des preuves liées validées et une validation humaine distincte de la déclaration ; `deficience_resolue` exige `efficacite_verifiee` atteinte.
  - La mention `niveau_validation = officielle_oaci` n'est possible que si une confirmation/référence OACI est enregistrée et validée ; sinon l'étape reste interne (affichée « résolue — validation interne, en attente de confirmation OACI »).
- **`usoap_pac_preuves`** : `pac_id`, `etape`, `preuve_id`, `role`, `commentaire`, `ajoute_par`, `ajoute_le`.
- **`usoap_pac_evenements`** : historique append-only des soumissions, décisions OACI, changements d'étapes, validations, preuves et motifs.
- **Lien optionnel avec l'existant** : `usoap_pac_liens_ecarts` (`pac_id`, `ecart_id` FK `ecarts`, lecture seule côté écart). Aucune modification du cycle de vie des écarts ni des PAC existants.

#### F. Moteur et historique EI

- **`usoap_ei_snapshots`** (append-only) : `id`, `cycle_id`, `edition_id`, `mission_id` (nullable), `type_ei` (`officiel | interne`), `portee` (`domaine | ec | ppq`), `ec_code` (nullable), `ppq_only` boolean, `portee_calcul` (`mission | cumul_cycle | edition`), `nb_satisfaisantes`, `nb_non_satisfaisantes`, `nb_non_applicables`, `nb_non_evaluees`, `nb_applicables`, `valeur` numeric(5,2) nullable, `taux_couverture` numeric(5,2) (part des PQ évaluées/valables), `formule_version`, `declencheur` (`mission_officielle | resultat_officiel_valide | resultat_officiel_corrige | evaluation_interne_validee | edition_activee | recalcul_manuel`), `source_evenement_id`, `calcule_le`, `calcule_par`, `details jsonb` (identifiants et statuts des PQ composant le calcul).
- **`usoap_alertes`** : `cycle_id`, `pq_id` nullable, `ec_code` nullable, `type_alerte` (`pac_retard | pac_non_accepte | deficience_persistante | ec_difficulte | ppq_non_satisfaisante | preuve_efficacite_manquante | evolution_ei_defavorable | nouvelle_preuve | contradiction_potentielle | preuve_obsolete | evaluation_a_revoir | changement_referentiel | couverture_insuffisante | autre`), `gravite` (`info | avertissement | majeure | critique`), `niveau_strategique` boolean (visible portail DG), `titre`, `detail`, `source_type`, `source_id`, `origine` (`systeme | ia | humain`), `statut` (`nouvelle | en_revue | resolue | ignoree`), `traite_par`, `traite_le`, `decision`, `commentaire`, `created_at`.
- **`usoap_evenements`** (append-only) : journal événementiel métier (types : mission/resultat, evaluation, preuve, document, PAC, référentiel, édition, alerte, export, etc.) servant aux règles incrémentales et à la reconstruction des états datés.
- **`usoap_audit_log`** (append-only) : `acteur_id`, `acteur_role`, `action`, `entite_type`, `entite_id`, `avant jsonb`, `apres jsonb`, `motif`, `created_at` ; couvre aussi les consultations sensibles DG si activé.

#### G. Préparations internes, simulations, exports, jobs

- **`usoap_preparations`** : missions internes de préparation (`type_preparation` : `full_scope_blanc | icvm_blanche | revue_interne`), `statut` (`brouillon | en_preparation | terminee | archivee`), `edition_id`, `cycle_cible_id` nullable, `perimetre jsonb`, `date_cible`, `objectifs`, `created_by`, timestamps. **N'alimente ni l'EI officiel ni la frise officielle.**
- **`usoap_preparation_pq`** : périmètre explicite (sous-ensemble de PQ, jamais toutes par défaut) : `preparation_id`, `pq_id`, `pq_version_id`, `incluse`, `priorite`, `commentaire`.
- **`usoap_preparation_indicateurs`** (optionnel, snapshots) : composantes transparentes de l'indicateur interne de préparation (couverture rubriques, évaluations validées, alertes, étapes PAC, preuves non validées), libellé explicitement « indicateur interne AERORISQ — non officiel ».
- **`usoap_simulations`** : exercices « auditeur OACI » (`preparation_id`, `perimetre`, `resultat`, `sources`, `modele`, `created_by`, `created_at`) ; résultats pédagogiques sourcés, jamais présentés comme statut officiel.
- **`usoap_exports`** : `type_export` (`dossier_pq | dossier_cycle | synthese_cap | rapport_evaluation | archive_preuves | tableau_bord`), `format` (`pdf | docx | xlsx | zip`), `mode` (`travail | valide`), `perimetre jsonb`, `statut`, `fichier_path`, `fichier_nom`, `taille`, `sha256`, `genere_par`, `created_at`, `termine_le`, `metadata jsonb` (avertissements, preuves non validées incluses).
- **`usoap_jobs`** : `id`, `type_job` (`import_referentiel | comparer_referentiel | analyser_impact_referentiel | extraire_document | indexer_document | analyser_impact_document | suggestion_ia | simulation_auditeur | export_dossier | recalcul_ei | controle_alertes`), `statut` (`en_attente | en_cours | termine | echec | annule`), `priorite`, `dedupe_key`, `payload`, `resultat`, `etape`, `progression`, `erreur`, `tentatives`, `max_tentatives`, `verrou_par`, `verrou_le`, `demarre_le`, `termine_le`, `cree_par`, timestamps. Index unique partiel sur `dedupe_key` pour les jobs actifs ; fonction SQL `claim_usoap_jobs` (`FOR UPDATE SKIP LOCKED`) ; requeue sur bail expiré ; crons `/api/cron/usoap-jobs`.
- **`usoap_suggestions_ia`** : cible (`preuve | evaluation | lien_pq | impact | pac | simulation`), contenu, sources citées (chunks/PQ/preuves), modèle, tâche, statut (`proposee | acceptee | rejetee | expiree`), traité par/le.

#### H. Relations structurantes (synthèse)

```
usoap_cycles 1─N usoap_missions (1 Full Scope ; N ICVM ; N missions ordonnées)
usoap_cycles 1─N usoap_pac ─N:M─ usoap_pq / usoap_deficiences / usoap_structures
usoap_cycles 1─N usoap_deficiences ─N:1─ usoap_pq_version (→ edition, EC, PPQ)
usoap_cycles 1─N usoap_evaluations ─N:1─ usoap_pq (édition)
usoap_cycles 1─N usoap_ei_snapshots (officiel/interne × domaine/EC/PPQ)
usoap_missions 1─N usoap_resultats_officiels ─N:1─ usoap_pq_version
usoap_documents 1─N versions → extractions → chunks → embeddings
usoap_preuves N─1 document/version/chunk ; N:M PQ (× rubrique)
usoap_evaluations 1─N historique ; usoap_pac 1─6 etapes + actions + preuves + événements
usoap_evenements / usoap_alertes / usoap_audit_log / usoap_jobs (transverses)
```

---

## 4. Règles métier, calculs et mise à jour

### 4.1 Moteur de calcul EI (déterministe, SQL + services)

**Formule unique** : `EI = (Nombre de PQ satisfaisantes / Nombre de PQ applicables) × 100`, arrondi d'affichage 1 décimale, valeur stockée numeric(5,2), aucune confusion entre arrondi d'affichage et valeur de calcul.

- **EI officiel — portée domaine AGA** : population = PQ de l'édition active (ou de l'édition de la mission), périmètre AGA complet. Numérateur = PQ dont le **dernier résultat officiel actif validé** dans le cycle a `statut_officiel = 'satisfaisant'` ; dénominateur = PQ applicables = total édition − PQ `non_applicable` officielles. Les PQ sans résultat officiel sont comptées `non_evaluees` dans le dénominateur et signalées par `taux_couverture`. Aucune valeur officielle n'est affichée avant le premier résultat officiel validé (affichage « EI officiel non disponible »).
- **EI officiel — portée mission** : calcul sur le périmètre de la mission (`usoap_mission_pq`). Pour une ICVM partielle, c'est un **EI de périmètre partiel**, toujours étiqueté comme tel, non comparable directement à l'EI domaine.
- **EI officiel — cumul cycle** : dernier résultat officiel actif par PQ toutes missions du cycle (report du dernier résultat connu ; une ICVM ne réévalue qu'un sous-ensemble). Snapshot à chaque validation/correction.
- **EI officiel par EC / PPQ** : même formule restreinte aux PQ dont `ec_code = EC-x` / `ppq = true`, dénominateur propre (PQ applicables du sous-ensemble). Dénominateur nul → « N/D » (jamais 0).
- **EI interne — portée domaine/EC/PPQ** : uniquement les **évaluations internes validées** (`etat_cycle_vie = valide`, ou dernier statut validé conservé en cas de `a_reviser`). Numérateur = PQ avec `statut_interne_valide = satisfaisant` ; dénominateur = PQ applicables = total édition − PQ avec évaluation interne validée `na` et justification non vide. `en_cours_analyse`, `a_verifier`, `non_satisfaisant`, non évaluées et brouillons ne comptent pas au numérateur. `taux_couverture` = évaluations internes validées / PQ applicables. Toujours affiché « Estimation interne AERORISQ — non officielle OACI ».
- **Règles de non-contamination** :
  - un résultat officiel n'écrit jamais `usoap_evaluations` ; une évaluation interne n'écrit jamais `usoap_resultats_officiels` ;
  - une étape PAC (y compris `declaree_realisee`, `mise_en_oeuvre_demontree`, `efficacite_verifiee`, `deficience_resolue`) ne modifie **jamais** l'EI interne ni l'EI officiel ; seule une évaluation interne revalidée modifie l'EI interne, seul un résultat officiel validé modifie l'EI officiel ;
  - un changement d'édition ne mélange pas les populations : chaque snapshot porte `edition_id` ; pas de comparaison officielle/interne sans étiquette.
- **Recalcul automatique** : fonction SQL déterministe `fn_usoap_calcul_ei(p_cycle_id, p_edition_id, p_type, p_portee, p_ec, p_ppq, p_portee_calcul)` + insertion du snapshot ; déclencheurs sur validation/correction de `usoap_resultats_officiels`, validation d'évaluation interne, activation d'édition ; job `recalcul_ei` de rattrapage idempotent. Chaque snapshot référence l'événement source et conserve les composantes (`details`).
- **Historique et variations** : `usoap_ei_snapshots` en insertion seule ; vue `v_usoap_ei_series` (par type, portée, EC, PPQ, cycle, édition) ; variation = `valeur(T2) − valeur(T1)` en points, plus variation relative si T1 > 0 ; série chronologique par mission/date de validation. Comparaison uniquement de snapshots de même édition/portée ; les autres sont signalés « non comparables ».

### 4.2 PAC — cycle de vie et indicateurs

- **Soumission OACI** (axe administratif) : `non_soumis` → `soumis_en_attente` → (`accepte` | `retourne_complement` | `rejete`). `retourne_complement` repasse en `soumis_en_attente` après nouvelle soumission (historique conservé). Toutes transitions humaines tracées (`usoap_pac_evenements`).
- **Mise en œuvre** (axe 6 étapes) : `planifiee` → `en_cours` → `declaree_realisee` → `mise_en_oeuvre_demontree` → `efficacite_verifiee` → `deficience_resolue`. Une étape n'est jamais sautée ; `non_applicable` exige un motif et empêche `deficience_resolue` sauf décision admin tracée. `statut_mise_en_oeuvre` et `etape_courante` sont dérivés (jamais saisis librement).
- **Déficience résolue** : interne lorsque l'étape 6 est atteinte et validée ; officielle seulement sur confirmation OACI enregistrée validée. Affichage distinct « résolue (interne) » / « résolue (confirmée OACI) ».
- **Retard** : PAC dont la `date_prevue` d'une étape requise non atteinte est dépassée, ou dont l'`echeance_cible` est dépassée sans `deficience_resolue`. Détail par étape ; règle exacte à confirmer (§7).

**Indicateurs de comptage (global et par EC, filtrés cycle/édition)** :

| Indicateur | Définition |
|---|---|
| Total PAC | PAC non annulés du cycle |
| Non soumis | `statut_soumission_oaci = non_soumis` |
| Soumis à l'OACI | PAC ayant déjà été soumis (`date_soumission` non nulle / statut ≠ `non_soumis`) |
| En attente d'évaluation | `soumis_en_attente` |
| Acceptés | `accepte` |
| Retournés pour complément | `retourne_complement` |
| Rejetés | `rejete` |
| En cours de mise en œuvre | acceptés et étape courante entre `en_cours` et avant `declaree_realisee` |
| Déclarés réalisés | étape `declaree_realisee` atteinte |
| Mise en œuvre démontrée | étape `mise_en_oeuvre_demontree` atteinte |
| Efficacité vérifiée | étape `efficacite_verifiee` atteinte |
| Déficiences résolues | déficiences liées dont l'étape `deficience_resolue` est atteinte validée (distinguer officielle OACI) |
| PAC en retard | règle de retard ci-dessus |

- **Agrégation par EC** : `ec_principal` du PAC pour les totaux par EC sans double comptage ; les PAC multi-EC sont signalés et accessibles dans une vue « associations EC » (comptage multiple explicitement libellé). Une déficience appartient à un seul EC (celui de sa PQ).
- **Agrégation par structure** : PAC multi-structures compté sous sa structure `responsable` ; les structures `appui`/`concernees` apparaissent dans le détail.

**Indicateurs de performance (formules documentées dans l'UI)** :

| Indicateur | Formule | Dénominateur nul |
|---|---|---|
| Taux d'avancement administratif des PAC | PAC acceptés / Total PAC du cycle | N/D |
| Taux de soumission (complément) | PAC soumis (hors non soumis) / Total PAC | N/D |
| Taux de mise en œuvre démontrée | PAC avec étape `mise_en_oeuvre_demontree` atteinte validée / PAC acceptés | N/D |
| Taux d'efficacité vérifiée | PAC avec étape `efficacite_verifiee` atteinte validée / PAC acceptés | N/D |
| Taux de résolution effective des déficiences (interne) | Déficiences avec étape `deficience_resolue` atteinte validée / Total déficiences du cycle | N/D |
| Taux de résolution officielle des déficiences | Déficiences `resolue_oaci` / Total déficiences du cycle | N/D |

Les taux sont affichés avec numérateur et dénominateur visibles (transparence), et un badge « interne » ou « officiel » selon la source.

### 4.3 Graphiques PAC et drill-down

Service `lib/usoap/cockpit/pac.ts` (fonctions pures d'agrégation) + vues SQL `v_usoap_ec_synthese`, `v_usoap_pac_synthese_cycle`, exposé par `GET /api/usoap/cockpit/pac?cycle_id=&vue=` (mêmes données pour module et DG via wrapper). Les 6 graphiques interactifs, alimentés par les données réelles (aucune valeur codée en dur) :

1. **Barres empilées par EC** : progression des PAC par EC (états de mise en œuvre, 6 étapes ; filtre administratif possible).
2. **Anneau** : répartition des PAC par statut (soumission OACI et/ou mise en œuvre selon sélecteur, libellés de statut clairs).
3. **Courbe mensuelle** : évolution mensuelle des PAC — état à fin de mois reconstruit depuis les dates d'étapes/événements réels (`date_atteinte`, transitions de soumission) ; aucun mois futur inventé.
4. **Comparatif par EC** : déficiences résolues (interne/officielle) par EC.
5. **Barres par structure** : PAC en retard par structure responsable (responsable unique, détail multi-structures au clic).
6. **Barres / jauge** : PAC dont l'efficacité reste à démontrer (étapes 4/5 non atteintes), par EC.

**Drill-down** : clic sur un EC (ou un segment) → panneau/onglet filtré `EC-x` listant PQ concernées, déficiences, PAC associés, responsables (structure + utilisateur), échéances, preuves liées (validées/en attente) et alertes. API détail `GET /api/usoap/cockpit/ec/[code]?cycle_id=`. Bibliothèque de graphes : `components/ui/charts/*` et `recharts` déjà présents ; accessibilité (tableau de données alternatif, labels, clavier) via les composants existants.

### 4.4 Historique inter-missions et comparaison

- **Frise du cycle** (`GET /api/usoap/cycles/[id]/chronologie`) : événements réels uniquement — Full Scope réalisé, résultats officiels validés, PAC soumis/accepté, étapes PAC atteintes (dates validées), ICVM confirmées/réalisées, nouveaux Full Scope. Les dates prévues ne créent pas d'événement ; une mission future n'apparaît que `confirmee_oaci` avec sa référence/date de confirmation.
- **Comparateur de missions** (`GET /api/usoap/comparaisons?cycle_id=&mission_a=&mission_b=`) : sur le périmètre de la mission B, statut officiel par PQ A vs B (reclassée satisfaisante, dégradée, inchangée, non réévaluée), déficiences résolues/persistantes/nouvelles, évolution des PAC entre les deux dates (états datés reconstruits depuis `usoap_pac_etapes`/événements), deltas d'EI officiel par domaine/EC/PPQ, côté interne indicatif séparé.
- **Vue historique** : séries EI officiel et interne par mission (snapshots), PAC à date, déficiences ; graphiques chronologiques ; comparaison de deux missions successives avec mise en évidence des améliorations et déficiences persistantes.

### 4.5 Surveillance continue, alertes et mise à jour

- Chaque écriture structurante émet un `usoap_evenement` (triggers SQL + services) ; les règles déterministes évaluent l'impact et créent/mettent à jour `usoap_alertes` et le marquage `a_reviser` (sans jamais modifier un statut validé).
- Règles minimales : changement d'édition/impact référentiel ; nouvelle version/obsolescence de document lié à une preuve ; preuve retirée/rejetée/expirée ; évaluation interne impactée ; PAC en retard ou non accepté ; preuve d'efficacité manquante pour étape 4/5 ; résultat officiel dégradé ou EI en baisse ; PPQ non satisfaisante ; déficience persistante entre missions ; EC sous seuil ou en baisse.
- Seuils d'alerte paramétrables (table `usoap_parametres` ou config admin — à créer, valeurs par défaut proposées à valider).
- Les alertes stratégiques DG = alerte `niveau_strategique = true` du même flux ; aucune table d'alertes parallèle.
- Suggestions IA (assistant, analyse d'impact, contradictions) : tâches AI Gateway dédiées, local-first, stockées dans `usoap_suggestions_ia` avec sources citées ; acceptation humaine uniquement.

---

## 5. Intégration dans le portail existant du DG ANACIM

### 5.1 Principe d'intégration additive

- **Nouveau module de navigation** : `dg-usoap-aga`, libellé « **Pilotage stratégique USOAP CMA – AGA** », groupe « Pilotage », `roles: ['dg_anacim']` (admin y accède par `*`). Ajout dans `PERMISSIONS.dg_anacim.modules` (`lib/config.ts`), `AppNav.tsx`, libellé `AppShell.tsx`, chargement paresseux dans `app/page.tsx` (composant `components/modules/usoap-aga/dg/DgUsoapAgaModule.tsx`).
- **Aucun portail parallèle, aucune modification des modules DG existants** (`DgDashboardModule`, `PilotageSecuriteModule`, `ConformiteControleModule`, `DecisionsImpactModule`, `SignaturesModule`). L'espace réutilise `ModuleHeader`, `Card`, `Tabs`, `Badge`, `components/ui/charts/*` et l'identité ANACIM.
- **Données** : API dédiées `/api/usoap/dg/*`, en lecture seule, appelant les **mêmes services/vues** que le module USOAP AGA. Pas de chargement dans le store Zustand global (pas d'impact sur `loadInitialData` ni sur les workflows existants), pas de double saisie, pas de copie de données.
- **Droits** : `dg_anacim` = lecture seule (aucun bouton de création/modification/validation dans l'espace DG ; RLS SELECT uniquement ; API en GET uniquement avec contrôle de rôle) ; `admin` peut y accéder (bypass `*`) ; `inspector` utilise le module opérationnel `usoap-aga`, pas l'espace DG (sauf décision §7).

### 5.2 Contenu de l'espace DG (mapping exigences → APIs)

| Section | Contenu | Source de calcul | API |
|---|---|---|---|
| **A. Situation du cycle** | Dernier Full Scope (date, référence), date dernière mission, situation du cycle (`en_cours`/clôturé), nb ICVM réalisées, date dernière ICVM, prochaine mission **uniquement si confirmée OACI** (date confirmée + référence, sinon rien), version du référentiel applicable | `usoap_cycles`, `usoap_missions`, `usoap_editions` | `GET /api/usoap/dg/situation` |
| **B. Situation des PAC** | Soumis, acceptés, en attente d'évaluation, retournés pour complément, en cours d'exécution, déclarés réalisés, déficiences avec efficacité vérifiée, en retard | Vues PAC (`v_usoap_pac_synthese_cycle`, `v_usoap_ec_synthese`) | `GET /api/usoap/dg/pac` |
| **C. Performance EI** | EI officiel AGA, EI interne estimé AGA, par EC, PPQ, évolution depuis dernier Full Scope et après chaque ICVM | `usoap_ei_snapshots` + `fn_usoap_calcul_ei` | `GET /api/usoap/dg/ei`, `GET /api/usoap/dg/ei/series` |
| **D. Progression PAC** | Progression globale, par EC, répartition par statut, évolution mensuelle, retards, efficacité restant à démontrer | Mêmes datasets que cockpit PAC | `GET /api/usoap/dg/pac/graphiques` |
| **E. Éléments critiques EC-1..EC-8** | EI officiel, EI interne, nb PQ non satisfaisantes, nb PAC associés, déficiences résolues, difficultés principales ; clic → détails autorisés (PQ/PAC/preuves/échéances) | `v_usoap_ec_synthese`, détail filtré | `GET /api/usoap/dg/elements-critiques`, `GET /api/usoap/dg/ec/[code]` |
| **F. Chronologie du cycle** | Frise : Full Scope → PAC soumis → PAC accepté → mise en œuvre → ICVM 1 → ICVM 2 → … → nouveau Full Scope | Événements réels validés/confirmés uniquement | `GET /api/usoap/dg/chronologie` |
| **G. Alertes stratégiques** | PAC en retard, PAC non acceptés, déficiences persistantes, EC en difficulté, PPQ non satisfaisantes, preuves d'efficacité manquantes, évolutions défavorables EI | `usoap_alertes` (`niveau_strategique = true`) | `GET /api/usoap/dg/alertes` |

Les écrans C et D affichent systématiquement un badge « **Officiel OACI** » ou « **Estimation interne AERORISQ — non officielle** » ; les deux séries peuvent être juxtaposées mais jamais fusionnées en une seule courbe. Les montants sont toujours accompagnés de la période, du cycle et de l'édition concernés. La section E est cliquable pour les utilisateurs autorisés (`GET /api/usoap/dg/ec/[code]` renvoie uniquement un sous-ensemble lecture seule adapté au DG, tracé dans `usoap_audit_log` si la consultation détaillée est activée).

### 5.3 API et services

**Services (`lib/usoap/`)** :
- `types.ts`, `constantes.ts` (statuts, étapes, 10 rubriques, EC, rôles) ;
- `referentiel/` : import DOCX structuré, contrôle complétude, comparaison, lignage, impacts ;
- `cycles/` : cycles, missions officielles, résultats officiels, déficiences, chronologie ;
- `ei/moteur.ts` : calcul pur (testable) + persistance snapshots + séries/variations ;
- `pac/` : création, soumission, acceptation, étapes/transitions, déficiences, preuves, historique ;
- `cockpit/` : agrégations PAC (global/EC/structure/mensuel), indicateurs de performance, alertes, drill-down ;
- `historique/comparateur.ts` : comparaison de missions, reclassements, états datés ;
- `documents/`, `preuves/`, `evaluations/` : upload privé, versions, extraction/index, preuves multi-PQ, évaluations internes ;
- `preparations/`, `simulations/`, `assistant/`, `exports/` ;
- `jobs/queue.ts`, `audit.ts`.

**Routes API USOAP (toutes `requireAuth` + rôle)** :
- Référentiel : `GET/POST /api/usoap/referentiel/editions`, `POST .../import`, `POST .../compare`, `POST .../activate`, `GET .../pq`, `GET .../impact`.
- Documents : `GET/POST /api/usoap/documents`, `POST .../upload` (bucket privé), `GET .../[id]/fichier`, `POST .../[id]/versions`, `POST .../[id]/extraire`, `GET .../recherche`.
- Preuves : `GET/POST/PATCH /api/usoap/preuves`, `POST .../[id]/valider`, `POST .../[id]/lier`.
- Évaluations : `GET /api/usoap/evaluations`, `POST .../soumettre`, `POST .../[id]/valider`.
- Cycles/missions : `GET/POST /api/usoap/cycles`, `PATCH /api/usoap/cycles/[id]`, `POST .../[id]/cloturer`, `GET/POST /api/usoap/cycles/[id]/missions`, `POST .../missions/[id]/confirmer`, `POST .../missions/[id]/realiser`, `GET/POST .../missions/[id]/resultats-officiels`, `POST .../resultats-officiels/[id]/valider`, `GET /api/usoap/cycles/[id]/chronologie`, `GET /api/usoap/comparaisons`.
- PAC : `GET/POST /api/usoap/pac`, `PATCH .../[id]`, `POST .../[id]/soumettre`, `POST .../[id]/decision-oaci`, `POST .../[id]/etapes/[etape]`, `POST .../[id]/preuves`, `GET /api/usoap/pac/[id]/historique`.
- Cockpit/alertes : `GET /api/usoap/cockpit/pac`, `GET /api/usoap/cockpit/ec/[code]`, `GET /api/usoap/ei/snapshots`, `GET/POST /api/usoap/alertes`, `POST .../[id]/traiter`.
- Préparations/simulations/exports : `GET/POST /api/usoap/preparations`, `GET .../[id]/tableau-bord`, `POST .../simuler`, `POST/GET /api/usoap/exports`, `GET .../[id]/telecharger`.
- Assistant : `POST /api/usoap/assistant`, `GET /api/usoap/assistant/recherche`.
- Jobs : `GET /api/usoap/jobs`, `POST .../[id]/relancer`, `POST /api/cron/usoap-jobs` (`requireCron`).

**Routes API DG (lecture seule)** : `/api/usoap/dg/situation`, `pac`, `pac/graphiques`, `ei`, `ei/series`, `elements-critiques`, `ec/[code]`, `chronologie`, `alertes`, `comparaison`. Contrôle `requireAuth(request, ['dg_anacim','admin'])`, méthode GET uniquement, requêtes en lecture seule (RLS/select uniquement), réponse agrégée + ETag, journalisation des accès détaillés sensibles.

**Mise à jour des indicateurs** : triggers SQL (résultats officiels, évaluations, PAC, déficiences, éditions) → événements + snapshots EI + alertes ; aucun indicateur saisi manuellement ni stocké dans une table parallèle. Les vues agrègent les données à la volée ; seuls les snapshots EI (historique temporel nécessaire) sont persistés. Cache HTTP court (ETag/Last-Modified basé sur le dernier événement) sans stockage durable dupliqué.

### 5.4 Interface du module USOAP AGA (12 espaces)

Sous-navigation interne avec composants existants, chargement paresseux par espace :

1. **Tableau de bord USOAP AGA** (cycle en cours, EI, PAC, alertes, raccourcis).
2. **Référentiel PQ AGA** (consultation par EC/PPQ/numéro, textes verbatim, références, notes).
3. **Évolution du référentiel** (import, contrôle, comparaison, lignage humain, impacts, activation, historique).
4. **Bibliothèque documentaire** (documents, sources internes, versions, extraction, index, recherche, obsolescence).
5. **Dossiers de preuves par PQ** (matrice 10 rubriques, preuves localisées, nature/pertinence, validation, multi-PQ).
6. **Évaluations internes & EI** (statuts internes, N/A motivé, validation, historique, snapshots EI interne/EC/PPQ).
7. **Cycles, missions & résultats officiels** (Full Scope, ICVM successives, périmètre, édition, résultats par PQ, déficiences, validation officielle).
8. **PAC OACI** (multi-PQ/multi-déficiences/multi-structures, soumission OACI, 6 étapes, preuves, historique, lien optionnel écart).
9. **Cockpit graphique PAC & historique missions** (global/EC, 6 graphiques, drill-down, frise, comparaison de missions).
10. **Surveillance continue & alertes** (événements, alertes, remises en cause, traitements humains).
11. **Préparations de missions & simulateur OACI** (périmètre explicite, indicateur interne transparent, simulation sourcée).
12. **Exports, assistant AGA & gouvernance** (PDF/Word/Excel/ZIP travail/validé, assistant sourcé, audit, jobs, paramètres, rôles).

**Exports** : modes `travail` (inclut les éléments non validés avec filigrane/mention « DOCUMENT DE TRAVAIL — preuves non validées » et manifeste) et `valide` (éléments validés uniquement, lacunes explicitement signalées) ; formats PDF/Word/Excel/ZIP ; génération asynchrone par job, stockage privé, historique et téléchargement contrôlé. Choix du writer XLSX à trancher (§7).

### 5.5 Sécurité, RLS et gouvernance

- **Rôles inchangés** : aucun rôle hiérarchique créé (`poste`, `service`, `superieur_id` restent descriptifs ; aucune permission par grade).
- **RLS USOAP** :
  - `admin`, `inspector` : SELECT/INSERT/UPDATE bornés sur les tables opérationnelles ;
  - `dg_anacim` : **SELECT uniquement** sur les tables de lecture USOAP (référentiel, cycles, missions, résultats officiels, déficiences, EI snapshots, PAC, preuves, alertes, structures, EC, rubriques) ; aucune politique INSERT/UPDATE/DELETE ;
  - `dg_operator`, `focal_operator`, `staff_operator`, `guest` : aucun accès USOAP par défaut (hors évolution ultérieure décidée) ;
  - tables d'historique/audit/événements/snapshots : INSERT via triggers/services, SELECT autorisé, UPDATE/DELETE refusés.
- **Validations réservées** : actes structurants (activation d'édition, validation de résultat officiel, validation d'évaluation interne, étapes PAC 4/5/6, clôture de cycle, résolution de déficience) réservés aux utilisateurs habilités (`admin` ; `inspector` selon arbitrage §7), avec séparation proposée auteur ≠ validateur (dérogation admin tracée éventuelle).
- **Traçabilité** : `usoap_audit_log` append-only + `usoap_evenements` + `usoap_ei_snapshots` + `usoap_evaluation_historique` + `usoap_pac_evenements` ; toute modification de résultat officiel, évaluation, validation ou étape est horodatée avec acteur/rôle/avant-après/motif.
- **Stockage** : bucket privé dédié `usoap-evidence` (`public = false`), créé idempotemment en SQL ; politiques `storage.objects` limitées au bucket et rôles autorisés ; upload serveur avec contrôle type/taille, chemin aléatoire, **aucun `upsert`** ; SHA-256 stocké ; téléchargement par route contrôlée/auditée ou URL signée à courte durée ; suppression = archivage logique, jamais d'écrasement d'original.
- **IA** : nouvelles tâches AI Gateway (`usoap_assistant`, `usoap_analyse_document`, `usoap_impact_referentiel`, `usoap_simulation_auditeur`, `usoap_synthese`) en confidentialité `confidentiel`, local-first, cloud interdit par défaut, journal `ia_gateway_logs` sans prompt ; réponses sourcées (document/version/page/extrait, PQ, PAC) et refus explicite en l'absence de source ; aucune écriture automatique.

### 5.6 Performance, résilience et file de jobs

- Index : chunks (GIN `tsv`, `(document_id, version_id)`), versions PQ (`(edition_id, numero_affiche)`, EC/PPQ), résultats officiels/évaluations/PAC/alertes/jobs ; pagination systématique des listes.
- Aucun nouvel état USOAP dans le store global ; UI par pages/onglets à la demande ; cache local par écran invalidé par événement/ETag.
- Modes dégradés explicites : sans LLM, le référentiel, les documents, les preuves, les évaluations, l'EI, les PAC, le cockpit, le portail DG, les exports et la recherche lexicale restent pleinement opérationnels ; les fonctions IA affichent leur indisponibilité et restent relançables.
- Jobs : baux, requeue des baux expirés, tentatives bornées, clés de déduplication, point de reprise (`etape`, `resultat`), journalisation ; cron `usoap-jobs` (suppression/ajout de workflow GitHub Actions — fichier partagé à modifier de façon additive).

---

## 6. Cohérence, conflits avec l'architecture actuelle et parades

| Point de vigilance | Conflit / risque | Parade retenue |
|---|---|---|
| Homonymie PAC / PAC | Le mot PAC désigne déjà les plans d'action d'écarts (`ecarts`, `plans-actions`) avec un autre cycle de vie | Entité unique `usoap_pac` (libellé UI « PAC / PAC OACI ») ; aucune écriture dans les tables existantes ; lien optionnel `usoap_pac_liens_ecarts` en lecture seule |
| Portail DG dans une application mono-page | Navigation par `activeModule` et listes de permissions partagées (`lib/config.ts`, `AppNav.tsx`, `AppShell.tsx`, `app/page.tsx`) | Ajout purement additif de `dg-usoap-aga` ; aucun changement des modules DG existants ; smoke-test obligatoire après modification de ces fichiers partagés |
| Store Zustand global | Ajouter les tables USOAP au chargement initial dégraderait les workflows verrouillés | Aucun ajout à `loadInitialData`/`lib/store.ts` ; état local au module et API serveur dédiée (y compris pour le DG) |
| RLS existantes | Politiques actuelles orientées rôle/aérodrome, parfois plus larges | Politiques USOAP explicites : lecture `admin/inspector/dg_anacim`, écriture `admin/inspector`, `dg_anacim` SELECT strict ; aucun accès exploitants |
| Référentiel évolutif vs cycle | Un changement d'édition pendant un cycle fausserait toute comparaison d'EI | Chaque mission, résultat, évaluation, PAC et snapshot porte `edition_id` ; nouveau Full Scope/édition → nouveau cycle ; arbitrage §7 sur le cas d'une édition activée en cours de cycle |
| Statut officiel vs interne | Risque de confusion EI OACI / estimation AERORISQ | Tables/statuts/validateurs séparés ; libellés et badges permanents ; aucun calcul ne mélange les deux populations ; tests dédiés |
| PAC « déclaré réalisé » et EI | Tentation de déduire une amélioration d'EI depuis une étape PAC | Interdiction structurelle : aucun trigger PAC n'écrit les évaluations internes ; seule une évaluation interne validée modifie l'EI interne, seul un résultat officiel modifie l'EI officiel |
| Référentiel actuel sans structure de tableaux | L'extracteur DOCX existant aplatit les tableaux | Parseur XML dédié aux 3 tableaux du DOCX officiel ; contrôle de complétude 153 PQ ; tests sur le document réel |
| RAG lié au Kit | `ia_rag_embeddings` a une FK vers `kit_documents` | Tables USOAP dédiées (`usoap_document_chunks`, `usoap_chunk_embeddings`) ; algorithmes purs réutilisés sans toucher au flux Kit |
| Exports sans XLSX | Aucune lib d'écriture XLSX ; moteur rapports client | Génération serveur asynchrone ou writer minimal (`fflate`/`jszip`) ; décision §7 |
| Stockage public écrasable | Bucket `documents` public + `upsert: true` | Bucket privé `usoap-evidence`, immuabilité des originaux, versions par nouvel objet, routes contrôlées |
| Terminologie EC/ÉC | Le source officiel écrit « ÉC-1..ÉC-8 » ; le user écrit EC-1..EC-8 | Canonique `EC-1..EC-8` en base, mapping documenté depuis le libellé source lors de l'import, libellés OACI dans `usoap_elements_critiques` |
| Missions internes vs officielles | Risque de comptabiliser des préparations/simulations dans la frise ou l'EI | Tables `usoap_preparations`/`usoap_simulations` séparées ; seules `usoap_missions` officielles alimentent la frise et l'EI officiel |
| Migrations en attente | Parties 28 et 29 pas encore exécutées chez l'utilisateur | Nouvelles parties 30+ exécutables indépendamment ; ordre d'exécution documenté (28, 29, puis 30+) |

### 6.1 Découpage SQL indicatif (parties 30+, chacune < 30 Ko, idempotentes)

Proposition de découpage (noms exacts arrêtés au démarrage de l'étape 1) : `30_usoap_referentiel.sql`, `31_usoap_cycles_missions.sql`, `32_usoap_documents_preuves.sql`, `33_usoap_evaluations_ei.sql`, `34_usoap_pac.sql`, `35_usoap_cockpit_alertes_jobs.sql`, `36_usoap_rls.sql`, `37_usoap_vues.sql`. Agrégat reconstruit par `npm run sql:build` et contrôlé par `npm run sql:check`.

---

## 7. Plan de mise en œuvre en 12 étapes et arbitrages restants

### 7.1 Plan révisé (avec tests et non-régression à chaque étape)

Chaque étape : `npm run typecheck`, tests ciblés + Jest, `sql:build`/`sql:check` si SQL, `npm run build`, mise à jour documentaire ; smoke-test manuel des 4 workflows verrouillés dès qu'un fichier partagé est touché.

1. **Socle USOAP** : parties SQL 30+ (référentiel, cycles/missions/résultats/déficiences, documents/preuves, évaluations/EI, PAC, jobs/audit/RLS, seeds EC/rubriques/structures/bucket privé) ; types/constantes `lib/usoap` ; tests SQL/typecheck.
2. **Référentiel — import 2024** : parseur DOCX structuré, contrôle de complétude (153 PQ, textes verbatim), persistance édition/PQ/versions/amendements, écrans Référentiel et Évolution (lecture).
3. **Référentiel — versionnement & impacts** : comparaison d'éditions, lignage validé par humain, analyse d'impact, activation d'édition, historique.
4. **Bibliothèque documentaire** : bucket privé, upload/versionnement/SHA-256, sources internes, extraction, chunking, index FTS/BM25, recherche, job + cron.
5. **Dossiers de preuves par PQ** : preuves localisées, liaison multi-PQ × 10 rubriques, validation, vues dossier.
6. **Évaluations internes & moteur EI interne** : statuts, N/A motivé, validation/historique, calcul EI interne (domaine/EC/PPQ), snapshots et écrans.
7. **Cycles, missions officielles, résultats officiels & EI officiel** : Full Scope, ICVM multiples, périmètre/édition, résultats officiels par PQ, déficiences, validation, calcul EI officiel, frise, comparateur de missions.
8. **PAC OACI** : soumission/acceptation OACI, multi-PQ/multi-déficiences/multi-structures, 6 étapes contrôlées, preuves, historique, résolution interne/officielle, lien optionnel écarts.
9. **Cockpit graphique PAC & surveillance continue** : 6 graphiques interactifs, drill-down EC, indicateurs de performance, règles d'événements/alertes, remise en cause `a_reviser`.
10. **Préparations & simulateur OACI sourcé** : périmètre de préparation, indicateur interne transparent, simulation d'auditeur, assistant conversationnel sourcé via AI Gateway (mode dégradé testé).
11. **Portail DG — intégration** : API `/api/usoap/dg/*` lecture seule, composant `DgUsoapAgaModule` (sections A–G, graphiques, frise, alertes), enregistrement additif dans `PERMISSIONS.dg_anacim`, `AppNav`, `AppShell`, `app/page.tsx` ; tests de droits et smoke-test des workflows verrouillés.
12. **Exports, gouvernance & recette** : PDF/Word/Excel/ZIP modes travail/validé, jobs d'export, audit/paramètres/relances, documentation utilisateur et admin, suite complète, typecheck, build, smoke-test final, recette guidée.

### 7.2 Tests et non-régression

- **Unitaires** : parseur 153 PQ (numéros, unicité, champs, verbatim), comparaison/lignage, moteur EI (formules domaine/EC/PPQ, N/A, non évaluées, absence de contamination officiel/interne, PAC réalisé ≠ EI), transitions PAC/étapes, agrégations cockpit, règles d'alertes, comparateur de missions, permissions, chunking/recherche, rendus exports.
- **SQL** : idempotence, contraintes/index/RLS, `sql:build`/`sql:check`, cohérence de l'agrégat.
- **Intégration** : import → activation ; document → extraction → preuve → évaluation → alerte ; Full Scope → PAC → ICVM → EI ; recalcul/snapshot ; reprise des jobs ; accès DG en lecture seule refusé en écriture.
- **Non-régression** : aucune régression sur Planning → Surveillance → Écart → Portail exploitant ; suite Jest complète, typecheck, build, smoke-test manuel après modifications des fichiers partagés.

### 7.3 Arbitrages restant à trancher avant développement

1. **Validation de l'architecture consolidée** (module autonome, tables `usoap_*`, cycle complet, moteur EI, cockpit PAC, portail DG).
2. **PAC** : confirmer l'entité unique `usoap_pac` (libellé « PAC / PAC OACI ») et le lien optionnel avec les écarts existants sans toucher à leur workflow.
3. **Définition du retard PAC** : échéance globale (`echeance_cible`) ou date prévue de l'étape en cours (ou les deux, avec priorité à confirmer).
4. **PAC multi-EC** : comptage par `ec_principal` pour les totaux par EC, avec vue associations séparée — confirmer, ou compter chaque PAC sous chaque EC associé (doublons assumés dans les graphiques).
5. **EI officiel / données manquantes** : les PQ sans résultat officiel sont-elles comptées dans le dénominateur comme `non_evaluees` (proposition) ou l'EI est-il affiché seulement sur le périmètre officiellement évalué (avec couverture) ?
6. **Changement d'édition en cours de cycle** : clôture systématique et nouveau cycle (proposition), ou poursuite du cycle avec missions rattachées à la nouvelle édition et snapshots séparés par édition ?
7. **Validation des actes** : `admin` seul pour les validations officielles / étapes PAC 4–6, ou `admin` et `inspector` avec séparation auteur ≠ validateur ? Dérogation `admin` tracée ?
8. **Portée `dg_anacim`** : lecture seule consolidée + détail EC autorisé (proposition), ou accès limité aux seuls agrégats sans détail PQ/preuves ? Faut-il journaliser ses consultations détaillées ?
9. **Rôles hors DG** : `inspector` accède au module opérationnel `usoap-aga` ; `focal_operator`/exploitants exclus dans un premier temps (proposition) ?
10. **Seuils d'alertes stratégiques** : valeurs par défaut (jours de retard, seuil EI EC, baisse d'EI en points, PPQ non satisfaisantes) et caractère paramétrable admin.
11. **10 rubriques** : valider la proposition par défaut ou fournir la nomenclature exacte attendue.
12. **Stockage privé** : confirmer le bucket dédié `usoap-evidence` et les routes de téléchargement contrôlé (plutôt que le bucket public `documents`).
13. **Excel** : writer XLSX minimal via `fflate`/`jszip` (aucune dépendance) ou ajout d'une dépendance dédiée (`exceljs`) ?
14. **Contenu des exports** : synthèse + extraits cités + références (proposition), avec inclusion optionnelle des originaux dans le ZIP ? Confirmer la sémantique exacte `travail`/`valide`.
15. **IA** : tâches USOAP en `confidentiel`, local-first, cloud interdit par défaut — confirmer.
16. **Saisie des résultats officiels** : saisie manuelle validée + import fichier (Excel/OLF) ou uniquement saisie manuelle dans un premier temps ? (La source et la référence OACI restent obligatoires dans tous les cas.)
17. **Préparations** : faut-il des modèles prédéfinis de périmètre Full Scope / ICVM, ou uniquement une sélection manuelle du périmètre par préparation ?
18. **Migrations** : confirmer l'exécution préalable des parties 28 et 29 en attente, puis des parties 30+ dans l'ordre.
19. **Principe final** : confirmer qu'aucune écriture IA n'est appliquée automatiquement et que toute validation finale est humaine et tracée.

---

## 8. Conclusion

L'architecture consolidée répond simultanément aux trois dimensions demandées et à l'intégration DG :

- **Cycle USOAP CMA réel** : cycles, missions officielles Full Scope et ICVM successives (périmètre, dates, résultats, édition figés), résultats officiels par PQ, déficiences, PAC multi-PQ/multi-déficiences/multi-structures, étapes contrôlées et traçabilité complète.
- **EI dynamique** : formule officielle, EI officiel vs EI interne strictement séparés, déclinaisons EC-1..EC-8 et PPQ, recalcul automatique sur faits validés uniquement, historique et variations, aucune augmentation liée à une simple déclaration de réalisation PAC.
- **Pilotage graphique PAC** : compteurs par EC et statuts de soumission, 6 graphiques interactifs issus des données réelles, drill-down, indicateurs de performance distincts et formules documentées.
- **Portail DG ANACIM** : espace additif « Pilotage stratégique USOAP CMA – AGA » dans la navigation existante du DG, lecture seule, alimenté par les mêmes tables et calculs que le module, sans double saisie ni perturbation des modules existants.

**Aucun développement ne sera engagé avant votre validation explicite de cette architecture consolidée et de vos réponses aux arbitrages du §7.3.**





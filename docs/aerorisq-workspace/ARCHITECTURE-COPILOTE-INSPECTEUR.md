# AERORISQ — Architecture cible du Copilote d'inspection ANACIM & plan Phase 1

> **Statut** : Phase 0 — cadrage validé (22/12/2026), **aucun changement de code applicatif**.
> **Référence d'inventaire** : [`ETAT-DES-LIEUX-IA-EXISTANT.md`](./ETAT-DES-LIEUX-IA-EXISTANT.md).
> **Périmètre** : Copilote d'inspection et assistant IA de tous les modules, y compris Planning, Surveillance, Écart/PAC, Portail exploitant, Certification, Homologation, Événements de sécurité, Dossiers, cockpit DG ANACIM et portails DG/exploitant.
> **Garde-fou** : aucune régression des workflows validés ; aucune écriture IA sans confirmation ; aucun système IA parallèle.

---

## 1. Décision d'architecture

**Un seul pipeline intelligent, réutilisant tout l'existant :**

```
Utilisateur (rôle + périmètre)
        │
        ▼
AERORISQ WORKPLACE — CopiloteInspecteur  (surface conversationnelle unique)
        │  demande + pièces jointes + contexte mission (optionnel)
        ▼
POST /api/ia/orchestrator/run  (orchestrateur canonique)
        │  1. vérification rôle + périmètre (serveur)
        │  2. classification d'intention (étendue aux workflows métier)
        │  3. plan de mission explicite (agents, skills, outils, RAG, modèle)
        │  4. lecture de données réelles via contexte serveur / outils MCP lecture seule
        │  5. Knowledge Layer / RAG hybride existant (sources citées)
        │  6. AI Gateway souverain (local-first Ollama / cloud selon politique)
        │  7. réponse structurée : texte + sources + plan + avertissements + modèle
        ▼
Si action demandée : POST /api/ia/actions (rôle serveur + JSON validé)
        │
        ▼
Confirmation humaine explicite → exécution via le catalogue d'actions unique
        │
        ▼
Journalisation ia_gateway_logs + audit action + retour à l'interface
```

**Aucune autre surface ne crée son propre moteur.** Les modules conservent leurs aides spécialisées (ex. onglet AERORISQ d'une préparation, bouton « Analyser avec IA » en certification) mais elles doivent :
- appeler le **même AI Gateway** via une tâche déclarée et un `agentId` ;
- réutiliser le **même Knowledge Layer** ;
- ne jamais écrire sans passer par le **catalogue d'actions** et la confirmation humaine ;
- afficher la même information de traçabilité (sources, modèle/mode, avertissements).

---

## 2. Règles de cohérence (non négociables)

1. **Facts first** : les chiffres, scores, statuts, dates, références viennent des données réelles ; l'IA ne calcule et n'invente rien.
2. **Human in the loop** : l'IA propose, l'inspecteur décide et signe ; aucune certification, homologation, clôture d'écart, sanction ou validation n'est automatique.
3. **Least privilege côté serveur** : le rôle et le périmètre (`aerodrome_id`, national agrégé, portail exploitant) sont contrôlés avant tout prompt et avant tout outil.
4. **Souveraineté** : local-first par défaut ; le cloud n'est utilisé que selon la politique de la tâche ; les tâches confidentielles restent locales sauf autorisation explicite.
5. **Traçabilité** : chaque appel journalise tâche, agent, modèle/fournisseur, mode local/cloud, durée, tokens, statut et sources mobilisées.
6. **Non-duplication** : une seule surface de chat, un seul orchestrateur, un seul Gateway, un seul Knowledge Layer, un seul catalogue d'actions, un seul registre Skills/Agents/MCP, un seul moteur de rapports.
7. **Fallback déterministe** : les synthèses DG/exploitant et l'application gardent leur repli hors-ligne ; le fallback est signalé à l'utilisateur.
8. **Non-régression** : les workflows verrouillés et les workflows Certification, Homologation, Événements, Dossiers et Portails restent fonctionnels à chaque lot.

---

## 3. Rôle du SLM dans l'architecture

Le SLM (Small Language Model local, via Ollama/providers existants) n'est **pas un moteur séparé** : il est un maillon de la chaîne de fallback de l'AI Gateway. La décision se prend par **tâche**, pas par mode globale.

### 3.1 Tâches confiées au SLM local (après évaluation)

| Tâche | Pourquoi le SLM | Exemple |
|---|---|---|
| Conversation simple / salutations | Latence, coût, aucune donnée sensible | « bonjour », « comment ça va » |
| Classification d'intention | Rapide, borné, facile à évaluer | distinguer question de lecture / action / module concerné |
| Extraction structurée courte | Format JSON strict, faible créativité | extraire des champs d'un texte dans un schéma existant |
| Pré-classification / pré-remplissage | Aide à la saisie, toujours validée | suggérer domaines, priorité, brouillon court |
| Résumé court d'un paragraphe déjà sourcé | Compact et rapide | résumé d'un constat ou d'une fiche |
| Mode hors-ligne / terrain | Continuité de service | réponses sur données locales synchronisées |

### 3.2 Tâches réservées aux modèles plus capables (via Gateway)

- rédaction longue et réglementaire (écarts, rapports, courriers, notes) ;
- analyse multi-documents / multi-modules ;
- synthèses DG et arbitrages ;
- raisonnement croisant plusieurs sources et plusieurs exercices ;
- tout ce qui exige une qualité rédactionnelle institutionnelle élevée.

### 3.3 Règles de routage

- Le routeur s'appuie sur la **politique de tâche existante** (`lib/ia/gateway/politique.ts`) et sur `modelOrchestrator` ; aucune nouvelle liste de modèles n'est créée.
- Un mode « SLM local strict » peut être activé par politique de confidentialité ou disponibilité (mode hors-ligne).
- Un seuil de qualité par tâche est défini par le **jeu d'évaluation ANACIM** avant de basculer une tâche vers le SLM.
- En cas de doute ou de faible confiance, on remonte au modèle supérieur ou on affiche le fallback déterministe.

---

## 4. Couverture par workflow et rôle (cible Phase 1)

| Workflow / portail | Brique IA existante à réutiliser | Extension Phase 1 (sans casser) | Écriture IA |
|---|---|---|---|
| **Planning** (verrouillé) | Suggestions AERORISQ, N+1, `SmartAssignment`, `orchestrateur diagnostic`, actions `proposer_surveillance` / `preparer_checklist` | Lecture des plannings, suggestions et motifs dans le copilote ; aucune nouvelle règle de planification | Actions existantes confirmées uniquement |
| **Surveillance** (verrouillé) | `reportAgent`, `checklistAgent`, `inspecteurVirtuelAgent`, `SimulationSurveillancePrepa`, rapports partagés | Contexte mission active / rapport / checklist dans le copilote ; sources citées | Idem existant |
| **Écart / PAC** (verrouillé) | `ecartAgent`, `/api/ia/rediger-ecart`, action `creer_ecart`, `SurveillanceEcartsRedaction` | Contexte écarts/PAC/preuves plus complet ; réponses sourcées | Action `creer_ecart` confirmée uniquement |
| **Portail exploitant** (verrouillé) | `exploitantIA`, `MissionLangageClair`, `OperatorPreparationModal`, `PreparationEcartPac`, `Operator*Module` | Normaliser tâche/agentId Gateway ; garantir filtrage serveur par aérodrome ; aucune donnée interne ANACIM | Aucune écriture IA (dépôts portail = actions métier) |
| **Certification** | `certificationAgent` (`analyzeProcess`, `evaluateDocument`, `generateLettre`, `blockages`, `suggestPhaseFilling`), rapports partagés, portail | Contexte détaillé par dossier/phase (pièces, blocages, échéances) ; intention orchestrateur ; outils MCP lecture seule ; réutiliser `certificationAgent` | Lecture seule en Phase 1 ; aucune décision/certification automatique |
| **Homologation** | Même `certificationAgent` (partagé), module dédié, portail, rapports | Même extension que certification, sans créer d'agent parallèle | Lecture seule en Phase 1 |
| **Événement de sécurité** | Workflow événement, routes `evenement-causes/predictions/suggestion`, `riskAgent`, `EvenementRapport`, FTA | Corriger métadonnées modèle réelles ; ajouter contexte événements et outil MCP lecture seule ; intention orchestrateur enrichie | Lecture seule en Phase 1 (suggestions déjà existantes dans le workflow) |
| **Dossiers** | `kitDocAgent` (checklist de traitement, analyse documentaire, OCR), `sgda_lister_dossiers`, module Dossiers | Ajouter contexte dossiers (admin/inspector uniquement), outil MCP détail/checklist lecture seule, intention orchestrateur `dossier` ; jamais pour `dg_anacim` ni exploitant | Lecture seule en Phase 1 ; génération dans le module conservée |
| **Cockpit DG ANACIM** | `DgDashboardModule`, `syntheseNationaleIA`, `synthesesDgIA`, `PilotageSecuriteModule`, `ConformiteControleModule`, `DecisionsImpactModule`, MCP autorisés hors dossiers | Normaliser task/agentId Gateway ; contexte agrégé national lecture seule ; aucune donnée nominative/dossier ; pas de configuration ni entraînement | **Aucune** (lecture seule stricte) |
| **Portail DG exploitant / staff** | `DgOperatorDashboardModule`, `StaffDashboardModule`, `exploitantIA`, `synthesesDgIA.etatProcessus` | Même garanties de périmètre que le portail exploitant ; explications langage clair sourcées | Aucune écriture IA |
| **Profil de risque / ML / Aérodromes / Registres / Formation** | Agents et helpers existants, moteur partagé de rapports | Brancher les intentions et tâches Gateway correctement ; pas de refonte | Existant confirmé |

### 4.1 Matrice de périmètre (rappel impératif)

- `admin` : toutes données + gouvernance ; écritures IA confirmées uniquement ; ne pas écraser un contenu signé.
- `inspector` : ses missions / aérodromes ; toutes les aides opérationnelles ; actions confirmées.
- `dg_anacim` : agrégats nationaux et modules stratégiques ; **lecture seule**, pas de dossiers détaillés, pas de configuration, pas d'écriture.
- `dg_operator` / `focal_operator` / `staff_operator` : uniquement leur aérodrome via le portail ; aucune donnée interne ANACIM ; l'IA explique et prépare, les dépôts portail restent des actions métier.
- `guest` : assistant public, données fictives, aucune donnée réelle, quotas.

---

## 5. Plan détaillé — Phase 1 « Copilote de mission, lecture seule »

> **Prérequis** : validation de ce cadrage et stabilisation en cours des 4 workflows verrouillés. Phase 1 = **aucune nouvelle écriture IA**, aucun refactor du store/datastore, aucune suppression d'existant.

### Lot 1.1 — Gouvernance et traçabilité (socle)

**Objectif** : garantir que tout appel IA respecte la politique Gateway et soit traçable.

- Recenser et normaliser les appels `aiClient` des surfaces prioritaires pour transmettre explicitement :
  - `tache` (tâche Gateway existante : `chat_interne`, `analyse_risque`, `certification`, `analyse_evenement`, etc.) ;
  - `agentId` (identité de l'agent ou du helper : `copilote`, `certification`, `risk`, `exploitant`, `dg`, etc.).
- Corriger les routes événements pour retourner les métadonnées **réelles** du Gateway (fournisseur, modèle, mode, durée) au lieu des valeurs codées en dur.
- Vérifier le contrôle serveur des rôles et du périmètre sur toutes les routes IA utilisées par les portails (DG, exploitant).
- **Critère de sortie** : 100 % des appels des surfaces Phase 1 ont une tâche + un agentId dans `ia_gateway_logs` ; aucune métadonnée de modèle contredite ; tests de rôle/permission serveur.

### Lot 1.2 — Orchestrateur canonique et intentions

**Objectif** : brancher le CopiloteInspecteur sur l'orchestrateur existant sans créer de second moteur.

- Étendre `planificateur.ts` :
  - ajouter l'intention `dossier` (routage `kitDocAgent`/contexte dossiers, RAG selon besoin) ;
  - distinguer ou qualifier `homologation` tout en gardant `certificationAgent` partagé ;
  - ajouter `portail` / `dg` uniquement pour les rôles autorisés (ex. DG = synthèse nationale agrégée, sans dossiers) ;
  - conserver strictement les intentions existantes (`risque`, `ecart`, `surveillance`, `planning`, `certification`, `checklist`, `registre`, `evenement`, `formation`, `document`, `general`).
- Préciser `ragRequis` par intention (ex. `evenement` : RAG utile pour causes/références ; `dossier` : RAG sur instructions/référentiels).
- Brancher `CopiloteInspecteur` sur `POST /api/ia/orchestrator/run` pour le chemin conseil canonique, en conservant les chemins existants pour le mode actions et la compatibilité. La boucle pilote locale reste utilisée uniquement comme exécution locale/outils alignée sur les mêmes règles.
- **Critère de sortie** : une question « prépare-moi une synthèse sur le dossier X » ou « où en est la certification de GOTT ? » produit un plan explicite (intention, sources, RAG, agent, mode) sans régression des réponses existantes.

### Lot 1.3 — Contexte enrichi et outils MCP lecture seule

**Objectif** : le copilote voit les données réelles de tous les workflows autorisés.

- Étendre `contexteApplication.ts` / `contexteApplicationStore.ts` (avec filtrage rôle) :
  - événements de sécurité (nb, gravités, types, récents, sans données inutiles) ;
  - dossiers (admin/inspector uniquement : statut, catégorie, échéance, progression, checklist ; jamais pour DG ni exploitant) ;
  - certification / homologation : phases en cours, pièces manquantes, blocages, décisions, échéances ;
  - portail exploitant : uniquement données de son aérodrome (côté portail dédié).
- Ajouter des outils MCP **lecture seule** dans `lib/ia/mcp/catalogue.ts`, avec `rolesMax` stricts :
  - `sgda_evenements` (admin, inspector, dg_anacim : lecture agrégée ou détail selon rôle à définir) ;
  - `sgda_certifications_homologations` (admin, inspector, dg_anacim : lecture agrégée/statuts ; pas de contenu sensible inutile) ;
  - `sgda_dossier_detail` / `sgda_dossier_checklist` (admin, inspector uniquement — exclure `dg_anacim` et exploitants) ;
  - option `sgda_synthese_dg` si les agrégats ne sont pas déjà couverts par les outils existants.
- **Critère de sortie** : outils MCP visibles dans `/api/ia/capacites` selon rôle, journalisés, aucun accès hors périmètre ; tests rôle par rôle.

### Lot 1.4 — RAG réglementaire et référentiels

**Objectif** : réponses réglementaires sourcées et versionnées.

- Recenser les documents actuellement dans le Kit (`kit_documents` / versions) et vérifier leur couverture : RAS 14, Annexe 14 OACI, Doc 9859, procédures ANACIM, guides méthodologiques, exigences certification/homologation, procédures d'événements et de dossiers.
- Indexer les documents manquants **via le pipeline existant** (`chunking`, `rechercheHybride`, `/api/ia/rag/reindex`) avec métadonnées : source, version, date, confidentialité, domaines.
- Vérifier que les réponses citent les extraits (source, section/page, version) et affichent les avertissements si aucun extrait n'est trouvé.
- **Critère de sortie** : questions réglementaires de chaque workflow (certification, homologation, événement, dossier, écart, surveillance) avec au moins une source citée ou un avertissement explicite.

### Lot 1.5 — SLM local et politique de routage

**Objectif** : utiliser le SLM là où il apporte de la valeur, sans dégrader la qualité.

- Définir/mettre à jour la politique Gateway pour les tâches éligibles local-first (salutations, classification, extraction, résumés courts, mode hors-ligne).
- Brancher le routage sur les seuils définis par le **jeu d'évaluation ANACIM** (Lot 1.7).
- Afficher dans l'interface le mode réel (local/cloud), le modèle et les avertissements de repli.
- **Critère de sortie** : tests sous Ollama local seul et cloud désactivé ; tâches simples < 2 s p95 ; tâches complexes basculent sur le modèle supérieur sans erreur silencieuse.

### Lot 1.6 — Interface CopiloteInspecteur (sans nouvelle UI)

- Étendre `CopiloteInspecteur` / `CapacitesMessageBloc` uniquement :
  - affichage clair des **sources citées** (référence + extrait/version) ;
  - affichage du **plan de mission** et des outils mobilisés (déjà prévu) ;
  - indicateur de rôle/périmètre (DG lecture seule, exploitant restreint) ;
  - distinguer explicitement **mode conseil** et **mode actions** (actions confirmées uniquement) ;
  - conserver le mode pièces jointes, le streaming, l'export conversation PDF/Word et les suggestions.
- Aucun nouveau composant de chat, aucune nouvelle route UI.
- **Critère de sortie** : parcours inspecteur (question → plan → sources → réponse), parcours DG (lecture seule), parcours exploitant (périmètre aérodrome), accessibilité inchangée.

### Lot 1.7 — Évaluation ANACIM & non-régression

- Créer un jeu d'évaluation métier (dans les tables d'évaluation existantes `ia_eval_sets`/`ia_eval_cases`/runs) d'au moins **30 cas** couvrant :
  - Planning, Surveillance, Écart/PAC, Portail exploitant ;
  - Certification, Homologation ;
  - Événement de sécurité, Dossiers ;
  - cockpit DG ANACIM, portail DG exploitant.
- Pour chaque cas : réponse attendue, sources attendues, rôle, périmètre, critère d'acceptation (pas d'invention de chiffre, source citée ou avertissement).
- Comparer les modes : fallback déterministe, SLM local, modèle Gateway.
- Rejouer les tests existants et le smoke-test des workflows ; **aucune régression tolérée**.
- **Critère de sortie** : rapport d'évaluation initial + 100 % des tests existants verts + checklist de non-régression des workflows.

### 5.1 Fichiers cibles pressentis pour la Phase 1 (indicatif, à valider au moment de l'implémentation)

- `lib/ia/capacites/contexteApplication.ts`, `contexteApplicationStore.ts`
- `lib/ia/orchestrateur/planificateur.ts`, `planificateur` tests
- `lib/ia/mcp/catalogue.ts`, `executeur.ts`, seed/admin éventuel
- `lib/ia/gateway/politique.ts`, éventuellement `lib/ia/providers.ts`
- `lib/ia/agents/certificationAgent.ts` (branchement, sans duplication)
- `components/modules/agents/CopiloteInspecteur.tsx`
- `app/api/ai/evenement-*` (métadonnées réelles)
- `lib/ia/synthesesDgIA.ts`, `syntheseNationaleIA.ts`, `exploitantIA.ts`, `planningIA.ts` (task/agentId)
- Tests : `lib/__tests__/*`, `components/modules/agents/__tests__/*` (à créer/compléter)

### 5.2 Hors périmètre Phase 1 (à planifier en Phase 2/3)

- Toute nouvelle action d'écriture IA (création/qualification d'événement, dossier, lettre de certification, etc.) ;
- toute automatisation de décision réglementaire ;
- refactor global du store/datastore ou découplage architecture ;
- nouveau moteur de rapports ou nouveau chat ;
- modification des règles métier des workflows verrouillés ;
- refonte complète d'un module existant.

---

## 6. Phase 2 (après stabilisation) — assistance à l'écriture et aux actions

- Extension du catalogue unique `lib/ia/actions/catalogue.ts` avec confirmation + audit :
  - brouillon d'écart/constat à partir d'une checklist/événement ;
  - préparation de lettre/décision certification-homologation (jamais de signature automatique) ;
  - qualification assistée d'événement ;
  - synthèse de dossier / checklist de traitement à valider ;
  - préparation de réponse portail exploitant à partir de données de son aérodrome uniquement.
- Boucle d'apprentissage sur les décisions des inspecteurs (feedback, corrections, évaluations).
- Mode terrain hors-ligne complet avec SLM local et synchronisation différée.
- Agent multi-étapes contrôlé pour la préparation complète d'une mission (plan → collecte → contrôles → brouillon → validation).

## 7. Phase 3 — différenciation marché

- Recherche multi-documents sourcée (procédures, rapports, événements, décisions) avec preuves cliquables.
- Tableau de bord de qualité IA par workflow (taux de réponses sourcées, taux d'acceptation, latence, coût, taux d'hallucination, couverture).
- Packaging souverain ANACIM : déploiement maîtrisé, indicateurs de conformité, procédures de rollback.
- Publication/interopérabilité encadrée (connecteurs signés) sans jamais exposer les données hors périmètre.

---

## 8. Critères d'acceptation globaux (Phase 1)

| Critère | Cible |
|---|---|
| Chiffres inventés dans les réponses/rapports | **0** (contrôle systématique + tests) |
| Réponses réglementaires avec source ou avertissement explicite | **100 %** |
| Appels IA tracés avec tâche + agentId | **100 %** des surfaces Phase 1 |
| Accès hors périmètre (rôle/aérodrome/dossier DG) | **0** (tests serveur) |
| Workflows verrouillés + Certification/Homologation/Événements/Dossiers/Portails | **aucune régression** |
| Tâches SLM local éligibles | p95 < 2 s |
| Repli hors-ligne/Gateway indisponible | réponse dégradée clairement signalée, jamais silencieuse |
| Évaluation ANACIM | ≥ 30 cas documentés, rapport initial produit |

---

## 9. Points à arbitrer avant implémentation

1. **Portée exacte du DG ANACIM dans le copilote** : agrégats uniquement, ou accès en lecture à certains statuts individuels (sans dossiers détaillés) ? La proposition par défaut est **agrégats + statuts autorisés, jamais de dossiers détaillés**.
2. **Portail exploitant** : **tranché le 22/12/2026** — aucun accès IA pour les exploitants (`dg_operator`, `focal_operator`, `staff_operator`) ; ils conservent leurs workflows existants et soumettent eux-mêmes preuves, PAC et formulaires. L'IA reste côté `admin`, `inspector`, `dg_anacim` (`docs/aerorisq-workspace/PERIMETRE-IA-ROLES.md`).
3. **Modèle SLM de référence** : à choisir après benchmark sur le jeu ANACIM (familles 3–8B quantifiées exécutables localement) ; aucune décision de modèle avant résultats d'évaluation.
4. **Outils MCP à ajouter en priorité** : événements, certification/homologation, dossiers (admin/inspector) ; à confirmer dans cet ordre.
5. **Actions Phase 2** : liste exacte à valider une fois la Phase 1 stabilisée.

---

## 10. Résumé opérationnel

- **Ce qui existe déjà et reste la base** : Gateway, RAG, orchestrateur, Skills/Agents L2/MCP, actions, agents métier, copilote, synthèses DG/exploitant, socle documentaire.
- **Ce que Phase 1 ajoute** : couverture contexte des workflows manquants (événements, dossiers, phases certification/homologation, portails), outils MCP lecture seule, intentions d'orchestrateur, traçabilité normalisée, évaluation ANACIM, SLM local encadré.
- **Ce que Phase 1 ne fait pas** : aucune écriture IA nouvelle, aucune refonte, aucune modification des règles des workflows validés.
- **Prochaine étape** : valider ce cadrage (notamment §9), puis exécuter les lots 1.1 à 1.7 dans l'ordre, avec non-régression à chaque lot.

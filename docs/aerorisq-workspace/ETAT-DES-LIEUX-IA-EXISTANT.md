# AERORISQ — État des lieux de l'IA et des workflows existants

> **Statut** : Phase 0 — cadrage (22/12/2026). **Aucun code applicatif modifié.**
> **Objet** : recenser tout ce qui existe déjà (IA, workflows, portails, rôles) pour construire le Copilote d'inspection **sans créer de système parallèle ni contradictoire**.
> **Règle** : ce document est la référence d'inventaire. Toute évolution IA doit s'y rattacher et réutiliser une brique existante plutôt que d'en créer une seconde.

---

## 1. Synthèse exécutive

Le dépôt contient déjà un écosystème IA riche et hétérogène :

- un **AI Gateway souverain** (`lib/ia/gateway`) avec journalisation, kill switches, local-first Ollama et politiques de confidentialité ;
- un **Knowledge Layer / RAG hybride** (`lib/ia/knowledge`, `lib/ia/rag`) ;
- un **orchestrateur IA** (`lib/ia/orchestrateur`, API `/api/ia/orchestrator/run`) ;
- une gouvernance **Skills / Agents déclaratifs / Outils MCP / Évaluations** dans Paramètres ;
- un **catalogue d'actions IA** avec décision serveur et confirmation humaine ;
- **9 agents historiques** (dont `certificationAgent`, `reportAgent`, `ecartAgent`, `riskAgent`, `assistantAgent`, `checklistAgent`, `registreAgent`, `inspecteurVirtuel`, `suggestionML`) ;
- une **boucle pilote locale** (`lib/ia/pilote`) et des helpers d'explication DG / exploitant ;
- une surface conversationnelle **AERORISQ WORKPLACE** (`AgentsModule` + `CopiloteInspecteur`) ;
- des **modules métier** avec leurs propres appels IA : Planning, Surveillance, Écarts/PAC, Portail exploitant, Certification, Homologation, Événements, Dossiers, Profil de risque, Monitoring ML, etc. ;
- des **portails par rôle** : DG ANACIM (`dg_anacim`), DG exploitant (`dg_operator`), point focal (`focal_operator`), personnel (`staff_operator`), invité (`guest`).

**Trois constats structurants :**

1. **La base est bonne, mais les points d'entrée IA sont multiples** : `CopiloteInspecteur`, `assistantAgent` dans plusieurs modules, anciens agents, boucle pilote locale, orchestrateur API non branché à l'UI. Sans règle de gouvernance, cela peut produire des réponses divergentes ou des doublons.
2. **Le routage passe majoritairement par l'AI Gateway**, mais beaucoup d'appels `aiClient` n'indiquent pas explicitement leur `tache` ni leur `agentId` : la politique de confidentialité, les kill switches et les logs retombent alors sur `analyse_generique`.
3. **La couverture du contexte est partielle** : le copilote rapide couvre aérodromes/profils/écarts/surveillances/plannings/certifications-homologations globales, mais **pas encore** les dossiers, le détail des événements, les phases d'instruction certification/homologation, ni les portails. L'orchestrateur n'a pas d'intention `dossier`, `portail` ou `dg`, et les outils MCP ne couvrent ni les événements, ni certification/homologation, ni les portails.

**Décision proposée** : ne rien supprimer, ne rien dupliquer. **Consolider** autour d'un pipeline canonique unique, en étendant l'existant.

---

## 2. Inventaire de l'infrastructure IA existante

### 2.1 AI Gateway & fournisseurs

| Brique | Emplacement | Rôle | Statut / règle |
|---|---|---|---|
| AI Gateway | `lib/ia/gateway/index.ts`, `politique.ts`, `journal.ts`, `types.ts` | Point d'entrée unique des appels LLM : routage par tâche, confidentialité, local-first, kill switches, journalisation `ia_gateway_logs` | **Source unique** pour les appels LLM |
| Politique par tâche | `lib/ia/gateway/politique.ts` | Catalogue `TacheIA` (`chat_interne`, `redaction_ecart`, `analyse_evenement`, `certification`, `checklist`, `rapport_surveillance`, `generation_contenu`, `analyse_generique`, `copilote_document`, `transcription_audio`, etc.) | Toute nouvelle fonction IA doit réutiliser une tâche existante ou l'étendre explicitement |
| Fournisseurs / fallback | `lib/ia/providers.ts`, `lib/ia/ollamaWarmup.ts`, `lib/ia/circuitBreaker.ts`, `lib/ia/cache.ts` | Chaîne providers cloud + Ollama local, timeouts, fallback, cache | Ne pas créer de second routeur de modèles |
| Client IA | `lib/ia/aiClient.ts` | Transport client → `/api/ia/analyze`, retry, cache, déduplication, streaming | Doit toujours transmettre `tache` et `agentId` quand connus |
| Routes IA | `app/api/ia/analyze`, `chat`, `generate`, `orchestrator/run`, `actions`, `rag/*`, `gateway/logs`, `capacites`, `admin/*` | Points d'entrée serveur | `/api/ia/analyze` et `/api/ia/generate` appellent déjà `executerTacheIA` |
| Journalisation | `ia_gateway_logs` + `GET /api/ia/gateway/logs` | Traçabilité : tâche, provider, modèle, mode local/cloud, durée, tokens, statut | À exploiter pour les évaluations et le pilotage |

### 2.2 Knowledge Layer / RAG

| Brique | Emplacement | Rôle | Limite actuelle |
|---|---|---|---|
| Chunking & versions | `lib/ia/knowledge/chunking.ts`, `hash.ts`, `versions.ts` | Découpage page/section/paragraphe, identifiants stables | Alimenté par les documents du Kit |
| Recherche hybride | `lib/ia/knowledge/rechercheHybride.ts`, `scoring.ts` | BM25 + trigrammes + embeddings locaux optionnels (`ia_rag_embeddings`) | Recherche sur `kit_documents` principalement |
| Embeddings | `lib/ia/knowledge/embeddings.ts` | Embeddings locaux Ollama (`nomic-embed-text` par défaut) | Optionnel / cache Supabase |
| RAG réglementaire | `lib/ia/rag/reglementaireRag.ts`, `reglementaireRagClient.ts` | Recherche réglementaire, formatage des extraits cités | Corpus limité aux documents indexés |
| Routes | `POST /api/ia/rag/rechercher`, `POST /api/ia/rag/reindex` | Recherche authentifiée ; réindexation admin | Pas de second index à créer |

**Règle** : tout enrichissement documentaire (RAS 14, Annexe 14 OACI, Doc 9859, procédures ANACIM, modèles) passe par ce Knowledge Layer, avec métadonnées de version, confidentialité et rôle.

### 2.3 Orchestrateur IA (Lot 3)

| Brique | Emplacement | Rôle |
|---|---|---|
| Planificateur | `lib/ia/orchestrateur/planificateur.ts` | Classification d'intention par mots-clés, routage vers un agent existant + tâche Gateway + RAG + sélection modèle via `modelOrchestrator` + validation humaine |
| Exécution | `lib/ia/orchestrateur/orchestrateurTaches.ts` | Charge les Skills actifs, interroge le RAG hybride, compose le prompt, appelle l'AI Gateway, retourne sources + plan + métadonnées |
| API | `POST /api/ia/orchestrator/run` | Exécution serveur authentifiée, `maxDuration = 300` |
| Intentions existantes | `risque`, `ecart`, `surveillance`, `planning`, `certification`, `checklist`, `registre`, `evenement`, `formation`, `document`, `general` | `certification` couvre aussi homologation ; pas d'intention `dossier`, `portail`, `dg` |

**Limite clé** : l'orchestrateur n'est **pas encore branché comme entrée unique de l'UI Copilote** (cf. `docs/AI_ORCHESTRATOR_LOT3.md`, §7).

### 2.4 Skills, Agents déclaratifs (L2), MCP

| Couche | Emplacement | Contenu actuel | Gouvernance |
|---|---|---|---|
| Skills (L0/L1) | `lib/ia/skills/*` | Méthodes de travail versionnées, déclencheurs, méthodologie, références, règles de décision, format de restitution | Tables `ia_skills`, `ia_skill_versions`, `ia_skill_audit`; studio admin dans Paramètres ; seed 9 Skills actifs (si exécuté) |
| Agents déclaratifs (L2) | `lib/ia/agentsL2/*` | Composition d'instructions + Skills + RAG + allowlist MCP + format de restitution, exécutés via Gateway | Tables `ia_agents`, versions, audit ; 4 agents L2 actifs (seed) |
| Outils MCP lecture seule | `lib/ia/mcp/catalogue.ts`, `executeur.ts` | 11 outils (Phase 1) : aérodromes, profil de risque, écarts, surveillances, planning, événements de sécurité, certifications/homologations (+ détail), dossiers (+ détail/checklist), formations | Allowlist par rôle : `admin`, `inspector`, `dg_anacim` ; détail dossier et détail certification/homologation réservés à `admin`/`inspector` ; aucun outil en écriture |
| Évaluations Skills/Agents | `lib/ia/skills/evalStore.ts`, `lib/ia/evals/*`, routes `/api/ia/admin/evaluation/*` | Jeux de cas, runs, scoring | Console admin existante |

### 2.5 Actions IA (écritures / générations)

- Catalogue serveur : `lib/ia/actions/catalogue.ts` — **6 actions** :
  - `proposer_surveillance`
  - `creer_ecart`
  - `preparer_checklist`
  - `generer_rapport_pdf`
  - `generer_rapport_word`
  - `generer_rapport_ia`
- Décision serveur : `lib/ia/actions/decisionServeur.ts` → AI Gateway, JSON strict validé.
- API : `POST /api/ia/actions` — rôle serveur **`admin` ou `inspector` uniquement** (jamais `dg_anacim`, ni exploitant, ni invité).
- Exécution : côté client après **confirmation explicite** (`lib/ia/actions/execution.ts`).
- Portée actuelle des rapports : `briefing`, `checklist`, `certification`, `homologation` (PDF/Word normalisés) + `generer_rapport_ia` sur données réelles (modules `aerodrome`, `profil_risque`, `ml_monitoring`, `surveillance`, `global`).

**Limites** : pas d'action pour les événements, dossiers, phases certification/homologation, portails. Toute extension devra passer par ce catalogue unique (pas de nouvelle route d'écriture IA).

### 2.6 Agents historiques et moteurs métier

| Agent / moteur | Emplacement | Fonctions principales | Utilisé par |
|---|---|---|---|
| `assistantAgent` | `lib/ia/agents/assistantAgent.ts` | Chat, aide contextuelle, suggestions proactives, actions | Widget `AIAssistant`, `AerodromeForm`, Planning (`SmartAssignment`, `useIaSuggestions`), Plans d'actions, Présence, Écarts, AgentsModule |
| `copiloteAgent` | `lib/ia/agents/copiloteAgent.ts` | Copilote conversationnel libre avec pièces jointes (PDF/Office/OCR/vision), budget de contexte, RAG | `CopiloteInspecteur` |
| `certificationAgent` | `lib/ia/agents/certificationAgent.ts` | `analyzeProcess`, `evaluateDocument`, `suggestPhaseFilling`, `generateLettre`, `detectBlockages`, prédictions, suggestion d'inspecteurs | Certification, Homologation |
| `ecartAgent` | `lib/ia/agents/ecartAgent.ts` | Rédaction/génération d'écart, évaluation PAC, suggestions d'actions, vérification de preuves, courrier de relance, priorisation | Écart/PAC, Plans d'actions, `SurveillanceEcartsRedaction` |
| `reportAgent` | `lib/ia/agents/reportAgent.ts` | Analyse/génération/amélioration/versionnement de rapports de surveillance | Surveillance/rapport |
| `riskAgent` | `lib/ia/agents/riskAgent.ts` | Analyse de risque, narration C1-C5, comparaison, prédictions, black swans, prédiction d'items, comparaison multi-sites | Profil de risque, événements, préparation, ML |
| `checklistAgent` | `lib/ia/agents/checklistAgent.ts` | Items prioritaires, patterns, prédictions | Surv/checklist |
| `registreAgent` | `lib/ia/agents/registreAgent.ts` | Recherche réglementaire, impact, besoins de formation | Registres |
| `inspecteurVirtuelAgent` | `lib/ia/agents/inspecteurVirtuelAgent.ts` | Supervision globale, évaluation SGS, directives, guides | Préparation/checklists/SGS |
| `suggestionMLAgent` | `lib/ia/agents/suggestionMLAgent.ts` | Modèle auto-apprenant type/timing des surveillances | Planning, feedbacks AERORISQ |
| `kitDocAgent` | `lib/ia/agents/kitDocAgent.ts` | Extraction/génération de checklists, briefings, standards, analyses de documents dossier | Kit, préparation, dossiers, briefing |
| Helpers RAG / IA par module | `lib/ia/exploitantIA.ts`, `synthesesDgIA.ts`, `syntheseNationaleIA.ts`, `planningIA.ts`, `bulletinIA.ts`, `simulationSurveillance.ts`, `explicabiliteIA.ts`, etc. | Explications en langage clair, synthèses DG/exploitant, simulations, narratifs | Portail exploitant, cockpit DG, profil de risque, planning |

**Constat** : ces agents appellent majoritairement `aiClient` (donc `/api/ia/analyze` → Gateway) mais souvent **sans `tache` ni `agentId` explicites**.

### 2.7 Contexte applicatif et boucle pilote locale

| Brique | Emplacement | Rôle | Limite |
|---|---|---|---|
| Contexte app | `lib/ia/capacites/contexteApplication.ts`, `contexteApplicationStore.ts` | Construit un snapshot factuel réel pour le copilote rapide : aérodromes, profils C1-C5, écarts, surveillances, plannings, certifications/homologations globales | Ne couvre pas les dossiers, le détail des événements, les phases d'instruction, les portails ; l'interface `EtatApplicationDonnees` n'a pas `dossiers` |
| IA application légère | `lib/ia/capacites/iaApplication.ts`, `iaLegere.ts`, `planMission.ts`, `salutations.ts` | Réponse rapide sur données réelles, small talk sans RAG, plan de mission affiché | Chemins séparés du RAG/orchestrateur |
| Boucle pilote | `lib/ia/pilote/bouclePilote.ts`, `outils.ts` | Boucle locale Ollama avec outils (lecture) pour le copilote | Coexiste avec l'orchestrateur Lot 3 : périmètre à clarifier pour éviter deux routages |
| Diagnostic préparation | `lib/ia/orchestrateur/orchestrateur.ts` + `OrchestrateurDiagnosticPrepa.tsx` | 5 votes multi-agents déterministes + modèle recommandé | Déjà branché en préparation, à préserver |

### 2.8 Évaluation & qualité

- Studio Skills/Agents : `ia_eval_sets`, cas, runs, scoring, routes admin.
- Tests existants : `aiGateway.test.ts`, `orchestrateurTaches.test.ts`, `aerorisqAgentsL2.test.ts`, `aerorisqAgentsMcpExecuteur.test.ts`, `aerorisqSkillsEval.test.ts`, tests copilote, etc.
- **Manque** : jeu d'évaluation métier ANACIM couvrant l'ensemble des workflows (certification, homologation, événements, dossiers, DG, portail exploitant) et le routage SLM/LLM.

### 2.9 Socle documentaire partagé

- `lib/documents/rapports/` : source unique des rapports (modèle normalisé, thème 14/13/12, logo, garde, sommaire, résumé, en-tête, pagination PDF/Word).
- `lib/documents/socle/`, `lib/documents/studio/`, `lib/documents/qualite/preflight/` : socle documentaire et préflight (spécifiés/livrés dans les phases documentaires).
- **Règle** : l'IA ne crée pas un moteur PDF/Word parallèle ; elle appelle les générateurs existants.

---

## 3. Surfaces et rôles existants

### 3.1 Surfaces IA

| Surface | Emplacement | Rôles | Rôle fonctionnel |
|---|---|---|---|
| AERORISQ WORKPLACE | `components/modules/agents/AgentsModule.tsx` | admin, inspector, dg_anacim (lecture seule), guest (découverte) | Coque unique : onglets Copilote / Entraînement / Apprentissage ; la gouvernance Skills/Agents/MCP reste dans Paramètres |
| Copilote inspecteur | `components/modules/agents/CopiloteInspecteur.tsx` | admin, inspector, dg_anacim (sans actions) | Chat libre, pièces jointes, RAG, plan de mission, mode conseil / mode actions avec confirmation, export conversation PDF/Word |
| Widget `AIAssistant` | `components/ui/AIAssistant.tsx` | selon module | Assistant contextuel de module via `assistantAgent` |
| Diagnostic préparation | `components/modules/planning/OrchestrateurDiagnosticPrepa.tsx` | inspecteur/admin | Diagnostic multi-agents pré-mission |
| Console de gouvernance | Paramètres (Skills, Agents & MCP, flags, évaluations, logs Gateway) | admin (lecture logs aussi DG) | Administration IA sans duplication |
| Assistant public | `app/api/aerorisq/assistant/*`, `supervision-publique`, `langage-clair` | guest / public | Découverte, quiz, synthèse publique |
| Aide en langage clair | `MissionLangageClair`, `exploitantIA`, `synthesesDgIA`, `syntheseNationaleIA`, `planningIA` | exploitants, DG | Explications à partir de données réelles avec fallback déterministe |

### 3.2 Rôles et périmètres (rappel)

| Rôle | Périmètre | IA autorisée | Écritures IA |
|---|---|---|---|
| `admin` | National + gouvernance | Toutes surfaces ; configuration Skills/Agents/MCP ; tests ; logs | Oui, via actions confirmées ; ne doit pas écraser silencieusement un contenu signé |
| `inspector` | Ses aérodromes / missions | Copilote, outils de module, RAG, actions | Oui, via actions confirmées + validation humaine |
| `dg_anacim` | Cockpit stratégique national agrégé | Synthèses DG, copilote lecture seule, outils MCP autorisés (hors dossiers détaillés) | **Non** (lecture seule) |
| `dg_operator` | Portail exploitant de son aérodrome | Explications exploitant, préparation | Dépôts portail selon règles métier (hors IA) |
| `focal_operator` | Portail exploitant de son aérodrome | Explications exploitant, préparation | Dépôts portail selon règles métier |
| `staff_operator` | Consultation portail | Explications / consultation | Non |
| `guest` | Public / démo | Assistant public, données fictives | Non, isolé, aucune donnée réelle |

---

## 4. Inventaire par workflow

### 4.1 Planning

**Existant IA / intelligent**
- Suggestions AERORISQ `iaSuggestions` (anti-doublon, fenêtre libre, équipe proposée via `suggestionsAerorisq.ts`, `teamOptimizer`, continuité PAC), validées dans `useIaSuggestions` ; création optimiste désormais (commit `96e36bc`).
- Génération N+1 (`planningGenerator.ts`, `genererPlanningN1`, enrichissement équipe, consolidation parallèle).
- `OrchestrateurDiagnosticPrepa` (diagnostic multi-agents de préparation).
- `SmartAssignment` (aide à l'assignation via `assistantAgent`), `planningIA` (langage clair).
- Actions copilote : `proposer_surveillance`, `preparer_checklist`, `generer_rapport_ia` (synthèse réseau/PAC).
- `MissionLangageClair` côté portail exploitant.

**À préserver** : les 4 workflows verrouillés dont Planning. Toute évolution IA doit passer par l'existant (orchestrateur/actions/contexte) sans modifier les règles de suggestion, N+1 ou lancement.

### 4.2 Surveillance

**Existant IA**
- `reportAgent` : analyse, génération, amélioration, versions de rapports.
- `checklistAgent`, `checklistVerificationEngine`, `inspecteurVirtuelAgent` (SGS, directives).
- `SimulationSurveillancePrepa`, onglet AERORISQ de préparation (`PreparationModal`), `SurveillanceEcartsRedaction` (assistantAgent).
- Rapports PDF/Word via le moteur partagé `lib/documents/rapports` (`rapportSurveillancePdf`, `rapportDocumentService`, `rapportAnnexeService`, `PresenceSheet`, archive).
- Action `generer_rapport_ia` module `surveillance`.

**À préserver** : workflow verrouillé, signatures, archivage, transmission portail.

### 4.3 Écart / PAC

**Existant IA**
- `ecartAgent` : génération/rédaction, évaluation PAC, vérification de preuves, actions correctives, courrier de relance, priorisation, risque de cascade.
- Route `POST /api/ia/rediger-ecart` (Gateway + RAG hybride).
- Action copilote `creer_ecart` (brouillon confirmé), `generer_rapport_ia` (suivi PAC).
- `SurveillanceEcartsRedaction`, `PlansActionsModule`, `RappelSection` (via `assistantAgent`).
- IA embarquée dans le rapport/analyse des écarts.

**À préserver** : workflow verrouillé `/ecarts` et `/ecarts/sgs`, brouillons persistés, suggestion IA watch-dog.

### 4.4 Portail exploitant (et portails DG exploitant / staff)

**Modules existants** (`components/modules/portail-exploitant/`) :
- tableaux de bord : `OperatorDashboardModule`, `DgOperatorDashboardModule`, `StaffDashboardModule` ;
- situation de sécurité, conformité & échéances, impact des décisions, écarts, planning, auto-évaluation, événements, documentations/kit, enquêtes, messagerie, certification, homologation, archives ;
- formulaires de préparation, `MissionLangageClair`, `OperatorPreparationModal` (onglet AERORISQ / recommandations), `PreparationEcartPac`, `PreparationChecklist`.

**IA existante**
- `exploitantIA.ts` : explications situation exploitant, health index, évolution du risque, Bow-Tie (avec fallback déterministe et réécriture IA).
- `planningIA` via `MissionLangageClair`.
- `synthesesDgIA` (état des processus pour `DgOperatorDashboardModule`).
- Aucune écriture IA côté exploitant : les dépôts (certification, homologation, exemptions, événements, auto-évaluation) restent des actions métier explicites et contrôlées par les routes/API et RLS.
- **Décision 22/12/2026** : aucun accès IA du tout pour les exploitants ; toutes les routes `/api/ia/*` et `/api/ai/*` exigent `admin`, `inspector` ou `dg_anacim` (`docs/aerorisq-workspace/PERIMETRE-IA-ROLES.md`).

**Règle impérative** : le copilote/portail exploitant ne doit jamais exposer de données internes ANACIM (écarts internes non transmis, dossiers, profils complets non autorisés) ; filtrage **côté serveur** et périmètre `aerodrome_id`.

### 4.5 Certification

**Existant IA**
- `certificationAgent.analyzeProcess` appelé par `CertificationModule` (bouton « Analyser avec IA ») : analyse du processus, blocages, suggestions de phases, prédictions, etc.
- Méthodes disponibles dans l'agent : `evaluateDocument`, `suggestPhaseFilling`, `generateLettre`, `detectBlockages`, `predictOutcome`, `suggestInspectors`.
- Actions copilote : `generer_rapport_pdf` / `generer_rapport_word` type `certification` ; `generer_rapport_ia` peut être étendu.
- Export national `exportCertification.ts` via le moteur de rapports partagé.
- Contexte rapide : statuts/expirations globaux dans `contexteApplication.ts`.
- Portail exploitant : `OperatorCertificationModule` (dépôt des pièces par phase), API `/api/certifications`.
- Phases métier 1 à 5 (expression d'intérêt, demande formelle, vérification terrain, décision, publication AIP), circuit d'instruction, documents, signatures.

**Limites / angles morts**
- L'orchestrateur classe `certification` et `homologation` ensemble (pas de distinction fine) ; le contexte rapide ne voit pas les phases, pièces manquantes ni blocages d'un dossier précis.
- Pas d'outil MCP dédié certification ; pas d'action IA dédiée à une lettre ou une phase (les méthodes existent mais ne sont pas branchées au catalogue d'actions).
- Ne pas créer un `homologationAgent` séparé : `certificationAgent` est déjà partagé.

### 4.6 Homologation

**Existant IA**
- `HomologationModule` réutilise `certificationAgent.analyzeProcess` (bouton « Analyser avec IA »).
- Mêmes actions de rapports normalisés (`homologation`), export `exportHomologation.ts`, portail `OperatorHomologationModule`, API `/api/homologations`.
- Phases et documents d'homologation, décision, publication.

**Limites** : mêmes angles morts que certification (contexte de dossier, outils, actions). **Préserver le partage `certificationAgent`** plutôt que dupliquer.

### 4.7 Événement de sécurité

**Existant IA**
- `EvenementWorkflow` : suggestion IA à l'étape 0 (`riskAgent.analyzeRisk`) + suggestion de causes via `POST /api/ai/evenement-causes` (Gateway, tâche `analyse_evenement`).
- `EvenementAnalytics` : prédictions 3 mois via `POST /api/ai/evenement-predictions` (Gateway, tâche `analyse_evenement`).
- Route `POST /api/ai/evenement-suggestion` (qualification : type, gravité, classification, actions immédiates, services alertés).
- `EvenementRapport` : rapport d'événement PDF via le moteur partagé.
- `FtaEvenementPanel` : analyse causale FTA.
- Portail exploitant : `OperatorEvenementsModule` (déclaration/suivi des événements).
- Workflow : réception → analyse → écarts liés → rapport → validation/clôture/archivage.

**Limites**
- Les routes `evenement-*` renvoient encore une métadonnée codée en dur `source: 'groq_llm', modele: 'llama-3.3-70b'` alors qu'elles passent par le Gateway : à corriger pour refléter le fournisseur/modèle réel et éviter une contradiction de traçabilité.
- Pas de contexte événements dans le copilote rapide ; pas d'outil MCP événements ; pas d'action IA événement (hors rapport existant).
- L'intention `evenement` de l'orchestrateur mappe `inspecteur` avec `ragRequis: false` — à revoir pour les questions réglementaires causales.

### 4.8 Dossiers

**Existant IA**
- `DossiersModule` : workflow de traitement, progression, filtres, archivage automatique, assignments, feedbacks, extensions, évaluation du travail inspecteur.
- `DetailsModal` : génération IA de la checklist de traitement (`kitDocAgent.genererChecklistTraitement`), analyse IA de documents (`kitDocAgent.analyserDocumentDossier`), enregistrement des analyses, `OcrExtraction`.
- Outil MCP `sgda_lister_dossiers` (admin/inspector uniquement, jamais `dg_anacim`).
- Modèle de dossier : catégories, services, assignations, pièces, checklist, historique.

**Limites**
- Aucune intention `dossier` dans l'orchestrateur, pas de contexte dossiers dans le copilote rapide (pourtant le mot-clé existe dans la regex), pas d'outil MCP détail/checklist, pas d'action IA dossier.
- Les analyses et checklists IA restent dans la modale du module : à préserver, puis exposer en lecture seule via les outils/contexte (sans écriture automatique).

### 4.9 Cockpit DG ANACIM (`dg_anacim`)

**Existant IA**
- `DgDashboardModule` : synthèse nationale (`syntheseNationaleIA`), prédiction nationale, tendance, benchmark, indicateurs.
- `PilotageSecuriteModule`, `ConformiteControleModule`, `DecisionsImpactModule` : synthèses IA en langage clair (`synthesesDgIA`), fallback déterministe immédiat puis réécriture IA en arrière-plan.
- Accès au copilote en lecture seule (sans entraînement/configuration/mode actions), outils MCP autorisés sauf dossiers.
- `AgentsModule` affiche les raccourcis stratégiques DG (Pilotage, Conformité, Décisions & Impact, Signatures).

**Limites**
- Les helpers DG appellent `aiClient` sans `tache`/`agentId` explicites → logs/politique génériques.
- Pas de contexte DG agrégé spécifique dans l'orchestrateur ; ne jamais exposer les dossiers détaillés ni données nominatives inutiles.
- Aucune écriture IA : à maintenir strictement.

### 4.10 Autres modules porteurs d'IA

| Module | IA existante | À préserver / réutiliser |
|---|---|---|
| Aérodromes | `assistantAgent` (enrichissement), exports/rapports IA, `generer_rapport_ia` | Règles de fiche et exports |
| Profil de risque | `riskAgent`, explications IA (SHAP, Bayes, cygne noir, facteurs, critères, onglets), `bulletinIA`, rapport IA | Modèles et explications |
| Monitoring ML | `modelOrchestrator`, synthèse modèles, rapports ML, `generer_rapport_ia` | Modèles existants |
| Registres | `registreAgent`, rapports registres | RAG réglementaire |
| Formation | compétences, besoin de formation, orchestration intention `formation` | Données inspecteurs/formations |
| Enquêtes / Plans d'actions | `assistantAgent` (relances, synthèses, courriers) | Workflows existants |
| Paramètres | Skills, Agents L2, MCP, flags runtime, évaluations | Gouvernance unique |
| Invité / public | `assistant_public`, `supervision_publique`, `quiz_public` | Données fictives, aucune donnée réelle |

---

## 5. Contradictions et dettes identifiées (à résoudre en Phase 1)

| # | Constat | Risque | Résolution proposée (sans nouvelle brique) |
|---|---|---|---|
| 1 | Plusieurs surfaces conversationnelles (`CopiloteInspecteur`, `AgentsModule`, widget `AIAssistant`, `assistantAgent` direct, `copiloteAgent`) | Réponses divergentes, duplication UI, confusion utilisateur | **UI canonique = AERORISQ WORKPLACE / CopiloteInspecteur** ; les modules gardent leurs aides spécialisées mais délèguent à terme au pipeline canonique ; pas de nouveau chat |
| 2 | Deux logiques de routage : boucle pilote locale (`lib/ia/pilote`) et orchestrateur Lot 3 | Deux plans, deux jeux d'outils, deux logs | Orchestrateur = routage serveur canonique (plan + RAG + Gateway) ; boucle pilote = exécution locale outillée réservée au mode terrain/offline ou au copilote documentaire, alignée sur les mêmes outils/traces |
| 3 | Beaucoup d'appels `aiClient` sans `tache`/`agentId` (DG, exploitant, certification, reportAgent, etc.) | Politique de confidentialité et kill switches imprécis, logs `analyse_generique` | Normaliser les appels : chaque agent/helper déclare sa tâche Gateway et son `agentId` ; aucune nouvelle liste de tâches |
| 4 | RAG limité aux `kit_documents` | Réponses réglementaires incomplètes | Étendre le corpus versionné dans le Knowledge Layer (RAS 14, Annexe 14, Doc 9859, procédures ANACIM, modèles) ; pas de second index |
| 5 | Contexte rapide incomplet : pas de dossiers, détail événements, phases cert/homo, portails | Le copilote répond « je n'ai pas l'information » ou risque d'ignorer des données existantes | Étendre `contexteApplication` + créer des outils MCP lecture seule par domaine, filtrés par rôle |
| 6 | Orchestrateur sans intentions `dossier`, `homologation` distincte, `portail`, `dg` | Routage vers `general`/`assistant` inadapté | Étendre `planificateur.ts` en conservant les intentions existantes |
| 7 | Outils MCP limités à 5 domaines | Le copilote ne peut pas lire événements, certifications, homologations, portails | Ajouter outils MCP **lecture seule** avec `rolesMax` stricts (dossiers = admin/inspector ; DG = agrégats uniquement) |
| 8 | Actions IA limitées à 6 actions, sans événement/dossier/certification | Soit l'utilisateur reste sans aide, soit on crée des écritures parallèles | Étendre le catalogue unique, en Phase 2 uniquement, avec confirmation + audit ; Phase 1 = lecture seule |
| 9 | Routes événements avec métadonnées modèle codées en dur (`groq_llm`/`llama-3.3-70b`) | Fausse traçabilité, contradiction avec le Gateway | Retourner les métadonnées réelles du résultat Gateway (fournisseur/modèle/mode/durée) |
| 10 | Helpers DG/exploitant avec fallback local + IA non alignés sur le Gateway | Incohérence de politique, coûts/latence non mesurés | Conserver les fallbacks (indispensables hors-ligne), mais router la réécriture via Gateway avec tâche/agentId explicites |
| 11 | `dg_anacim` et exploitants : certaines routes IA génériques vérifient seulement l'authentification | Fuite potentielle de données hors périmètre | Audit serveur systématique : rôle + périmètre `aerodrome_id` + filtrage avant prompt ; `dg_anacim` lecture seule agrégée ; aucun dossier détaillé |
| 12 | Pas de jeu d'évaluation métier global (hors Skills/Agents) | Impossible de prouver la qualité par workflow | Utiliser `ia_eval_sets`/runs existants pour un jeu ANACIM multi-workflows et comparer SLM/LLM |

---

## 6. Règles de source unique (anti-contradiction)

| Sujet | Source unique à utiliser | Interdit |
|---|---|---|
| Surface conversationnelle | `AgentsModule` + `CopiloteInspecteur` | Créer un autre chat/copilote |
| Orchestration des demandes | `lib/ia/orchestrateur` + `/api/ia/orchestrator/run` | Un second routeur d'intentions |
| Appels LLM / fournisseurs | `lib/ia/gateway` + `lib/ia/providers` | Appel provider direct hors Gateway |
| Politique de confidentialité / tâches | `lib/ia/gateway/politique.ts` | Tâches ou règles ad hoc dans les composants |
| Connaissances / RAG | `lib/ia/knowledge` + `lib/ia/rag` + `ia_rag_embeddings` | Second index vectoriel ou second prompt RAG |
| Skills / Agents / MCP / flags | Paramètres + tables `ia_skills`, `ia_agents`, `ia_mcp_tools`, `ia_*` | Nouvelle console d'administration IA |
| Actions IA | `lib/ia/actions/catalogue.ts` + `/api/ia/actions` | Écriture IA directe depuis un composant |
| Outils MCP | `lib/ia/mcp/catalogue.ts` (lecture seule) | Outil MCP en écriture non gouverné |
| Agents métier historiques | `lib/ia/agents/*` | Dupliquer `certificationAgent` pour homologation, etc. |
| Rapports PDF/Word | `lib/documents/rapports/` | Nouveau moteur de rapports |
| Calculs de risque / niveaux | `lib/risque.ts`, `lib/ia/weightController.ts`, `getRiskLevel`/`mapScoreToRiskLevel` | Calcul IA ou copie de règles |
| Rôles et permissions | `lib/config.ts`, `lib/planning-lancement.ts`, `lib/api/serverAuth.ts` | Vérifications de rôle dispersées |
| Synthèses DG | `lib/ia/synthesesDgIA.ts`, `syntheseNationaleIA.ts` | Nouvelle synthèse DG parallèle |
| Explications exploitant | `lib/ia/exploitantIA.ts`, `planningIA.ts` | Nouvelle explication portail non filtrée |
| Suggestions planning | `lib/planning/suggestionsAerorisq.ts`, slices planning | Autre moteur de suggestion |

---

## 7. Ce que la Phase 1 doit citer comme « existant à préserver »

- Les **4 workflows verrouillés** : Planning, Surveillance, Écart, Portail exploitant.
- Les workspaces **Certification**, **Homologation**, **Événements**, **Dossiers** et leurs API/RLS/exportations.
- Les **portails DG ANACIM et exploitant** (rôles, périmètres, modules).
- Les modules **Profil de risque**, **Monitoring ML**, **Aérodromes**, **Registres**, **Formation**, **Enquêtes**, **Plans d'actions**, **Paramètres**.
- Les **agents historiques** et leurs méthodes (notamment `certificationAgent`, `ecartAgent`, `reportAgent`, `riskAgent`, `kitDocAgent`, `assistantAgent`, `copiloteAgent`).
- Le **socle documentaire partagé** (`lib/documents/rapports`).
- La **gouvernance IA** existante (Skills, Agents L2, MCP, évaluations, logs Gateway).

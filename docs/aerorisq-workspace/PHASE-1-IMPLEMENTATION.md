# AERORISQ — Phase 1 : Copilote de mission (implémentation)

> **Statut** : implémentée le 22/12/2026 — périmètre lecture seule, sans nouvelle écriture IA.
> **Références** : [`ARCHITECTURE-COPILOTE-INSPECTEUR.md`](./ARCHITECTURE-COPILOTE-INSPECTEUR.md) et [`ETAT-DES-LIEUX-IA-EXISTANT.md`](./ETAT-DES-LIEUX-IA-EXISTANT.md).

---

## 1. Ce qui est livré

### 1.1 Outils MCP en lecture seule (11 outils)

Catalogue : `lib/ia/mcp/catalogue.ts` — exécuteur : `lib/ia/mcp/executeur.ts`.

| Outil | Rôles max | Contenu |
|---|---|---|
| `sgda_lister_aerodromes` | admin, inspector, dg_anacim | Aérodromes + profil de risque résumé |
| `sgda_profil_risque` | admin, inspector, dg_anacim | Profil C1-C5 d’un site, tendance, écarts ouverts |
| `sgda_lister_ecarts` | admin, inspector, dg_anacim | Écarts ouverts triés par gravité |
| `sgda_etat_surveillances` | admin, inspector, dg_anacim | Surveillances, statuts, dates, scores |
| `sgda_etat_planning` | admin, inspector, dg_anacim | Plannings (site, année, statut, priorité, période) |
| `sgda_lister_evenements` | admin, inspector, dg_anacim | Événements de sécurité (site, gravité, statut, type), répartition par gravité |
| `sgda_certifications_homologations` | admin, inspector, dg_anacim | Certifications et homologations (phase, statut, numéro, échéances) |
| `sgda_detail_certification_homologation` | **admin, inspector** | Détail d’un dossier : phases résumées, documents non fournis, conditions/décisions |
| `sgda_lister_dossiers` | **admin, inspector** | Dossiers techniques (+ filtre `recherche` référence/titre) |
| `sgda_detail_dossier` | **admin, inspector** | Détail dossier : fichiers, assignations, checklist de traitement, analyses IA, historique récent |
| `sgda_lister_formations` | admin, inspector, dg_anacim | Formations (statut, type, domaine, date, lieu, participants) |

**Sécurité conservée** : aucun outil n’écrit dans SGDA ; flag runtime, activation en base, allowlist de rôle et audit `ia_mcp_audit` inchangés. Les dossiers et le détail certification/homologation ne sont jamais accessibles à `dg_anacim`.

**Activation** : les nouveaux outils sont inactifs par défaut (fail-safe). Appliquer `supabase/sql/21_aerorisq_agents_mcp.sql` (ou l’agrégat régénéré) puis lancer `npm run aerorisq:seed`, ou activer chaque outil dans Paramètres → AERORISQ Agents & MCP.

### 1.2 Orchestrateur canonique

- Nouvelles intentions : `homologation`, `dossier`, `dg`, `portail` ; `certification` et `homologation` partagent `certificationAgent` (aucun agent dupliqué).
- Planification : étape explicite « Consultation des données SGDA (lecture seule) » quand un outil MCP est pertinent (`lib/ia/orchestrateur/outilsIntention.ts`).
- Exécution : `executerOrchestrationIA` peut lire les données réelles via MCP (si `utiliserOutils: true`), injecte le contexte application fourni par l’interface et journalise les outils dans `ia_gateway_logs.metadata.outils`.
- Route `POST /api/ia/orchestrator/run` : rôles serveur **admin, inspector, dg_anacim** uniquement ; mode flux NDJSON opt-in (`stream: true` → plan, tokens, résultat final).
- Le DG est en lecture seule ; une demande de dossier détaillé par le DG est ignorée côté outil avec avertissement explicite.

### 1.3 Contexte applicatif enrichi

`lib/ia/capacites/contexteApplication.ts` couvre désormais :
- événements de sécurité (gravités, statuts, récents) ;
- dossiers techniques actifs (uniquement admin/inspector, jamais DG ni exploitant) ;
- formations (planifiées/terminées, domaines, participants) ;
- certifications/homologations et reste de l’existant.

Le contexte est filtré côté client par rôle via `contexteApplicationStore.ts` et complété côté serveur par les données MCP live. Pour les questions citant un site (ex. GOTT), le contexte certification/homologation est filtré sur ce seul site ; s’il n’existe aucune donnée pour ce site, le prompt impose de le dire explicitement sans emprunter les données d’un autre site. Le budget de réponse de l’orchestrateur est porté à 3500 tokens par défaut pour éviter les réponses tronquées.

### 1.4 Traçabilité IA normalisée

- Tous les appels `aiClient` (agents métier, helpers DG/exploitant/planning, composants checklist/rapport, services) transmettent désormais une **tâche Gateway** et un **`agentId`** explicites.
- Les routes événements (`/api/ai/evenement-causes`, `-predictions`, `-suggestion`) retournent les métadonnées **réelles** du Gateway (fournisseur, modèle, mode local/cloud) au lieu des valeurs `groq_llm`/`llama-3.3-70b` codées en dur.

### 1.5 Expérience utilisateur, design, accessibilité

- Le Copilote Inspecteur passe par l’orchestrateur canonique en mode conseil (sans pièces jointes), en **flux** : plan de mission affiché, progression, réponse progressive, puis repli transparent sur le copilote documentaire si l’orchestrateur est indisponible.
- Bloc « Capacités mobilisées » enrichi : intention métier, moteur réel (local/cloud + fournisseur), sources, outils MCP utilisés, plan, alertes, durée.
- Badge de rôle/périmètre dans l’en-tête ; bandeau « Lecture seule » pour le DG ANACIM.
- Accessibilité : `role`/`aria-label` et `aria-busy` sur la conversation, libellés explicites sur les actions (PDF/Word, dicter, lire, interrompre, envoyer), `aria-pressed` sur les bascules vocales, `type="button"` systématique, focus visible sur les suggestions et le résumé des capacités.
- Les pièces jointes, salutations, mode actions avec confirmation, export PDF/Word et historique restent inchangés.

### 1.6 Évaluation ANACIM Phase 1

- Jeu métier : `lib/ia/evals/jeuAnacimPhase1.ts` — **33 cas** couvrant Planning, Surveillance, Écart/PAC, Certification, Homologation, Événements, Dossiers, Formation, Risque, Registre, Document, DG, Portail exploitant et Général.
- Tests : `lib/__tests__/aerorisqPhase1Evaluation.test.ts` vérifient classification, planification, RAG/outils attendus et validation humaine obligatoire.
- Tests MCP étendus : événements, certifications/homologations, détail dossier, planning, formations, refus de rôle.

---

## 2. Fichiers modifiés / ajoutés (synthèse)

- MCP : `lib/ia/mcp/catalogue.ts`, `lib/ia/mcp/executeur.ts`, `supabase/sql/21_aerorisq_agents_mcp.sql`, `SGDA_v5_FINAL_COMPLET.sql`, `scripts/seed-aerorisq-workspace.mjs`, `components/modules/parametres/agents/AgentsMcpStudioPanel.tsx`.
- Orchestrateur : `lib/ia/orchestrateur/typesTaches.ts`, `planificateur.ts`, `outilsIntention.ts`, `orchestrateurTaches.ts`, `client.ts`, `app/api/ia/orchestrator/run/route.ts`.
- Contexte : `lib/ia/capacites/contexteApplication.ts`, `contexteApplicationStore.ts`, `types.ts`, `lib/ia/agents/copiloteAgent.ts`.
- UI : `components/modules/agents/CopiloteInspecteur.tsx`.
- Traçabilité : appels `aiClient` (42 emplacements) + `app/api/ai/evenement-*`.
- Évaluation : `lib/ia/evals/jeuAnacimPhase1.ts`, `lib/__tests__/aerorisqPhase1Evaluation.test.ts`, tests MCP/orchestrateur/contexte.

---

## 3. Hors périmètre (Phases suivantes)

- Aucune nouvelle action d’écriture IA (événement, dossier, lettre de certification, etc.) : elles resteront dans le catalogue unique avec confirmation humaine en Phase 2.
- Aucune refonte du store/datastore ni des règles métier des workflows validés.
- Aucune modification de la politique de confidentialité ou des fournisseurs.

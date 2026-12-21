# AERORISQ Workspace — Spécifications fonctionnelles & architecture cible

> **Statut** : cadrage validé (Phase A — spécifications et maquettes, aucun changement de code applicatif).
> **Périmètre** : onglet/workspace AERORISQ (copilote, orchestration documentaire, Skills, Agents, plugins/MCP), adaptation par rôle, gouvernance admin, cockpit stratégique DG, mode invité.
> **Garde-fou** : les 4 workflows verrouillés (Planning, Surveillance, Écart, Portail exploitant) ne sont pas modifiés par cette phase.

---

## 1. Vision à long terme

Faire d'AERORISQ un **outil de travail institutionnel de bout en bout** : l'utilisateur exprime une intention métier ou fournit une source (PAC, rapport, écart, checklist, texte réglementaire), et AERORISQ :

1. comprend le besoin et choisit les **bons skills, agents, plugins et sources** ;
2. collecte les faits **sourcés** dans les données SGDA et la base documentaire ;
3. produit un **document institutionnel complet** (guide, procédure, note de décision, rapport, briefing, courrier) ;
4. applique un **socle de mise en forme normalisé** (couverture, hiérarchie, tableaux, graphiques, pagination, en-têtes/pieds) ;
5. passe un **contrôle de cohérence et de validité** avant génération (divergences, références, champs obligatoires, débordements) ;
6. fait **valider humainement** avant toute écriture, signature, diffusion ou transmission ;
7. conserve **traçabilité, version, audit et preuves**.

### Exemples fondateurs

| Demande | Ce qu'AERORISQ mobilise | Résultat attendu |
|---|---|---|
| « Voici le PAC de Tambacounda, rédige un guide complet » | Skill de rédaction de guide, plugin lecture PAC, base réglementaire (RAS 14, OACI Annexe 19, manuel SGS ANACIM), socle documentaire, préflight | Guide institutionnel structuré : contexte, objectifs, références, rôles, procédures, modèle de suivi, annexes ; chaque affirmation référencée ; lacunes signalées sans invention |
| « Rédige un guide sur la gestion des écarts SGS » | Skill guide, RAG OACI/ANACIM, modèle de document guide, contrôle préflight | Document complet avec sommaires, tableaux, définitions, rôles, échéances, sources, version et mention de confidentialité |
| « Prépare une note de décision pour le DG sur les aérodromes critiques » | Skills synthèse/DG, plugin lecture profil risque + écarts, agrégation nationale | Note synthétique, chiffres sourcés, options d'arbitrage, aucune donnée opérationnelle sensible superflue |
| « Analyse ce rapport et prépare la version finale » | Agent rapport, préflight qualité, socle documentaire, export PDF/Word | Version contrôlée, alertes non bloquantes explicitées, mise en forme institutionnelle |

### Principes directeurs

- **Facts first** : l'IA ne fabrique jamais une donnée, une référence ou un chiffre. Elle cite ou signale le manque.
- **Human in the loop** : l'IA propose ; l'utilisateur valide. Toute écriture est confirmée avec aperçu.
- **Least privilege** : chaque rôle, plugin et outil voit uniquement ce qui lui est nécessaire, côté serveur.
- **Souveraineté & confidentialité** : données filtrées avant le modèle, aucun outil MCP en écriture en phase initiale, audit systématique.
- **Document = produit** : un document AERORISQ a un standard de qualité homogène (gabarit, typographie, preuves, pagination, validité).
- **Extensibilité gouvernée** : plugins/skills déclaratifs, versionnés, évaluables et réversibles — jamais de code tiers exécuté librement.

---

## 2. Personas et matrice de capacités

| Capacité | Inspecteur | DG ANACIM | Admin | Invité |
|---|---|---|---|---|
| Utiliser le copilote conversationnel | Oui | Oui (lecture seule, agrégé) | Oui (bac à sable + test) | Démonstration guidée |
| Voir les données de son périmètre | Oui | Oui (national) | Oui (gouvernance/technique) | Non (démo fictive) |
| Créer/modifier un document métier | Brouillon + validation | Non (prépare notes/briefings) | Test uniquement | Non |
| Répondre avec sources citées | Oui | Oui | Oui | Oui (sources de démo) |
| Lancer un plugin | Autorisés à son rôle | Consolidation/lecture seule | Tous, en test/activation | Non |
| Configurer Agents / Skills / Plugins | Non | Non | Oui | Non |
| Matrice de capacités & flags | Non | Non | Oui | Non |
| Exporter PDF/Word | Oui | Oui | Oui (test) | Filigrane démonstration |
| Auditer/rollback | Non | Non | Oui | Non |

**Règles non négociables**
- `dg_anacim` est un portail stratégique en lecture seule : pas d'entraînement, pas de configuration, pas de MCP brut.
- `guest` est totalement isolé : données fictives, quotas, aucune donnée réelle, aucun plugin.
- L'admin gouverne la plateforme mais n'écrase pas silencieusement les contenus métier signés.
- Le filtrage par rôle et périmètre s'applique **côté serveur** (API, AI Gateway, MCP, Skills) ; l'UI ne fait que refléter.

---

## 3. Architecture fonctionnelle du workspace

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      AERORISQ WORKSPACE (UI par rôle)                   │
│  Inspecteur          DG ANACIM           Admin            Invité        │
│  Copilote + actions  Cockpit national    Gouvernance      Découverte    │
├─────────────────────────────────────────────────────────────────────────┤
│  Couche d'orchestration (plans de mission, routage skills/plugins)      │
│  - compréhension d'intention      - sélection des capacités autorisées  │
│  - contexte déjà filtré par rôle  - citations & preuves                 │
│  - confirmations d'écriture       - journalisation                      │
├─────────────────────────────────────────────────────────────────────────┤
│  Capacités déclaratives                                                 │
│  Agents   │ Skills   │ Plugins/outils MCP │ Connecteurs documentaires   │
├─────────────────────────────────────────────────────────────────────────┤
│  Socle documentaire (Phases 1–3) + préflight                            │
│  DocumentNormalise │ indicateurs │ thème ANACIM │ PDF/Word/HTML         │
├─────────────────────────────────────────────────────────────────────────┤
│  Données SGDA (RLS/périmètre) + base documentaire + référentiels        │
└─────────────────────────────────────────────────────────────────────────┘
```

### Couches
1. **Surfaces rôle** : composants dédiés mais coque commune (navigation, contexte, historique, accessibilité).
2. **Orchestrateur** : transforme une demande en plan explicite (`capacités mobilisées`, `sources`, `étapes`) ; trace le plan et les outils utilisés.
3. **Registre des capacités** : source unique (agents, skills, plugins, connecteurs), avec manifeste, version, permissions, évaluation.
4. **Socle documentaire** : `lib/documents/socle` (sections canoniques, métadonnées, persistance) et `lib/documents/studio` (thème, indicateurs, graphiques).
5. **Préflight** : `lib/documents/qualite/preflight` — sécurité de génération et cohérence.
6. **Gouvernance** : flags runtime, audit, évaluations, quotas, procédures de rollback.

---

## 4. Moteur documentaire « intention → document institutionnel »

### 4.1 Pipeline cible

1. **Intake** : intention libre ou source jointe (PAC, rapport, checklist, écart, document).
2. **Cadrage** : type de document (guide, procédure, note, rapport, briefing, courrier), public, périmètre, date, confidentialité.
3. **Plan de mission** : liste des skills/plugins/sources retenus, avec justification et permissions. L'utilisateur peut voir et retirer une capacité avant exécution.
4. **Collecte sourcée** : lecture SGDA filtrée par rôle + RAG documentaire + outils MCP lecture seule. Chaque fait conserve sa source (id, libellé, date).
5. **Plan rédactionnel** : arborescence validée (titres, annexes, tableaux) alignée sur le référentiel de sections.
6. **Rédaction par blocs** : texte, tableaux, encadrés, références. Aucune invention : un fait absent devient une alerte « information manquante » ou une question.
7. **Assemblage normalisé** : `DocumentNormalise` (métadonnées + sections canoniques) → rendu PDF/Word/HTML via le thème ANACIM et les indicateurs normalisés.
8. **Préflight complet** : cohérence inter-sections, divergence indicateurs/récit, références, champs obligatoires, tableaux, pagination ; correction guidée ou acceptation explicite.
9. **Validation humaine** : aperçu, verrouillage des sections validées, signature éventuelle.
10. **Diffusion & archivage** : export, numéro de version, empreinte, journal d'audit ; correction = nouvelle version, jamais écrasement.

### 4.2 Exemple : « Voici un PAC, rédige un guide »

- **Skills** : `redaction-guide-institutionnel`, `analyse-pac`, `verification-conformite`.
- **Plugins** : `lecture-pac` (lecture seule), `referentiel-ras14` / RAG OACI, `socle-documentaire`.
- **Sortie** :
  - page de garde (titre, référence, aérodrome, dates, version, auteur, confidentialité) ;
  - sommaire ;
  - contexte et objet du PAC ;
  - cadre réglementaire cité ;
  - rôles et responsabilités ;
  - étapes, échéances, preuves attendues ;
  - tableau de suivi et indicateurs ;
  - annexes ;
  - alertes de complétude (données manquantes) sans invention ;
  - préflight OK ou points à valider ;
  - export PDF et Word fidèles.
- **Contrôle de validité** : aucune référence inexistante, aucune date inventée, cohérence entre engagements et échéances, alignement sur le référentiel documentaire.

---

## 5. Plugins, skills et agents

### 5.1 Manifeste de plugin (proposition)

```json
{
  "id": "lecture-pac",
  "nom": "Lecture PAC",
  "version": "1.2.0",
  "editeur": "ANACIM",
  "type": "connecteur",
  "description": "Lecture structurée des plans d'actions correctives.",
  "capacites": ["pac:lire", "ecarts:lire", "documents:citer"],
  "rolesAutorises": ["admin", "inspector", "dg_anacim"],
  "perimetre": "aerodrome",
  "ecriture": false,
  "quotas": { "appelsParMinute": 30, "timeoutMs": 8000 },
  "audit": true
}
```

### 5.2 Règles
- **Lecture seule par défaut** ; l'écriture exige une déclaration explicite, une confirmation utilisateur et un audit.
- **Aucun code tiers exécuté dans SGDA** : connecteurs distants MCP/HTTP signés, allowlist, sandbox.
- **Cycle de vie** : enregistrer → évaluer (jeux de tests) → activer par rôle/périmètre → superviser → désactiver/rollback.
- **Visibilité** : l'utilisateur voit les capacités mobilisées et les sources. L'admin voit la matrice complète.
- **Évaluation** : les plugins passent les évaluations AERORISQ Skills / benchmark avant activation.

---

## 6. Expérience utilisateur et design premium

### 6.1 Coque commune
- **Barre de contexte** : rôle, périmètre (aérodrome / région / national), période, historique, `Ctrl/⌘+K`.
- **Rail gauche** : espaces propres au rôle ; section « Administrer » réservée admin.
- **Espace central** : surface métier ou conversation structurée.
- **Panneau droit** : preuves et actions (drawer sur tablette/mobile).
- **Composeur collant** : contexte en puces retirables, pièces jointes avec état de lecture, dictée, envoi.

### 6.2 Par rôle
- **Inspecteur** : copilote + raccourcis (surveillance en cours, écarts ouverts, rapport à finaliser, checklists), contexte de dossier, actions avec confirmation.
- **DG** : cockpit national (carte/liste des aérodromes, KPI, priorités, tendances, notes de décision), assistant stratégique en lecture seule, drill-down vers la preuve.
- **Admin** : santé, catalogue, matrice de capacités, bac à sable, évaluations, audit, rollback.
- **Invité** : mode démonstration étiqueté, jeu fictif, quotas, filigrane, aucun accès réel.

### 6.3 Identité & composants
- Palette ANACIM : encre `#0d1726`, ambre `#965f10`, gris `#48566e`, vert/rouge/ambre sémantiques uniquement.
- Typographie : hiérarchie éditoriale, titres puissants, corps lisible, tableaux respirants.
- Composants : `KpiTile`, `InsightCard`, `SourceChip`, `EvidenceDrawer`, `ActionPreview`, `CapabilityChip`, `PluginCard`, `ConfirmDialog`, `CommandPalette`, `AccessibleChart`.
- États : vide, chargement, streaming, erreur, hors-ligne, permission refusée, quota atteint — toujours avec action suivante.

### 6.4 Accessibilité (WCAG 2.2 AA)
- navigation clavier complète, focus visible, ordre logique, dialogues avec piège de focus maîtrisé ;
- réponses en streaming annoncées par `aria-live="polite"` ;
- graphiques toujours doublés d'un tableau/résumé ;
- pas d'information uniquement par la couleur ;
- cibles ≥ 44 px, zoom 200 %, `prefers-reduced-motion` respecté ;
- alternatives texte pour voix (transcription), raccourcis documentés ;
- français clair et cohérent ; vocabulaire technique réservé à l'admin.

---

## 7. Sécurité et gouvernance

- **Isolation des rôles côté serveur** : chaque requête IA/MCP/Skill vérifie rôle, périmètre et flag runtime.
- **Contexte filtré avant le modèle** : pas de fuite inter-aérodromes ni de données interdites au DG/invité.
- **Anti-injection de prompt** : documents/RAG/plugins traités comme données non fiables ; allowlist d'outils ; aucune exécution d'instruction issue d'un document.
- **Écritures** : confirmation avec aperçu, journal d'audit, aucune écriture silencieuse.
- **Invité** : isolation totale, données fictives, quotas, expiration de session, aucune persistance.
- **Traçabilité** : chaque appel plugin/agent journalisé (sans contenu sensible inutile), coûts/latences supervisables.

---

## 8. Architecture technique & fichiers cibles

```
lib/documents/socle/              # existant Phase 2: modèle normalisé, persistance, sections canoniques
lib/documents/studio/             # existant Phase 3: thème, indicateurs
lib/documents/qualite/            # existant Phase 2: préflight complet
lib/ia/gouvernance/               # NOUVEAU: capacités rôles × outils, résolution périmètre
lib/ia/plugins/                   # NOUVEAU: manifeste, registre, validation, cycle de vie
lib/ia/orchestration/             # NOUVEAU: plan de mission, sélection skills/plugins, citations
components/modules/aerorisq/      # NOUVEAU: coque Workspace + vues par rôle
  AerorisqWorkspace.tsx
  InspecteurWorkspace.tsx
  DgStrategicCockpit.tsx
  AdminGovernance.tsx
  GuestSandbox.tsx
  panneaux/ (Evidence, Composer, Sources, CapabilityChip…)
app/(workspace)/aerorisq/         # route UI (alias de l'ancien module agents pour continuité)
```

**Migration progressive** : l'ancien module `Agents IA` reste accessible pendant la transition ; les panneaux Skills/Agents-MCP de Paramètres sont repris dans la console de gouvernance sans suppression brutale.

---

## 9. Feuille de route

| Étape | Contenu | Critère de sortie |
|---|---|---|
| **A — Cadrage** (fait) | Ce document + maquette HTML interactive | Direction validée |
| **B — Coque Workspace** | Route AERORISQ, bascule par rôle, contexte, historique, accessibilité de base | Les 4 vues s'affichent sans régression des workflows |
| **C — Inspecteur** | Copilote enrichi, pièces jointes, actions, confirmations, preuves | Parcours écart/rapport/guide testé |
| **D — DG** | Cockpit national, agrégats, assistant stratégique lecture seule | Note de décision générée avec sources |
| **E — Gouvernance admin** | Catalogue Agents/Skills/Plugins, matrice, évaluations, audit | Activation/désactivation tracée |
| **F — Orchestration documentaire** | Plan de mission, PAC → guide, guide libre, préflight intégré | Document institutionnel complet validé |
| **G — Invité & externe** | Sandbox démo, quotas, connecteurs externes signés | Isolément vérifié |

---

## 10. Risques et garde-fous

- Ne pas casser les workflows verrouillés : toute nouvelle surface est additive, derrière un flag si nécessaire.
- Ne pas dupliquer les réglages Skills/MCP : une seule source de vérité.
- Ne pas exposer les configurations techniques au DG ni à l'inspecteur.
- Ne pas promettre des réponses sans sources : le préflight et les citations sont bloquants dans la validation éditoriale.
- Surveiller coûts, latence et quotas par rôle ; dégrader proprement (modèle local / message clair).

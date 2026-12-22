# AERORISQ Workspace — Phase A (cadrage)

Contenu de ce dossier et de la maquette :

- [`SPECIFICATIONS.md`](./SPECIFICATIONS.md) — vision à long terme, rôles, orchestration documentaire (PAC → guide, guide libre…), plugins/skills, sécurité, accessibilité, architecture cible et feuille de route.
- [`ETAT-DES-LIEUX-IA-EXISTANT.md`](./ETAT-DES-LIEUX-IA-EXISTANT.md) — **Phase 0** : inventaire complet de l'existant IA, des workflows (Planning, Surveillance, Écart, Portail exploitant, Certification, Homologation, Événements, Dossiers, DG ANACIM/exploitant) et des contradictions à éviter.
- [`ARCHITECTURE-COPILOTE-INSPECTEUR.md`](./ARCHITECTURE-COPILOTE-INSPECTEUR.md) — **Phase 0** : architecture cible du Copilote d'inspection, rôle du SLM local, plan détaillé de la Phase 1 et critères d'acceptation.
- [`PHASE-1-IMPLEMENTATION.md`](./PHASE-1-IMPLEMENTATION.md) — **Phase 1 livrée** : 11 outils MCP lecture seule, orchestrateur canonique en flux, contexte enrichi, traçabilité, accessibilité et jeu d'évaluation ANACIM.
- [`APPRENTISSAGE-CORRECTIONS.md`](./APPRENTISSAGE-CORRECTIONS.md) — **Phase 2 livrée** : correction utilisateur du Copilote, mémoire validée réinjectée en few-shot ciblé et gouvernance admin.
- [`PERIMETRE-IA-ROLES.md`](./PERIMETRE-IA-ROLES.md) — **Décision ANACIM** : IA réservée à `admin`, `inspector`, `dg_anacim` ; aucun accès IA pour les exploitants.
- [`PREPARATION-EXPLOITANT.md`](./PREPARATION-EXPLOITANT.md) — **Lot 1 livré** : checklist envoyée par l’inspecteur, page de préparation exploitant, auto-évaluation SGS réelle, persistance corrigée et compteurs fiabilisés.
- [`CAMPAGNES-AUTO-EVALUATION.md`](./CAMPAGNES-AUTO-EVALUATION.md) — **Lot 2 livré** : campagnes calées sur les plannings, dates confirmées/reportées, priorités déterministes, synthèse DG exploitant et rappels.
- [`MISES-A-JOUR-REGLEMENTAIRES.md`](./MISES-A-JOUR-REGLEMENTAIRES.md) — **Lot 2.3 livré** : publication des mises à jour réglementaires, parties amendées, formations requises et suivi exploitant.
- [`PHASE-3-ET-PERFORMANCE.md`](./PHASE-3-ET-PERFORMANCE.md) — **Phase 3 livrée** : recherche sourcée avec preuves cliquables, tableau de bord qualité IA, packaging souverain, interopérabilité encadrée et index de performance.
- Maquette interactive : [`public/maquettes/aerorisq-workspace.html`](../../public/maquettes/aerorisq-workspace.html), accessible dans l'application à l'URL `/maquettes/aerorisq-workspace.html` ou directement en ouvrant le fichier.

## Ce que montre la maquette

- Bascule entre les 4 rôles : **Inspecteur**, **DG ANACIM**, **Admin**, **Invité**.
- Coque commune : barre de contexte, rail latéral, surface centrale, panneau preuves/actions, composeur collant.
- Parcours « PAC → guide institutionnel » avec capacités mobilisées, sources citées, préflight et validation humaine.
- Cockpit stratégique national DG, console de gouvernance admin (catalogue, matrice de capacités, audit), mode invité isolé.
- Accessibilité : navigation clavier, focus visible, rôles ARIA, `aria-live`, contrastes, `prefers-reduced-motion`, cibles lisibles.

## Portée

Cette phase ne modifie **aucun code applicatif** et ne touche pas aux workflows verrouillés (Planning, Surveillance, Écart, Portail exploitant). Elle sert à valider la direction avant l'implémentation des phases B à G.

## Initialisation réelle et tests live

```bash
# Seed idempotent : 9 Skills actifs, 4 Agents L2 actifs, 11 outils MCP lecture seule, flags runtime
npm run aerorisq:seed

# Tests d'intégration réels (Supabase + aérodromes réels GOTT/GOBD/…, IA réelle)
npm run aerorisq:test:live
```

Le seed nécessite `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` et `IA_SKILLS_ENABLED=true` dans `.env.local`.

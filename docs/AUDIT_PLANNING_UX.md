# Planning — audit design & ergonomie des vues

> Workflow verrouillé : seules des corrections de présentation, d'accessibilité et d'ergonomie
> ont été appliquées. Aucune règle de calcul, de permissions ou de création de planning n'a été modifiée.

## Vues examinées
- **Vue Liste** (accordéons par aérodrome) — carte KPI, filtres, recherche, actions.
- **Vue Tableau** (`DataTable` + `PlanningTableColumns`).
- **Vue Calendrier** (FullCalendar, vues Mois / Semaine / Jour / 6 Mois / Année).
- **Vue Gantt** (charge annuelle par inspecteur).
- **Vue Charge** (`WorkloadView` : mois, aérodrome, graphique, détail paginé).
- **Vue Assignation** (`SmartAssignment` : suggestions par inspecteur).
- **Modales** : détails de planning, N+1, suppression, exécution, suggestions IA, feedback.

## Corrections appliquées
### Barre d'outils & sélecteur de vues (`PlanningModule`)
- `Filtres & recherche` renommé **« Vues, filtres & recherche »** (cohérence du contenu).
- Sélecteurs de **vue** et de **visibilité** : `role="group"`, `aria-label`, boutons `type="button"`, `aria-pressed`, icônes `aria-hidden`, libellés explicites.
- Bouton « Suggestions AERORISQ » inactif : vrai `disabled` (au lieu d'un bouton focusable sans action) ; suppression des animations `ping`/`pulse` trop bruyantes.
- Boutons d'action (N+1, retards, reset, export CSV, assistant IA) : `type="button"`, icônes décoratives masquées, état de chargement explicite (« Recherche… »).
- KPI : libellé « Taux d'exécution » et barre `role="progressbar"`.

### Vue Gantt (`PlanningGanttView`)
- **Barres de mission cliquables et accessibles** : `<button>` avec `aria-label` complet, ouverture de la modale de détail (`onSelect` relié à `handleView`), infobulle visible au survol **et au focus clavier**.
- Contraste corrigé sur les barres critiques (texte blanc), badge « Surcharge » apaisé (plus de clignotement).
- Barre de charge `role="progressbar"` avec valeurs ARIA ; pourcentage borné à 100.
- Défilement horizontal sur petits écrans (`min-w-[820px]`), légende et icônes décoratives nettoyées.
- **Lisibilité des missions courtes** : largeur minimale de 44 px (sans déborder de la timeline), colonne de charge élargie avec jours + pourcentage.
- **Suppression des superpositions** : disposition automatique en couloirs (les missions proches/chevauchantes sont empilées sur des lignes distinctes, hauteur de ligne adaptative).

### Vue Charge (`WorkloadView`)
- Suppression du doublon « Mois courant » dans le sélecteur de mois (déjà présent dans la liste).
- Badge de période lisible (« décembre 2026 » au lieu de `2026-12`).
- Graphique doté d'un `role="img"` + résumé textuel pour lecteurs d'écran (le tableau détaillé reste accessible).
- Alertes sans emojis redondants, icônes `aria-hidden`, badge « Surcharge » apaisé, légende accessible.

### Vue Tableau (`PlanningTableColumns`)
- Tous les boutons d'action : `type="button"` et icônes `aria-hidden` (les libellés accessibles existants sont conservés).

### Vue Calendrier (`PlanningCalendarView`)
- Barre d'outils : boutons `type="button"`, sélecteur de période avec `aria-pressed` et libellé périodique `aria-live`.
- Modale de détail : `aria-label` explicite, boutons typés, icônes masquées.
- Conteneur défilable horizontalement sur mobile (`min-w-[720px]`).

### Modales (`PlanningModals`, `PlanningDetailsModal`)
- `type="button"` et `aria-label="Fermer"` sur les croix sans libellé.
- Modale de détails : nom accessible explicite, barres de progression `role="progressbar"`, icônes décoratives masquées.

### Vue Assignation (`SmartAssignment`)
- Boutons d'expansion : `aria-expanded`, `aria-label`, `type="button"`.
- Barres de charge `role="progressbar"` avec nom de l'inspecteur ; bouton suggestion IA nommé ; bouton Assigner typé.

### CSS (`app/globals.css`)
- `.view-toggle` : prise en charge de `aria-pressed="true"` et passage en grille souple sur mobile (flex-wrap, boutons 36 px min).
- **Suggestions AERORISQ** : animation d'attention `.suggestion-attention` (halo pulsé + badge) réintroduite, neutralisée automatiquement si `prefers-reduced-motion` ou animations réduites.
- **Notification in-app actionnable** : quand de nouvelles suggestions AERORISQ sont créées, les administrateurs reçoivent une notification « Suggestions AERORISQ à planifier » ; un clic ouvre le module Planning (`data.module`).
- **Badge latéral** : l'entrée **Planning** de la navigation affiche le nombre de suggestions en attente pour l'admin.

## Points d'amélioration restants (propositions)
1. **Vue Liste** : regrouper les bandeaux d'information (bilan, lecture seule admin, exemptions) dans un accordéon « Aide » pour alléger le haut de page.
2. **Vue Gantt** : permettre le déplacement/redimensionnement des missions directement dans la timeline (admin) et afficher les chevauchements.
3. **Vue Calendrier** : filtre par statut/priorité dédié et export iCal.
4. **Vue Charge** : capacité individuelle par inspecteur (actuellement identique pour tous, jours ouvrés du mois).
5. **Vue Assignation** : rendre les suggestions de score plus lisibles (barre de score + raisons prioritaires) et permettre la prévisualisation du planning avant validation.
6. **Planning N+1** : ajouter un filtre par source (carry-over / certificat / profil) et un compteur d'écarts par proposition.

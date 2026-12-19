# Paramètres — apparence de l'organisation & préférences d'affichage

## Périmètre (Lot 1)
Deux niveaux distincts et volontairement séparés :

1. **Apparence de l'organisation** (admin uniquement)
   - couleur d'accent choisie parmi une palette validée (Ambre ANACIM, Indigo, Violet, Ardoise) ;
   - police de l'interface (Inter + Sora, Sora, police système) ;
   - aperçu en direct, annulation de l'aperçu, retour aux valeurs par défaut, enregistrement explicite ;
   - persistée dans `app_settings` (clé `appearance`), lecture authentifiée, écriture réservée à l'admin (RLS) ; cache localStorage pour un rendu immédiat sans flash.
   - Les couleurs d'état (`danger`, `success`, `warning`, `info`) restent fixes et sémantiques ; les rapports PDF conservent leur mise en page réglementaire.

2. **Préférences d'affichage** (tous les utilisateurs)
   - thème clair / sombre / système (synchronisé avec le sélecteur de l'en-tête) ;
   - taille du texte (Petite / Normale / Grande) ;
   - densité des tableaux (Confortable / Compacte) ;
   - animations réduites ;
   - persistées dans `user_preferences` (une ligne par utilisateur, RLS owner via `get_user_internal_id()`), avec cache localStorage de secours hors-ligne.

## Technique
- `lib/preferences.ts` : types, valeurs par défaut, presets, normalisation, lecture/écriture cache, application des attributs `<html>`.
- `lib/datastore/appSettings.ts` : accès Supabase (`app_settings`, `user_preferences`).
- `components/providers/PreferencesSync.tsx` : hydratation serveur → DOM/cache, persistance du thème après connexion.
- `components/modules/parametres/ParametresModule.tsx` : UI à onglets ARIA (clavier ← → Home End), accessibilité (fieldset/legend, radios natifs, statuts `aria-live`).
- `app/styles/design-system.css` section 28 : tokens par attributs `data-accent`, `data-app-font`, `data-text-size`, `data-density`, `data-reduced-motion`.
- `app/layout.tsx` : script pré-peinture étendu pour appliquer l'apparence et les préférences depuis le cache local.
- `SGDA_v5_FINAL_COMPLET.sql` section 30 : tables `app_settings`, `user_preferences`, triggers, RLS et policies.

## Lot 2 — pilotage (implémenté)
- **Palette d'accent enrichie** : Bleu aviation `#003B71` et Or `#D4AF37` ajoutés aux choix (avec contraste AA renforcé pour le texte or en thème clair).
- **Seuils & poids C1-C5** (`RiskSettingsPanel`) :
  - édition des 5 poids (normalisation automatique à 100) et des 7 seuils (`cSeuils.C1..C5`, alerte immédiate, alerte corrective) avec validation ;
  - persistance dans `ia_thresholds` (`weight_*`, `cSeuils.*`, `scoreAlerte*`) + application immédiate aux contrôleurs `weightController` / `thresholdController` (cache invalidé) ;
  - historique partagé dans `app_settings` (20 dernières modifications) avec motif, auteur, résumé des changements et **restauration** en un clic (confirmée, elle-même historisée) ;
  - audit dans `audit_logs` (module `parametres`).
- **Notifications** (`NotificationsSettingsPanel`) :
  - activation/désactivation globale des canaux email et SMS ;
  - nom d'expéditeur, préfixe de sujet et signature email ;
  - valeurs par défaut strictement neutres = comportement historique inchangé ;
  - appliqués côté serveur par `app/api/notifications/email` et `sms` via `lireParametreServeur` (service role, best-effort, repli neutre si table absente).
- **Modules optionnels** (`ModulesSettingsPanel`) :
  - activation/désactivation de `formation`, `enquetes`, `messagerie`, `charge`, `ml-monitoring`, `agents` ;
  - application réactive à la navigation `AppNav`, à `ActiveModuleRenderer` et à la palette `Ctrl+K` via `lib/modulesSettings.ts` ;
  - les workflows verrouillés (planning, surveillance, écarts, portail exploitant), dashboard, profil de risque et administration ne sont jamais désactivables.
- **Configuration & journal** (`SystemSettingsPanel`) :
  - export JSON des réglages `app_settings` (apparence, notifications, modules, paramètres de risque + historique) — aucune donnée métier ni secret ;
  - import validé avec confirmation, application en base et dans les contrôleurs/caches locaux ;
  - journal des 15 derniers changements de paramètres (audit local + serveur).

## Lot 3 — modules par utilisateur & règles métier (implémenté)
### Modules par utilisateur
- Nouvelle table `user_modules` (section 31 du SQL) : RLS lecture admin/propriétaire, écriture admin.
- Dans **Paramètres > Modules** : sélection d'un utilisateur (recherche), liste des modules autorisés par son rôle
  (catalogue `lib/moduleCatalog.ts`), cases à cocher pour désactiver certains modules pour ce compte uniquement.
- Restriction uniquement (jamais d'élévation au-delà des permissions du rôle) ; `dashboard` et `parametres` sont protégés.
- Appliqué en temps réel à la navigation, au routeur de modules et à la palette `Ctrl+K` via `lib/modulesSettings.ts`
  (liste combinée global + utilisateur, cache localStorage, synchronisation `PreferencesSync`).

### Règles métier (`ReglesMetierPanel`, clé `app_settings.regles_metier`)
Valeurs par défaut strictement identiques aux constantes historiques :
- **Charge de travail** : heures par jour ouvré (7), jours ouvrés/mois pour le Gantt (22), seuil d'alerte charge (80 %),
  seuil de surcharge surveillances/mois (4) — câblés dans `chargeUtils`, `PlanningGanttView`, `anomalies`.
- **Écarts & PAC** : délais par niveau de risque (PAC, régularisation, évaluation PAC, évaluation preuves) —
  câblés dans `ecartsSlice`, `plansActionsUtils`, `AmdecModule` via `getDelaisNiveauxRisqueEcart()`.
- **Profil de risque — calibration** : seuils MAE (10), biais (5), couverture IC95 minimale (85 %) — câblés dans `lib/risque/calibration.ts`.
- **Planification** : anticipation renouvellement certification (120 j) et durée du créneau (5 j) — câblés dans `planningGenerator`.
- Validation, valeur par défaut, audit dans `audit_logs`, export/import inclus dans la configuration.

### Audit des modules clés — pistes de paramétrage restantes
| Module | Déjà paramétrable | Pistes sûres à ajouter plus tard |
|---|---|---|
| Planning | renouvellement certification, charge Gantt | jours fériés / calendrier ouvré, fréquence max par an |
| Surveillance | types de checklist et seuils via `ia_thresholds` | modèles de rapport, délais de transmission |
| Écarts & PAC | délais par niveau de risque | référentiel des libellés / motifs, règles d'escalade |
| Profil de risque | poids C1-C5, seuils d'alerte, calibration | seuils de dérive/CUSUM, horizons de prédiction |
| ML Monitoring | hyperparamètres, modèle actif, auto-entraînement, seuils IA | taille minimale de dataset de benchmark (encadrée) |
| Aérodromes | types/régions/domaines codés dans `lib/config.ts` | référentiel administrable (types, régions, domaines) |
| Charge de travail | heures/jour, jours ouvrés, seuils | temps estimé par type de tâche, capacité par inspecteur |
| Messagerie / notifications | canaux globaux, identité expéditeur | gabarits de messages métier par module |

## Lot 4 — marque PDF, gabarits de messages & référentiel (implémenté)
- **Marque avancée / identité PDF** (`BrandingPdfPanel`, clé `app_settings.branding`) :
  - nom court de l'organisme, deux lignes institutionnelles de page de garde, mention de confidentialité, pied de page complémentaire ;
  - logo PNG/JPEG (≤ 250 Ko) affiché sur la page de garde ;
  - report de la couleur d'accent de l'application sur l'accent des rapports PDF (`ACCENT_PDF_RGB`) ;
  - appliqué dans la bibliothèque PDF commune `lib/services/pdfRapport.ts` (page de garde, signature, pied de page) ;
  - valeurs par défaut strictement identiques à l'en-tête historique.
- **Gabarits de messages métier** (`MessageTemplatesPanel`, clé `app_settings.message_templates`) :
  - surcharge titre/message des 21 notifications centrales de `notificationService` avec variables `{{nom}}` ;
  - champ vide = message par défaut inchangé ; réinitialisation par événement ou globale ;
  - appliqué à l'exécution dans `notify()` avant enrichissement IA.
- **Référentiel régions administrable** (`ReferentielPanel`, clé `app_settings.referentiel`) :
  - liste des régions utilisée par le formulaire aérodrome et les filtres du module Aérodromes ;
  - ajout / retrait, dédoublonnage, validation, valeurs par défaut ;
  - les types d'aérodrome, domaines OACI et catégories SSLIA restent des référentiels techniques (non modifiables ici pour préserver les scores/checklists).
- **Export/import** : les clés `branding`, `message_templates` et `referentiel` sont incluses dans la configuration exportée/importée.

## Points volontairement différés
- **Gestion multi-organismes / multi-départements** : nécessite une refonte du modèle d'autorisations/RLS (rôles par département, portail DG lecture seule, circuit d'instruction complet). Conformément à `AGENTS.md`, ce chantier architectural n'est pas lancé sans validation métier explicite ; l'identité visuelle par organisme est déjà couverte par `branding`.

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

## Points restant (itération suivante)
- marque avancée (logo, en-tête/pied des rapports) en coordination avec la chaîne PDF ;
- éditeur de gabarits de messages métier (contenu des alertes/notifications) module par module ;
- gestion multi-organismes / multi-départements des paramètres.

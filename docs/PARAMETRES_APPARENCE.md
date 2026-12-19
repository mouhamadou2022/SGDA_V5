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

## Points restant pour le Lot 2
- seuils / poids C1-C5 avec historique et rollback ;
- notifications & modèles de messages ;
- activation/désactivation des modules optionnels par rôle (sans toucher aux workflows verrouillés) ;
- journal des changements de paramètres, export/import de configuration ;
- marque avancée (logo, en-tête/pied des rapports) en coordination avec la chaîne PDF.

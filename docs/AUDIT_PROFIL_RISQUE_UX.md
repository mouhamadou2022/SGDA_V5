# Profil de Risque — audit UX / UI / accessibilité

> Module cœur du système : un niveau élevé de complexité est acceptable **à condition**
> que l'essentiel reste immédiatement lisible et que tout soit accessible au clavier
> et au lecteur d'écran.

## 1. Points forts
- Séparation claire des rôles : DG → `DecisionTab`, inspecteur/admin → 4 onglets, exploitant → vue dédiée.
- Divulgation progressive (`CollapseSection`) : blocs experts repliés pour l'inspecteur, dépliés pour l'admin.
- Nombreux textes en langage clair et fallbacks déterministes (pas d'écran vide si l'IA est indisponible).
- Design cohérent avec le design system premium.

## 2. Corrections appliquées — Lot 18a (accessibilité)
- **Onglets principaux** : `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `role="tabpanel"`, `aria-labelledby`, navigation clavier `←` `→` `Home` `End`.
- **Cartes cliquables** : `RiskCard` et carte « Profil non calculé » accessibles au clavier (`role="button"`, `tabIndex`, `onKeyDown`, `aria-label`) ; bouton interne redondant retiré de l'ordre de tabulation.
- **CollapseSection** : `aria-expanded` et `aria-controls`.
- **Actions** : `aria-pressed` sur les filtres, `aria-label` sur le bouton de statut, statut annoncé (`aria-live`), barre de progression `role="progressbar"`.
- **Modèles d'analyse** : `aria-pressed` sur les cartes de modèles, barre de pertinence `role="progressbar"`.
- **Analyse comparative** : bouton liste/grille nommé, tendances lisibles par lecteur d'écran (`sr-only`), colonne Actions nommée, barre de score accessible.
- **Synthèse** : jauge SVG avec `role="img"` et libellé complet, barre de confiance `role="progressbar"`, libellés `Prédiction 3 mois` / `6 mois` au lieu de `P3m` / `P6m`.
- **Chargements IA** : zones de statut `role="status"` / `aria-live="polite"`.

## 3. Corrections appliquées — Lot 18b (ergonomie)
- **Statuts du plan d'action persistés** en `localStorage`, indexés par aérodrome et version de profil (`computed_at`) : plus de perte au rechargement ou au changement d'onglet.
- **Erreur AERORISQ** : message utilisateur au lieu de « Vérifiez que la clé API Groq est configurée ».
- **Calibration** : confirmation obligatoire avant « Effacer » (modale partagée), mention explicite que feedbacks/corrections sont locaux au navigateur.
- **Rôle exploitant** : détection par rôle et non plus par la simple présence d'un `aerodrome_id` (un admin/inspecteur rattaché à un aérodrome garde sa vue complète).
- **Libellés neutres** : « Points de vigilance », « Plan d'action » ne mentionnent plus « inspecteur » pour l'admin ; le bloc feedback est réservé aux inspecteurs.
- **Mobile** : en-tête de détail en `flex-wrap`.
- **Contenu** : corrections d'accents et de libellés (`modèles`, `Vérification recommandée`, `Échéance`, `Action recommandée`, `Sélectionnée`, « Points de vigilance prioritaires »).

## 4. Corrections appliquées — Lot 18c (hiérarchie, rôles & lisibilité)
- **Bandeau d'orientation par rôle** dans `RisqueModule` :
  - admin : supervision des modèles, qualité des données, calibration, analyses expertes dépliées ;
  - inspecteur : essentiel terrain (score, points de vigilance, recommandation, actions), analyses avancées accessibles dans « Pour aller plus loin ».
- **Titres de sections adaptés au rôle** :
  - admin → « Vue experte — modèles, dérive & explicabilité » ;
  - inspecteur → « Pour aller plus loin — analyses avancées » ;
  - Diagnostic → « Analyses expertes — dépendances, variabilité, pires cas » ;
  - Anticipation → « Pour aller plus loin — prédictions, scénarios & jumeau numérique » ;
  - Actions → « Thompson Sampling (expert) ».
- **Glossaire repliable** `GlossaireRisque` : explique score, C1-C5, tendance, prédictions, IC95, confiance, HMM, EVT, survie/Hazard 90j, SHAP, dérive, Hawkes, Thompson Sampling, R²/MAE, AMDEC/Bow-Tie/FTA.
- **Recommandation du jour** : boutons « Pourquoi ? » et références avec `aria-expanded` et `type="button"`.
- **Explication du statut des modèles** : chargement annoncé (`role="status"` / `aria-live`).

## 5. Corrections appliquées — Lot 18d (persistance partagée)
- **Synchronisation Supabase** des feedbacks inspecteur et des corrections de calibration :
  - nouvelles tables `feedback_inspecteur` et `correction_modele` (section 29 de `SGDA_v5_FINAL_COMPLET.sql`), indexées, avec RLS ;
  - nouveau domaine datastore `lib/datastore/feedbackRisque.ts` (fetch / upsert / suppression) ;
  - `FeedbackSection` et `CalibrationPanel` lisent et écrivent désormais sur le serveur partagé, avec **cache localStorage conservé en secours hors-ligne** ;
  - statuts de synchronisation annoncés (`role="status"` / `aria-live="polite"`) : synchronisé, en cours, ou conservé localement si le serveur est indisponible ;
  - suppression des feedbacks de calibration confirmée par modale et propagée au serveur.
- **RLS** : lecture admin / inspecteur / DG ANACIM (et exploitants pour leur aérodrome), écriture feedback par l'inspecteur auteur ou un admin, écriture des corrections réservée à l'admin.

## 6. Points restant à traiter (prochaine itération UX)
1. **Groupement des appels IA** / cache par profil pour réduire les chargements multiples sur un même écran.
2. **Contrôle visuel mobile et contraste** sur les onglets et les cartes denses (garde-fous CSS déjà ajoutés).
3. **Validation métier** du vocabulaire et des parcours par rôle (admin / inspecteur) avec l'ANACIM.

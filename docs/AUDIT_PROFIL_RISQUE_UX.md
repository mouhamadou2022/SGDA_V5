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

## 4. Points restant à traiter (prochaine itération UX)
1. **Hiérarchie / densité** : définir une vue « Essentiel » par défaut (score + tendance, points de vigilance, 3 actions) et reléguer les modèles avancés derrière un onglet ou panneau « Expert ».
2. **Glossaire** : expliquer `HMM`, `EVT`, `SHAP`, `R²`, `IC95`, `MAE`, `Hawkes`, `Thompson Sampling`, `C1-C5`.
3. **Synchronisation Supabase** des feedbacks inspecteur et corrections de calibration (actuellement locaux au navigateur) — décision produit à valider.
4. **Groupement des appels IA** / cache par profil pour réduire les chargements multiples sur un même écran.
5. **Contrôle visuel mobile et contraste** sur les onglets et les cartes denses.

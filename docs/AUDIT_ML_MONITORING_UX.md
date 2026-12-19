# Monitoring ML — audit UX / UI / accessibilité

> Module d'analyse réservé à l'admin et à l'inspecteur. L'admin supervise les modèles et
> la calibration ; l'inspecteur doit pouvoir lire en quelques secondes le niveau de
> fiabilité des suggestions IA sans être noyé par les actions techniques.

## 1. Corrections appliquées — Lot ML-1 (rôles, lisibilité, accessibilité)

### Orientation par rôle
- **Bandeau d'orientation** en tête de module :
  - admin : périmètre de supervision (benchmark, entraînement, modèle actif, calibration) ;
  - inspecteur : lecture seule, actions techniques réservées à l'administrateur.
- **Synthèse « indicateurs clés »** (3 cartes) adaptée au rôle :
  - commune : modèle actif, fiabilité des suggestions IA ;
  - admin : alertes de recalibrage en attente ;
  - inspecteur : maturité de l'inspecteur virtuel.
- **Glossaire repliable** `GlossaireML` : accuracy, precision, recall, F1, ROC-AUC, Brier/ECE, RF, XGBoost/LightGBM/CatBoost, MLP, MAE, biais, overfitting, dataset, A/B testing, PAC Learning, Thompson Sampling, Ollama, boucles d'apprentissage.
- Descriptions et états vides adaptés au rôle (le benchmark ne demande plus à un inspecteur de le lancer lui-même).

### Garde-fous et confirmations
- Actions destructives protégées par la **modale de confirmation partagée** (`confirmDialog`) :
  - réinitialisation de l'apprentissage AERORISQ ;
  - réinitialisation des modèles avancés ;
  - réinitialisation de l'historique des tests A/B.
- Libellé `aria-label` corrompu du sélecteur d'intervalle d'entraînement corrigé.
- Libellés clarifiés : « Variables les plus influentes », « Graphe de dépendances », « Confiance ».

### Accessibilité
- Boutons : `type="button"`, icônes décoratives `aria-hidden="true"`, noms accessibles explicites pour les actions compactes (« Réinit. »).
- Tableau benchmark : nom accessible sur chaque radio de sélection du modèle actif ; mention `sr-only` du meilleur score ; statuts d'état vide `role="status"`.
- Barres de progression : `role="progressbar"` + `aria-label` / `aria-valuemin` / `aria-valuemax` / `aria-valuenow` (variables influentes, pertinence des agents, maturité par capacité, compteur d'échantillons terrain).
- Alertes d'import/export/benchmark annoncées (`role="alert"` / `role="status"` et `aria-live`).
- Historique des entraînements : erreur de chargement/export gérée avec message `role="alert"`, bouton d'actualisation nommé, chargement annoncé.
- Libellés d'engins normalisés dans les textes et les `aria-label` (« Profil risque », « Conformité », etc.).

## 2. Points restant à traiter (prochaine itération)
1. Contrôle visuel mobile des tableaux denses (benchmark, historique) sur petits écrans.
2. Validation métier du vocabulaire technique avec les utilisateurs admin / inspecteur.

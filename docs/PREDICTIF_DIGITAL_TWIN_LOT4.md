# Lot 4 — Prédictif & Digital Twin

> Objectif : renforcer le volet prédictif et le jumeau numérique **sans créer
> aucun nouveau modèle**. Toutes les projections et validations réutilisent les
> moteurs déjà présents dans le dépôt.

## 1. Analyse préalable de l’existant (à ne pas dupliquer)

Déjà présents et conservés tels quels :

- `lib/risque.ts` → `computeProfilPredictions` (ensemble régression linéaire +
  EWMA, intervalles 95 %, confiance) et `predictWithEnsemble` ;
- `lib/risque/modelSynthesis.ts` → consensus des 12 modèles (C1-C5, HMM, survie,
  EVT, Bayes, copules, Hawkes, NegBin, prédiction incidents, etc.) ;
- `lib/ia/engines/modelOrchestrator.ts` → sélection parmi 11 modèles existants ;
- `lib/risque/scenarios.ts` → 4 scénarios what-if (optimiste, réaliste,
  pessimiste, catastrophe) ;
- `lib/ia/digitalTwin.ts` + `components/modules/profil-risque/JumeauNumeriqueCard.tsx`
  → jumeau numérique existant (leviers C1-C5, actions correctives, projection) ;
- `lib/ia/predictionLearning.ts` → vérification des prédictions et métriques
  MAE/biais ;
- `lib/risque/modelEvaluator.ts`, `lib/risque/calibration.ts`,
  `StatutModelesExplication`, `ModeleDetailsAvances` → évaluation/affichage.

## 2. Ajouts du Lot 4

### 2.1 Digital Twin enrichi (`lib/ia/digitalTwin.ts`)

`simulerJumeauNumerique` expose désormais :

- `predictionPhysique` : projection du moteur existant
  `computeProfilPredictions` sur l’état physique ;
- `predictionJumeau` : projection du **même** moteur avec le score jumeau
  (what-if), en ajoutant un point virtuel du jour ;
- `selectionModele` : résultat de `modelOrchestrator.selectModel` sur le profil
  existant (aucune liste de modèles dupliquée).

Nouvelle fonction `construireProjectionPredictive(etat)` : compare horizon par
horizon (3/6/12 mois) le score physique et le score jumeau, avec intervalles
IC95 quand disponibles.

### 2.2 Backtest prédictif honnête (`lib/ia/predictiveValidation.ts`)

`construireValidationPredictive(historique)` :

- canonicalise l’historique quotidien (fonction existante) ;
- pour chaque point, prédit 3m/6m avec `computeProfilPredictions` en n’utilisant
  que l’information disponible à cette date (walk-forward) ;
- compare aux réalisations via `verifierPredictions` et `agregerMetriques`
  (réutilisation de `predictionLearning`) ;
- retourne MAE, biais et couverture empirique IC95 par horizon ;
- retourne un avertissement explicite si l’historique est trop court — aucun
  chiffre inventé.

### 2.3 Interface (`JumeauNumeriqueCard.tsx`)

Ajout dans la carte existante (donc visible dans `AnticipationTab` et
`EvolutionRisque`) :

- panneau **Projection des modèles existants — physique → jumeau** (3/6/12 mois
  + IC95 + delta) ;
- affichage du modèle recommandé par `modelOrchestrator` ;
- panneau **Fiabilité prédictive — backtest de l’historique** (MAE, biais, n,
  couverture IC95) ou message d’historique insuffisant.

Aucun workflow n’est modifié : le jumeau reste en lecture seule et les leviers
ne touchent pas aux données persistées.

## 3. Tests

`lib/__tests__/predictiveValidation.test.ts` couvre :

- historique court → avertissement, aucun chiffre inventé ;
- backtest walk-forward → métriques numériques cohérentes (MAE ≥ 0, couverture
  0-100, n > 0) ;
- déduplication quotidienne ;
- Digital Twin : `predictionPhysique` égale exactement le résultat de
  `computeProfilPredictions`, `selectionModele` égale exactement
  `modelOrchestrator.selectModel` ;
- impact des leviers sur la projection, sans réseau.

Les tests existants `digitalTwin.test.ts` et `profilPredictions.test.ts` restent
verts.

## 4. Limites connues

- Le backtest porte sur l’historique local du profil ; il ne remplace pas
  l’évaluation continue serveur `prediction_suivi` / `evaluer-predictions`.
- Les projections restent des estimations statistiques : elles ne constituent
  pas une décision réglementaire et restent soumises à validation humaine.
- Aucune table SQL supplémentaire n’est nécessaire pour ce lot.

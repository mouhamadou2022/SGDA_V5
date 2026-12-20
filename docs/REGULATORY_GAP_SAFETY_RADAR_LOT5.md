# Lot 5 — Regulatory Gap Analyzer & Safety Radar

> Objectif : compléter la plateforme avec deux modules d'aide à la décision
> (couverture réglementaire et radar de signaux de sécurité) en réutilisant
> strictement les référentiels, moteurs et modèles existants.

## 1. Vérification de l'existant (réutilisation sans duplication)

### Regulatory Gap Analyzer
Réutilise :
- `DOMAINES_INDIVIDUELS` / `DOMAINES_SURVEILLANCE` (`lib/domaines`) ;
- `DOMAINE_DOCUMENTS`, `HELISTATION_MAPPING`, `getMappingForDomaine` (`lib/kitDocMapping`) ;
- `besoinRegenererExtraits` (`lib/ia/rag/reglementaireRag`) pour les extraits pauvres ;
- `complianceEngine` (`lib/ia/engines/complianceEngine`) pour les points bloquants ;
- `OACI_URGENCY_MAP` / `getOACIRiskLevel` (`lib/risque/oaciReference`) pour l'urgence OACI des écarts sans référence.

Le moteur existant `checklistVerificationEngine` (gaps document → items de
checklist via LLM) reste intact ; le Gap Analyzer ajoute une analyse
**corpus-level déterministe** (documents / domaines / chapitres / surveillance /
écarts), sans nouveau prompt ni appel LLM.

### Safety Radar
Réutilise :
- `synthetiserModeles` (`lib/risque/modelSynthesis`, 12 modèles existants) ;
- `complianceEngine` ;
- `computeHealthIndex` (`lib/ia/healthIndex`) ;
- `construireGrapheOaci` / Bow-Tie (`lib/ia/oaciGraph`, `lib/risque/bowTieEngine`) ;
- les métriques déjà calculées dans `ProfilRisque` : prédictions 3/6/12 mois,
  intervalles, prédictions d'incidents, HMM, EVT, bayésien/cygne noir,
  alerte proactive (`computeProactiveAlert`), qualité des données ;
- le critère de gap de surveillance de `vigieRisque` (> 12 mois).

Aucun nouveau modèle n'est défini.

## 2. Regulatory Gap Analyzer (`lib/ia/regulatoryGapAnalyzer.ts`)

`analyserGapsReglementaires(input)` retourne :

- `domaines` : pour chacun des 9 domaines, documents actifs, chapitres attendus
  vs couverts, taux de couverture documentaire, dernière surveillance, écarts
  ouverts/critiques ;
- `scoreCouvertureDocumentaire`, `scoreCouvertureSurveillance`, `scoreGlobal` ;
- `documentsObsoletes`, `documentsEnRevision`, `documentsSansTexte`,
  `documentsExtraitsPauvres` ;
- `ecartsSansReference` (écarts ouverts sans référence réglementaire) ;
- `pointsBloquantsConformite` (via `complianceEngine`) ;
- `recommandations` priorisées (`critique` → `basse`), avec domaine et action ;
- `synthese` déterministe.

Fonction pure, sans réseau ni écriture.

### Interface
`components/modules/kit-inspecteur/GapReglementaireCard.tsx`, intégrée à
l'onglet Documents du Kit Inspecteur : sélection du périmètre aérodrome,
scores, couverture par domaine, écarts sans référence, recommandations.

## 3. Safety Radar (`lib/ia/safetyRadar.ts`)

`evaluerRadarSecurite(input)` agrège les signaux en alertes priorisées :

- **risque** : score global critique/dégradé/sous vigilance ;
- **conformité** : écarts critiques, points bloquants, volume d'écarts ouverts ;
- **prédictif** : alerte proactive, vitesse de dégradation, projection 3 mois,
  probabilité d'incident, transition HMM, cygne noir / queue lourde EVT ;
- **modèles** : divergence entre modèles ou confiance ensemble faible ;
- **surveillance** : absence ou ancienneté (> 12 mois) de surveillance ;
- **données** : `qualityScore` faible ;
- **barrières** : barrières Bow-Tie à efficacité < 50 % (graphe OACI).

Chaque alerte possède un identifiant stable, une famille, un niveau, un score
0-100, la preuve chiffrée, la source modèle, une action recommandée, un horizon
et `validationHumaineRequise: true`.

Sortie : `indiceVigilance` (0-100), `niveauGlobal`, `alertes` triées,
`repartition` par famille, `healthIndex`, `diagnosticModeles`, `synthese`.

### Interface
`components/modules/profil-risque/SafetyRadarCard.tsx`, intégrée à `SyntheseTab`
(onglet Synthèse du profil de risque). Lecture seule ; aucune notification ni
écriture automatique.

## 4. Tests

`lib/__tests__/lot5.test.ts` couvre :
- gap analyzer : documents actifs/manquants/obsolètes/sans texte, chapitres,
  couverture surveillance, écarts sans référence, points bloquants, extraits
  pauvres, recommandations ;
- safety radar : agrégation multi-familles, priorisation, preuves, validation
  humaine, profil sain sans alerte critique, cohérence de la répartition.

## 5. Limites / suites

- Le Safety Radar est calculé côté client à partir de l'état réel du store ; il
  ne persiste pas encore d'acquittement/clôture en base (le slice
  `proactiveAlerts` existant reste inchangé).
- Les recommandations sont déterministes : aucune sanction, certification,
  homologation ou clôture n'est décidée automatiquement.
- Le Gap Analyzer mesure une couverture déclarative (mappings + extraits) et ne
  remplace pas une revue humaine du texte réglementaire.

# Parcours de carrière des inspecteurs (nomination)

## Principe métier

- Un inspecteur a **un seul domaine d'inspection fixe** parmi 4 : **Exploitation**, **SLI-RA**, **Génie civil**, **Génie électrique** (le risque animalier est rattaché à SLI-RA).
- Sa carrière est **verticale dans ce domaine** :
  **Cadre technique → Inspecteur stagiaire → Inspecteur titulaire → Inspecteur principal**.
- Chaque passage de grade est une **nomination** prononcée après validation d'exigences
  (formations théoriques et pratiques, expérience, missions) et passage éventuel devant
  la commission de sélection / décision du Directeur général / prestation de serment.

## Règles par défaut (documents ANACIM)

Sources :
- *Conditions et modalités pratiques de sélection, de nomination, de formation et d'emploi
  de l'Inspecteur de l'Aviation civile du Sénégal* — 2e édition, novembre 2018.
- *Programme de formation inspecteur AGA* — avril 2016, amendé janvier 2019.

### Cadre technique → Inspecteur stagiaire

- Formation théorique initiale validée :
  1. Familiarisation en entreprise (1 semaine) ;
  2. Familiarisation dans le domaine de l'inspection AGA (1 mois) ;
  3. Cours d'inspecteur aérodrome (AGA) (2 à 3 semaines) ;
  4. Procédures de vérification et mise en application de la réglementation (5 jours) ;
  5. Cours SSP / SMS (10 jours) ;
  6. Techniques d'audit réglementaire (5 jours).
- Nomination par décision du Directeur général.

### Inspecteur stagiaire → Inspecteur titulaire

- Formation en cours d'emploi **FCE / OJT** (stage pratique de 4 mois, niveaux I à III,
  encadré par un Inspecteur principal, rapport et avis motivé) ;
- Passage devant la **commission de sélection** des inspecteurs ;
- **Prestation de serment** ;
- Décision / visa du Directeur général.

### Inspecteur titulaire → Inspecteur principal

- **5 années d'expérience** dans le grade d'Inspecteur titulaire ;
- Retenu par la **commission de sélection** ;
- Décision / visa du Directeur général.

### Maintien des compétences (formation périodique)

- Formations de base : périodicité **3 ans** (Cours inspecteur AGA, Procédures de mise en
  application, SSP/SMS, Techniques d'audit).
- Formations spécialisées par sous-domaine AGA : périodicité **5 ans**
  (Génie civil, Génie électrique, SLI-RA, Exploitation).

## Paramétrage (documents vivants)

Le référentiel est modifiable par un administrateur dans
**Paramètres → Règles métier → Parcours de carrière des inspecteurs**.

Il est stocké dans `app_settings` (clé `carriere_inspecteur`) avec cache local, et inclus
dans l'export/import de configuration. On peut y modifier :

- l'ancienneté minimale et le nombre minimal de missions par passage ;
- les actes officiels requis (commission, visa DG, serment) ;
- la liste des formations exigées par passage : libellé, type théorique/pratique,
  mots-clés recherchés dans le titre des formations, domaines ciblés, note minimale,
  durée de validité, activation/désactivation ;
- les modules de maintien des compétences et l'option « bloquer la nomination si un
  recyclage est expiré ».

Les formations sont rapprochées des exigences par **mots-clés insensibles aux accents et à
la casse** dans le titre, en ne retenant que les formations `terminée` où l'inspecteur est
participant, avec la note minimale demandée. Un module sans mot-clé ni domaine est refusé
à l'enregistrement.

## Données et persistance

- `inspecteurs.date_nomination_grade` : date de nomination au grade actuel
  (utilisée pour l'ancienneté dans le grade ; à défaut, la création de la fiche sert
  d'estimation et l'écran l'indique).
- `inspecteurs.historique_carriere` : journal JSON des nominations enregistrées.
- Sections SQL 32 (carrière) et 33 (normalisation des domaines des inspecteurs) de `SGDA_v5_FINAL_COMPLET.sql`.
- Le sous-onglet **Suggestions** du module Formation s'appuie sur ce parcours : formations manquantes/expirées pour la prochaine nomination, recyclages du maintien des compétences du domaine et veille OACI.
- La nomination enregistrée depuis la matrice met à jour le grade, la date et l'historique,
  et écrit une entrée dans le journal d'audit. L'éligibilité calculée reste **indicative** :
  la nomination demeure un acte officiel.

## Moteur

`lib/parametres/carriereInspecteur.ts` expose `evaluerParcoursCarriere()` qui calcule pour
chaque inspecteur : grade actuel, étape suivante, exigences validées/expirées/manquantes,
conditions d'ancienneté et de missions, actes officiels et état du maintien des compétences.

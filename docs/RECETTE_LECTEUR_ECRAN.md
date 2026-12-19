# Recette lecteur d'écran — SGDA V5

> **Objet** : valider manuellement l'accessibilité réelle des 4 workflows verrouillés
> (Planning → Surveillance → Écart → Portail exploitant) avec un lecteur d'écran.
>
> **Statut** : à remplir par le testeur (humain). Les vérifications automatiques
> (`typecheck`, tests, build) sont déjà vertes mais ne remplacent pas l'écoute réelle.

---

## 1. Prérequis

| Élément | Valeur attendue |
|---|---|
| Système | Windows 10 / 11 (ou macOS avec VoiceOver) |
| Navigateur | Microsoft Edge ou Google Chrome (dernière version) |
| Lecteur d'écran | **NVDA** gratuit — https://www.nvaccess.org/download/ |
| Clavier | Navigation **sans souris** obligatoire |
| Comptes de test | 1 compte inspecteur/admin + 1 compte exploitant |
| Données | 1 surveillance existante avec checklist, 1 écart à rédiger, 1 brouillon d'écart à retrouver |
| Durée estimée | 30 à 45 min par workflow, soit ~2 h au total |

### Réglages NVDA conseillés

1. Lancer NVDA, puis ouvrir le **Visionneuse de parole**
   (`NVDA + N` → Outils → Visionneuse de parole) pour garder une trace écrite de ce qui est lu.
2. Désactiver la souris ou la mettre de côté : **tout doit être faisable au clavier**.
3. Touches utiles :
   - `Tab` / `Maj + Tab` : élément suivant / précédent
   - `Entrée` ou `Espace` : activer
   - `Échap` : fermer une modale / annuler
   - `Flèches` : se déplacer dans un groupe, une liste ou un tableau
   - `NVDA + T` : lire le titre de la fenêtre
   - `NVDA + B` : lire le contenu de la fenêtre active
4. Tester aussi avec **`prefers-reduced-motion`** activé (Paramètres Windows → Animation désactivée)
   au moins une fois : l'application doit rester utilisable, sans animation gênante.

### Vocabulaire de gravité

| Niveau | Définition |
|---|---|
| **Bloquant** | Impossible de réaliser l'action au clavier ou sans voir l'écran |
| **Majeur** | L'action est possible mais une information essentielle n'est pas annoncée / est ambiguë |
| **Mineur** | Annonce imprécise, ordre de focus perfectible, libellé peu clair |
| **Confort** | Amélioration souhaitable sans impact sur la réalisation de la tâche |

---

## 2. Contrôles transverses à faire sur chaque écran

Cocher au fur et à mesure :

- [ ] Le **titre de page / de section** est annoncé clairement à l'ouverture.
- [ ] L'ordre de tabulation suit l'ordre visuel et logique.
- [ ] Le **focus clavier reste visible** à chaque étape.
- [ ] Chaque champ a un **label lu** avec son nom, son type et son état (obligatoire, erreur…).
- [ ] Les **messages d'erreur** sont annoncés et reliés au bon champ (`aria-invalid` + message).
- [ ] Les **boutons icônes** ont un nom compréhensible (pas de « bouton » sans libellé).
- [ ] Les **modales** : titre annoncé, focus piégé dans la modale, `Échap` ferme, le focus revient au bouton d'origine.
- [ ] Les **chargements / synchronisations** sont annoncés sans couper la parole en boucle.
- [ ] Les **tableaux** : en-têtes associés aux cellules, lecture cohérente ligne par ligne.
- [ ] Aucune information portée **uniquement par la couleur**.
- [ ] Aucun **piège clavier** (on peut toujours sortir d'un élément).
- [ ] Le **zoom navigateur à 200 %** reste lisible et utilisable.
- [ ] Les **brouillons** survivent au rechargement de la page.

---

## 3. Workflow 1 — Planning : créer / planifier une surveillance

**Objectif** : créer une surveillance planifiée de bout en bout au clavier avec NVDA.

| # | Action clavier | Attendu (annonce / comportement) | OK | KO | Notes |
|---|---|---|---|---|---|
| 1.1 | Se connecter puis ouvrir le module **Planning** via le menu latéral | Le titre « Planning des Surveillances » est annoncé, le focus est compréhensible | ☐ | ☐ | |
| 1.2 | Parcourir les filtres et la liste des plannings avec `Tab` / flèches | Filtres nommés, badges et statuts lus clairement | ☐ | ☐ | |
| 1.3 | Activer le bouton de création / planification d'une surveillance | La modale ou le formulaire s'ouvre ; titre et sous-titre annoncés | ☐ | ☐ | |
| 1.4 | Remplir les champs obligatoires (aérodrome, type, dates, priorité) | Chaque label est lu, le format attendu est compréhensible | ☐ | ☐ | |
| 1.5 | Valider avec un champ obligatoire vide | Le message d'erreur est annoncé et le focus revient / reste sur le champ concerné | ☐ | ☐ | |
| 1.6 | Corriger et valider le formulaire | Confirmation de sauvegarde annoncée ; la nouvelle surveillance apparaît dans la liste | ☐ | ☐ | |
| 1.7 | Fermer une modale avec `Échap` | La modale se ferme, le focus revient au bouton d'ouverture | ☐ | ☐ | |
| 1.8 | Recharger la page (`F5`) et retrouver la surveillance | La surveillance planifiée est toujours visible et lisible | ☐ | ☐ | |

**Verdict workflow 1** : ☐ Conforme  ☐ Conforme avec réserves  ☐ Non conforme

---

## 4. Workflow 2 — Surveillance : ouvrir et dérouler la checklist

**Objectif** : ouvrir une surveillance existante et renseigner la checklist entièrement au clavier.

| # | Action clavier | Attendu (annonce / comportement) | OK | KO | Notes |
|---|---|---|---|---|---|
| 2.1 | Ouvrir le module **Surveillance** et sélectionner une surveillance | Titre du module puis nom / référence de la surveillance annoncés | ☐ | ☐ | |
| 2.2 | Ouvrir la **checklist** de la surveillance | Titre de la page, progression et première section lus clairement | ☐ | ☐ | |
| 2.3 | Parcourir les items avec `Tab` et les flèches | Chaque item : intitulé, référence, état (conforme / non conforme / observation) | ☐ | ☐ | |
| 2.4 | Renseigner un résultat (SA / NS / observation) | Le changement d'état est annoncé (coché, sélectionné, validé) | ☐ | ☐ | |
| 2.5 | Saisir une observation dans un champ texte | Le label du champ et son contenu sont compréhensibles | ☐ | ☐ | |
| 2.6 | Tester une zone repliable (`détails` / accordéon) | L'état ouvert/fermé est annoncé, le contenu est accessible au clavier | ☐ | ☐ | |
| 2.7 | Signer / sauvegarder la checklist | Message de confirmation annoncé ; aucun piège clavier dans la modale de signature | ☐ | ☐ | |
| 2.8 | Revenir à la liste des surveillances | Le focus revient proprement, l'état de la surveillance est à jour | ☐ | ☐ | |

**Verdict workflow 2** : ☐ Conforme  ☐ Conforme avec réserves  ☐ Non conforme

---

## 5. Workflow 3 — Écart : rédiger un écart avec l'IA et retrouver le brouillon

**Objectif** : rédiger un écart sur une surveillance (écarts standards et écarts SGS),
sauvegarder, recharger et vérifier que les brouillons réapparaissent.

**Accès** : module Surveillance → surveillance concernée → pages
`/surveillance/<id>/ecarts` et `/surveillance/<id>/ecarts/sgs`.

### 5.1 Écarts standards

| # | Action clavier | Attendu (annonce / comportement) | OK | KO | Notes |
|---|---|---|---|---|---|
| 3.1 | Ouvrir la page **Écarts** de la surveillance | Titre de page et contexte de la surveillance annoncés | ☐ | ☐ | |
| 3.2 | Parcourir les écarts existants et les actions disponibles | Chaque carte / ligne : référence, libellé, statut, niveau de risque lisibles | ☐ | ☐ | |
| 3.3 | Rédiger un nouvel écart (ou reprendre un brouillon) | Les champs obligatoires sont nommés et compréhensibles | ☐ | ☐ | |
| 3.4 | Déclencher / utiliser la **suggestion IA AERORISQ** | La suggestion est annoncée sans voler le focus ; on peut l'accepter ou l'ignorer | ☐ | ☐ | |
| 3.5 | Tester un champ obligatoire vide | L'erreur est annoncée et associée au champ fautif | ☐ | ☐ | |
| 3.6 | Sauvegarder / enregistrer l'écart | Confirmation annoncée, statut mis à jour | ☐ | ☐ | |
| 3.7 | **Recharger la page (`F5`)** | Le brouillon / l'écart réapparaît et reste modifiable | ☐ | ☐ | |
| 3.8 | Ouvrir une modale de détail / évaluation puis `Échap` | Titre lu, focus piégé, fermeture et retour du focus corrects | ☐ | ☐ | |

### 5.2 Écarts SGS

| # | Action clavier | Attendu (annonce / comportement) | OK | KO | Notes |
|---|---|---|---|---|---|
| 3.9 | Ouvrir la page **Écarts SGS** | Titre et contexte SGS annoncés clairement | ☐ | ☐ | |
| 3.10 | Parcourir les questions / constats SGS | Libellés, réponses et états sont lus dans un ordre logique | ☐ | ☐ | |
| 3.11 | Rédiger / enregistrer un constat SGS | Les boutons d'action sont nommés, la sauvegarde est confirmée | ☐ | ☐ | |
| 3.12 | **Recharger la page (`F5`)** | Le brouillon SGS réapparaît correctement | ☐ | ☐ | |

**Verdict workflow 3** : ☐ Conforme  ☐ Conforme avec réserves  ☐ Non conforme

---

## 6. Workflow 4 — Portail exploitant : vues accessibles et cohérentes

**Objectif** : vérifier que le portail exploitant est entièrement navigable et cohérent au lecteur d'écran.

| # | Action clavier | Attendu (annonce / comportement) | OK | KO | Notes |
|---|---|---|---|---|---|
| 4.1 | Se connecter avec un compte exploitant | Le tableau de bord exploitant s'ouvre ; titre et rôle annoncés | ☐ | ☐ | |
| 4.2 | Parcourir le menu latéral avec `Tab` | Chaque entrée du menu est nommée, l'entrée active est identifiable | ☐ | ☐ | |
| 4.3 | Ouvrir le tableau de bord exploitant | Les KPI importants sont lisibles avec leur libellé et leur valeur | ☐ | ☐ | |
| 4.4 | Ouvrir **Mes écarts** / la liste des écarts | Filtres, cartes et statuts compréhensibles ; aucune info uniquement par couleur | ☐ | ☐ | |
| 4.5 | Ouvrir **Mon planning** ou **Événements** | Titre, dates, statuts et actions sont lus correctement | ☐ | ☐ | |
| 4.6 | Parcourir un tableau de données (s'il y en a un) | En-têtes lus, navigation ligne / colonne cohérente | ☐ | ☐ | |
| 4.7 | Ouvrir une fiche / modale de détail puis `Échap` | Focus piégé, fermeture correcte, retour au déclencheur | ☐ | ☐ | |
| 4.8 | Se déconnecter | L'atterrissage / retour à la connexion fonctionne ; le focus et les annonces restent propres | ☐ | ☐ | |

**Verdict workflow 4** : ☐ Conforme  ☐ Conforme avec réserves  ☐ Non conforme

---

## 7. Journal des anomalies

À remplir pendant les tests (une ligne par anomalie) :

| ID | Workflow / écran | Action effectuée | Attendu | Constaté (parole NVDA ou comportement) | Gravité | Capture / lien |
|---|---|---|---|---|---|---|
| A-01 | | | | | | |
| A-02 | | | | | | |
| A-03 | | | | | | |
| A-04 | | | | | | |
| A-05 | | | | | | |
| A-06 | | | | | | |
| A-07 | | | | | | |
| A-08 | | | | | | |

**Mémo de saisie** : reproduire l'anomalie **2 fois** si possible, noter le navigateur,
la version de NVDA, le rôle du compte et l'URL exacte.

---

## 8. Clôture de la recette

| Workflow | Conforme | Réserves | Non conforme | Testeur | Date |
|---|---|---|---|---|---|
| 1. Planning | ☐ | ☐ | ☐ | | |
| 2. Surveillance | ☐ | ☐ | ☐ | | |
| 3. Écart (standard + SGS) | ☐ | ☐ | ☐ | | |
| 4. Portail exploitant | ☐ | ☐ | ☐ | | |

**Décision globale** : ☐ Validée  ☐ Validée avec corrections mineures  ☐ À reprendre

**Commentaires / prochaines actions** :

```
................................................................................
................................................................................
................................................................................
```

---

## 9. Rappel — ce qui reste à la charge de l'équipe

- Réaliser cette grille avec NVDA (Windows) et, si possible, VoiceOver (macOS / iOS).
- Faire valider les 4 workflows par le métier (planning → surveillance → écart → portail exploitant).
- Signaler chaque anomalie avec sa gravité ; les corrections seront ensuite traitées sans casser les workflows validés.

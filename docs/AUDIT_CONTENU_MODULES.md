# Audit contenu des modules — SGDA V5

> **Date** : 19 décembre 2026  
> **Périmètre** : `components/modules`, `components/cards`, `components/forms`, `components/layout`, `components/ui`, `app`  
> **Méthode** : analyse statique assistée sur 372 fichiers `.ts` / `.tsx` + revue manuelle des points sensibles.  
> **Objectif** : vérifier le contenu réel des modules (lisibilité, accessibilité, cohérence UX), pas seulement le design system.

---

## 1. Synthèse

| Indicateur | Constat initial | Statut après Lot 14 |
|---|---:|---|
| Fichiers analysés | 372 | — |
| Boutons analysés | 1 876 | — |
| Boutons sans nom accessible | 3 | **Corrigés (0)** |
| Boutons icônes reposant uniquement sur `title` | 70 (sous-estimé) | **Corrigés : 276 boutons dans 74 fichiers** |
| Images sans texte alternatif | 0 | Conforme |
| Champs `placeholder` sans label ni `aria-label` détectés | 0 | Conforme |
| Textes `text-[8px]` | 49 | **Corrigés** |
| Textes `text-[9px]` | 118 | **Corrigés** |
| Textes `text-[10px]` résiduels | 3 | **Corrigés** |
| Libellés CSS de chrome < 11 px | 9 | **Corrigés** |
| Dialogues natifs `window.confirm` | 21 | **Corrigés (0) — modale partagée** |
| Données simulées / aléatoires dans l'UI | 2 composants | À traiter / composants non importés |

**Verdict** : le socle est sain (0 image sans alt, 0 champ sans label détecté, 1873/1876 boutons nommés).
Les points restants sont principalement de l'**harmonisation éditoriale**, de la **lisibilité** et des **confirmations natives**.

---

## 2. Constats par priorité

### Priorité haute

#### H1 — Dialogues natifs `window.confirm` (21 occurrences)
Les confirmations de suppression/réinitialisation utilisent encore le dialogue natif du navigateur : visuellement hors design system, non contextuel (pas de rappel de l'élément concerné), bloquant, et peu adapté aux longs messages.

| Fichier | Ligne | Action concernée |
|---|---:|---|
| `components/modules/certification/CertificationModule.tsx` | 1946, 2103 | Réinitialisation de phase / action certification |
| `components/modules/checklist/ChecklistStandardTable.tsx` | 844, 1156, 1354, 1426 | Suppression item / sous-sous-domaine / domaine / sous-domaine |
| `components/modules/codes-acces/CodesAccesModule.tsx` | 169 | Suppression définitive d'un code |
| `components/modules/exemptions/ExemptionManager.tsx` | 407 | Suppression d'une exemption |
| `components/modules/formation/FormationModule.tsx` | 530, 611 | Suppression d'une formation |
| `components/modules/homologation/HomologationModule.tsx` | 1635, 1792 | Réinitialisation de phase / action homologation |
| `components/modules/kit-inspecteur/KitInspecteurModule.tsx` | 1171 | Suppression d'un document |
| `components/modules/portail-exploitant/OperatorEcartsModule.tsx` | 174 | Soumission PAC avec délai dépassé |
| `components/modules/surveillance/DelegationZone.tsx` | 617 | Retrait d'une délégation |
| `components/modules/surveillance/PresenceSheet.tsx` | 152 | Suppression d'un participant |
| `components/modules/surveillance/SurveillanceEcartsRedaction.tsx` | 929 | Suppression d'un écart |
| `components/modules/surveillance/SurveillanceModule.tsx` | 517 | Suppression d'une surveillance |
| `components/modules/utilisateurs/UtilisateursModule.tsx` | 150 | Suppression définitive d'un utilisateur |
| `app/kit-checklist/[id]/page.tsx` | 361 | Régénération de checklist |
| `app/surveillance/[id]/page.tsx` | 361 | Action surveillance |

**Lot 15 appliqué** : les 21 `window.confirm` ont été remplacés par la modale partagée
`ConfirmDialogHost` (`lib/confirmDialog.ts`), montée dans le layout racine : titre, message contextualisé,
variante danger/avertissement, focus initial sur « Annuler », piège de tabulation, `Échap`, clic sur le fond,
retour du focus au déclencheur et verrouillage du défilement.

#### H2 — Lisibilité des données métier
- 49 occurrences en `8px` et 118 en `9px` réparties dans 58 fichiers (avant correction).
- Les fichiers les plus concernés : `RapportRibbon.tsx` (13), `EvaluationPACForm.tsx` (9), `EcartCard.tsx` (8), `SGSEvaluation.tsx` (7), `SurveillanceCard.tsx` (7), `ChefDashboard.tsx` (7), `SignatureCard.tsx` (6), `PreparationModal.tsx` (5), `RiskCard.tsx` (5), `AerodromeForm.tsx` (5), `OperatorPreparationModal.tsx` (4), `PreparationEcartPac.tsx` (4), `PlanningCalendarView.tsx` (4), `ChecklistStandardTable.tsx` (4).
- **Lot 14 appliqué** : toutes les classes `text-[8px]`, `text-[9px]` et `text-[10px]` ont été relevées à `text-[11px]` (171 remplacements dans 58 fichiers) + libellés de chrome CSS (barre d'état, en-tête, navigation) portés à 11 px.

#### H3 — Noms accessibles des boutons icônes
- **3 boutons sans aucun nom accessible** (corrigés au Lot 14) :
  - `PlanningCalendarView.tsx` : précédent / suivant → `aria-label` + `title`.
  - `MessageForm.tsx` : bouton `+` → `aria-label="Ajouter le destinataire"`.
- **Boutons icônes avec `title` seul** : le premier scan heuristique en avait repéré 70 ; un parseur JSX plus robuste en a identifié **276 dans 74 fichiers** (y compris les boutons dont les attributs contiennent des fonctions fléchées). **Lot 16 appliqué** : ajout d'un `aria-label` miroir du `title` sur chaque bouton icône, sans changer le comportement.

### Priorité moyenne

#### M1 — Données simulées ou aléatoires
- `components/modules/dashboard/KpiSection.tsx` : variation d'écarts calculée avec `Math.random()` → tendance inventée. **Composant non importé actuellement** (code mort à archiver ou corriger avant réutilisation).
- `components/modules/surveillance/DelegationZone.tsx` : `itemsCount` et `itemsIds` générés aléatoirement dans un repli → données fictives potentiellement persistées. **Composant non importé actuellement** ; à corriger avant toute réutilisation.
- `app/page.tsx` (connexion) : KPI de présentation codés en dur (`14`, `12`, `74%`, `87%`). Purement décoratifs, mais à remplacer par des messages non factuels ou des données réelles pour éviter toute confusion.
- Les autres occurrences `Math.random()` servent à générer des identifiants locaux ou des références (acceptable), sauf à vérifier la collision/unicité côté base.

#### M2 — Microcopy et cohérence éditoriale
Revue recommandée module par module :
- mélanges `Sauvegarder` / `Enregistrer` / `Sauvegarde...` ;
- `Fermer` vs `Annuler` dans les modales ;
- quelques termes anglophones ou raccourcis (`items`, `NOUVEAU` en majuscules, etc.) ;
- états vides et messages d'erreur à relire avec le métier (ex. « Aucune donnée » vs message plus utile) ;
- cohérence des libellés `Inspection` / `Surveillance`, `Écart` / `Constat` selon le vocabulaire ANACIM retenu.

#### M3 — Contrôle mobile / densité
Le rendu n'a pas été mesuré écran par écran sur mobile après le relèvement des tailles à 11 px. Un passage visuel rapide reste nécessaire sur :
- tableaux et cartes denses (`Surveillance`, `Planning`, `Écarts`, `Portail exploitant`) ;
- badges et pastilles qui contenaient du 8–9 px ;
- barre d'état et nav latérale.

### Priorité basse / conformité déjà bonne
- **0 image sans `alt`**.
- **0 champ `placeholder` sans label/aria-label** détecté par le scan.
- Formulaires reliés aux erreurs (`aria-invalid` + `aria-describedby`) : 19/19 déjà traités.
- **Rôles `role="button"`** : les cas remontés par le scan heuristique disposent de `tabIndex`/`onKeyDown` ou sont des faux positifs de parsing ; à confirmer par la recette NVDA.

---

## 3. Inventaire par module (constats initiaux)

| Module / dossier | Texte < 11 px | `window.confirm` | Boutons `title` seul | Sans nom |
|---|---:|---:|---:|---:|
| `components/modules/surveillance` | 44 | 4 | 7 | 0 |
| `components/cards` | 26 | 0 | 30 | 0 |
| `components/forms` | 22 | 0 | 0 | 1 |
| `components/modules/planning` | 16 | 0 | 2 | 2 |
| `components/modules/portail-exploitant` | 15 | 1 | 1 | 0 |
| `components/modules/checklist` | 5 | 4 | 1 | 0 |
| `components/modules/aerodromes` | 8 | 0 | 0 | 0 |
| `app/page.tsx` | 8 | 0 | 0 | 0 |
| `components/modules/profil-risque` | 6 | 0 | 4 | 0 |
| `components/modules/formation` | 3 | 2 | 2 | 0 |
| `components/modules/dossiers` | 4 | 0 | 1 | 0 |
| `components/modules/plans-actions` | 4 | 0 | 1 | 0 |
| `components/modules/kit-inspecteur` | 1 | 1 | 0 | 0 |
| `components/modules/certification` | 0 | 2 | 8 | 0 |
| `components/modules/homologation` | 0 | 2 | 6 | 0 |
| `components/modules/codes-acces` | 0 | 1 | 1 | 0 |
| `components/modules/exemptions` | 0 | 1 | 0 | 0 |
| `components/modules/utilisateurs` | 0 | 1 | 0 | 0 |
| `app/surveillance` | 0 | 1 | 0 | 0 |
| `app/kit-checklist` | 0 | 1 | 3 | 0 |
| `components/modules/audit` | 0 | 0 | 1 | 0 |
| `components/modules/enquetes` | 0 | 0 | 1 | 0 |
| `components/modules/evenements` | 0 | 0 | 2 | 0 |
| `components/modules/registres` | 0 | 0 | 1 | 0 |

*(Les textes < 11 px de ce tableau ont été corrigés au Lot 14 ; les autres colonnes restent à traiter.)*

---

## 4. Plan de correction proposé

| Lot | Contenu | Statut |
|---|---|---|
| **Lot 14** | Lisibilité (8/9/10 px → 11 px), 3 boutons sans nom, libellés de chrome à 11 px | **Fait** |
| **Lot 15** | Remplacer les 21 `window.confirm` par une modale de confirmation accessible partagée | **Fait** |
| **Lot 16** | Ajouter `aria-label` miroir sur les boutons icônes qui n'ont que `title` (276 boutons / 74 fichiers) | **Fait** |
| **Lot 17** | Revue éditoriale module par module (microcopy, cohérence des termes, données factices) + garde-fous mobiles | **Fait (1re passe)** |

### Détail du Lot 17
- **Terminologie** : remplacement des libellés génériques « inspection(s) » par « surveillance(s) » dans le portail admin, le portail exploitant, le profil de risque, les recommandations et les écrans de checklist (Administration, auto-évaluation exploitant, BowTie, décisions, exemptions, etc.).
- **Listes de contrôle** : remplacement du jargon « item(s) » par « point(s) de vérification » (interface de rédaction des écarts, checklists standard/PAC, kit inspecteur, préparation, archives, suggestions IA).
- **Données factices** : KPI de la page de connexion remplacés par des intitulés de capacités non factuels ; `KpiSection` et `DelegationZone` ne génèrent plus de valeurs aléatoires ; le `alert()` natif restant de la soumission de preuves passe par la modale partagée.
- **Mobile** : en-têtes de module qui passent à la ligne sur petit écran, respiration des titres, retour à la ligne des contenus de cartes et boutons de confirmation sur une largeur adaptée.
- **Volontairement conservés** : les documents officiels et modèles de rapport (`SurveillanceRapport`, « Rapport d'inspection des obstacles », domaine « Inspection technique ») gardent le terme métier « inspection » en attendant validation par l'ANACIM / le métier.

---

## 5. Limites de l'audit

- L'analyse statique ne remplace pas un test fonctionnel : elle détecte des motifs, pas la pertinence métier d'un libellé.
- Les tailles de texte ont été relevées globalement ; un contrôle visuel sur mobile reste nécessaire pour vérifier l'absence de débordement dans les badges et tableaux.
- Les workflows verrouillés n'ont pas vu leur logique modifiée par le Lot 14 (changements de classes et attributs ARIA uniquement).

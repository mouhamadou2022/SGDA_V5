# AERORISQ — Mises à jour documentaires et formations exploitant

> **Statut** : Lot 2.3 livré (22/12/2026), refondu en journal documentaire / preuve USOAP CMA (EC 2 / EC 5).
> **Principe** : quand l’ANACIM remplace un document (ex. un RAS par une nouvelle version), le document complet mis à jour est publié, le journal trace le processus CARAS et l’exploitant reçoit la mise à jour avec l’échéance, la formation éventuelle et un suivi de traitement.

## 1. Côté ANACIM (admin / inspecteur)

Dans **Kit Inspecteur → onglet « Documents »** :
1. sur un document, cliquer sur **Amender / Nouvelle version** (tous types de documents) ;
2. renseigner obligatoirement : nouveau fichier (document complet), nouvelle version, **motif d’amendement** ;
3. renseigner utilement (procédure CARAS 5e éd., 18/01/2019) : origine (`Amendement OACI adopté`, `Proposition d’amendement OACI`, `Proposition interne ANACIM`, `Proposition de l’industrie`, `Autre source`), n° d’amendement, référence/note, dates d’entrée en vigueur et d’application, CCEFOD / différences significatives ;
4. optionnels : impact (`majeur` / `modere` / `mineur`), échéance de mise en conformité, diffusion aux exploitants (tous ou aérodromes ciblés), formation requise (titre, description, durée).
5. à la validation : le document est remplacé (ancien état conservé dans `kit_document_versions`), l’entrée du **journal des mises à jour** est créée automatiquement, le document complet est publié et les exploitants ciblés sont notifiés.

Dans l’onglet **Mises à jour réglementaires** (journal / preuve **USOAP CMA**) :
- aucune double saisie : le journal est alimenté par les amendements ;
- chaque entrée affiche : document, version précédente → nouvelle, motif, origine CARAS, n°/référence, dates, auteur, impact, échéance, formation, diffusion et suivi exploitants ;
- le **document complet** est consultable/téléchargeable (les nouvelles entrées ne contiennent plus de « parties amendées ») ;
- boutons **Preuve USOAP — PDF** et **Preuve USOAP — Word** : export via le moteur partagé des rapports ANACIM (`lib/documents/rapports`, avec page de garde, charte et bloc Signatures) reprenant l’historique des amendements, versions publiées et diffusion exploitants ;
- classement pour la collecte de preuves **USOAP CMA** (`lib/reglementaire/elementsCritiques.ts`) : **EC 2** pour les RAS / documents réglementaires, **EC 5** pour les guides, procédures, processus et autres documents techniques (rubriques de preuve suggérées R1 et R2) ;
- **collecte automatique USOAP CMA** : à la validation d’un amendement, la preuve PDF signée est générée et déposée dans `usoap_documents` puis créée en **preuve brouillon** dans `usoap_preuves` (`lib/services/collectePreuveUsoap.ts`, `source_creation = import`, `localisation_jsonb.source = kit_inspecteur`). L’administrateur la rattache aux PQ et la valide dans USOAP CMA → Preuves ; un échec de collecte n’empêche pas l’amendement ni le journal ;
- les anciennes entrées avec parties amendées restent affichées (compatibilité).

Stockage sans migration DB : `kit_documents` + `kit_document_versions` pour les versions, `regulatory_updates` pour le journal ; les métadonnées structurées CARAS sont portées par l’entrée technique `__journal__` dans `parties_amendees` (helpers `lib/reglementaire/misesAJour.ts`, preuve `lib/reglementaire/preuveEC2.ts`).

## 2. Côté exploitant

Dans **Kit Références** (point focal, personnel, DG exploitant) un bloc **Mises à jour réglementaires** apparaît :
- impact, document, version, échéance ;
- motif et métadonnées CARAS (origine, n° d’amendement, référence, entrée en vigueur) ;
- **document complet mis à jour** téléchargeable (bouton principal) ;
- **parties amendées** dépliables uniquement pour les entrées historiques qui en contiennent ;
- **formation requise** : description, durée, dates prévue/réalisée ;
- suivi : `À traiter` → `Lu` → `Amendements appliqués`.

Actions réservées au **point focal** (écriture RLS) :
- **J’ai lu** ;
- **Amendements appliqués** ;
- **Planifier la formation** (date) puis **Marquer la formation réalisée**.

Le **DG exploitant** et le **personnel exploitant** restent en lecture seule. L’ANACIM peut consulter le suivi de tous les aérodromes.

## 3. Base de données

Migration : `supabase/sql/25_aerorisq_mises_a_jour_reglementaires.sql`
- `regulatory_updates` : mises à jour (document, versions, impact, parties amendées/journal, échéance, formation, aérodromes ciblés) ;
- `regulatory_update_suivi` : suivi par aérodrome (lecture, amendements appliqués, formation planifiée/réalisée).

RLS :
- mise à jour visible par les rôles ANACIM et les exploitants dont le document est accessible et l’aérodrome ciblé ;
- suivi lisible par ANACIM + exploitants de l’aérodrome, écriture admin/inspector + point focal de l’aérodrome.

## 4. Tests

`lib/__tests__/misesAJourReglementaires.test.ts` : parsing des parties amendées (legacy), filtrage par document/aérodrome, synthèse de suivi, échéances, journal d’amendement et preuve EC 2 HTML.

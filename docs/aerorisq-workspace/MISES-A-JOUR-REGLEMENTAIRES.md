# AERORISQ — Mises à jour réglementaires et formations exploitant

> **Statut** : Lot 2.3 livré (22/12/2026).
> **Principe** : quand l’ANACIM remplace un document (ex. un RAS par une nouvelle version), l’exploitant reçoit la mise à jour avec les parties amendées, l’échéance, la formation éventuelle et un suivi de traitement.

## 1. Côté ANACIM (admin / inspecteur)

Dans **Kit Inspecteur → onglet « Mises à jour réglementaires »** :
1. mettre à jour le document concerné dans l’onglet **Documents** (nouveau fichier / nouvelle version) ;
2. publier une mise à jour :
   - document du Kit concerné, titre, version précédente → nouvelle version, impact (`majeur` / `modere` / `mineur`) ;
   - résumé, échéance de mise en conformité ;
   - **parties amendées** (format par bloc : `Référence | Titre | ajout|modification|suppression` puis contenu ; blocs séparés par `---`) ;
   - diffusion : tous les exploitants du document ou aérodromes ciblés ;
   - **formation requise** éventuelle (titre, description, durée).
3. à la publication : le document est rendu accessible aux exploitants ciblés et les rôles exploitants concernés reçoivent une notification.
4. suivi agrégé visible côté admin : nombre d’aérodromes ayant appliqué les amendements et réalisé la formation.

## 2. Côté exploitant

Dans **Kit Références** (point focal, personnel, DG exploitant) un bloc **Mises à jour réglementaires** apparaît :
- impact, document, version, échéance ;
- **parties amendées** dépliables (ajout / modification / suppression, référence, titre, contenu) ;
- accès au document complet ;
- **formation requise** : description, durée, dates prévue/réalisée ;
- suivi : `À traiter` → `Lu` → `Amendements appliqués`.

Actions réservées au **point focal** (écriture RLS) :
- **J’ai lu** ;
- **Amendements appliqués** ;
- **Planifier la formation** (date) puis **Marquer la formation réalisée**.

Le **DG exploitant** et le **personnel exploitant** restent en lecture seule. L’ANACIM peut consulter le suivi de tous les aérodromes.

## 3. Base de données

Migration : `supabase/sql/25_aerorisq_mises_a_jour_reglementaires.sql`
- `regulatory_updates` : mises à jour (document, versions, impact, parties amendées, échéance, formation, aérodromes ciblés) ;
- `regulatory_update_suivi` : suivi par aérodrome (lecture, amendements appliqués, formation planifiée/réalisée).

RLS :
- mise à jour visible par les rôles ANACIM et les exploitants dont le document est accessible et l’aérodrome ciblé ;
- suivi lisible par ANACIM + exploitants de l’aérodrome, écriture admin/inspector + point focal de l’aérodrome.

## 4. Tests

`lib/__tests__/misesAJourReglementaires.test.ts` : parsing des parties amendées, filtrage par document/aérodrome, synthèse de suivi, échéances.

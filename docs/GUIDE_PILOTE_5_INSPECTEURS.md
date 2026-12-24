# Guide de pilote — 5 inspecteurs ANACIM

Objectif : vérifier que les parcours essentiels fonctionnent en conditions réelles avec un petit groupe (5 personnes max), sans déployer une usine à gaz.

## 1. Environnement
- **Rester sur Supabase Free pour ce pilote** : le volume actuel (6 aérodromes, 12 surveillances, ~50 écarts, 11 documents, 19 comptes) est très inférieur aux limites de la base gratuite.
- **Sauvegarder avant le test** : export SQL ou dump manuel des tables principales (`surveillances`, `ecarts`, `plannings`, `profils_risque`, `kit_documents`, `ia_training_dataset`).
- Éviter les tests destructifs sur les dossiers officiels : utiliser un aérodrome ou des surveillances dédiées au test.
- Vérifier que `CRON_SECRET`, `SITE_URL` et les clés IA sont configurés côté serveur/Vercel ; les clés API se gèrent dans **Paramètres → Intégrations & clés API** (admin uniquement).

## 2. Comptes
- Créer **1 compte par inspecteur** (rôle `inspector`) + garder `admin@anacim.sn` pour l'administration.
- Ne pas faire tester les inspecteurs avec le compte admin.
- Prévoir un compte exploitant de test si le portail exploitant doit être validé.

## 3. Scénario de test (environ 45–60 min par inspecteur)
1. **Planning** : créer/planifier une surveillance sur l'aérodrome de test.
2. **Surveillance** : ouvrir la surveillance, dérouler la checklist (standard et/ou SGS), enregistrer, recharger la page pour vérifier la persistance, signer.
3. **Écarts** : rédiger un écart avec l'aide IA, fermer/recharger, vérifier que le brouillon est conservé, puis signer.
4. **Rapport** : générer le rapport, modifier la page de garde, vérifier l'en-tête et la pagination, exporter en PDF et Word.
5. **Portail exploitant** : vérifier que l'exploitant voit la surveillance, les écarts et le rapport (onglets Écarts & PAC, Archives).
6. **Archivage / registre** : vérifier qu'une surveillance transmise s'archive correctement et reste consultable dans Archives et le registre.

## 4. Retours AERORISQ (sans travail supplémentaire)
- Quand une réponse IA est affichée : cliquer **👍** si elle est utile, **👎** + correction courte si elle est fausse ou imprécise (Copilote / Agents).
- Noter uniquement les 3 cas les plus gênants par inspecteur : question posée, réponse obtenue, réponse attendue.
- Ces votes alimentent déjà `ia_training_dataset` / `ia_langage_clair` et servent à améliorer les prompts, Skills/Agents et le RAG.

## 5. Critères go / no-go
- Aucun blocage empêchant de terminer un parcours.
- Données conservées après rechargement (surveillance, checklist, brouillon d'écart, rapport).
- Exports PDF/Word lisibles avec en-tête et pagination.
- Temps de chargement à chaud raisonnable (quelques secondes maximum).
- Aucune erreur visible côté utilisateur.

## 6. Après le pilote
- Relire les votes/corrections et enrichir le Kit/les Skills/les exemples validés.
- Lancer les évaluations et crons existants (`eval:aerorisq`, `eval:agents`, `rebuild-bayes-cpts`, `ml-retrain`).
- Pas de fine-tuning lourd à ce stade : les données sont encore trop peu nombreuses ; on améliore d'abord RAG + Skills/Agents + exemples validés.
- Décider Supabase Pro ou auto-hébergement ANACIM seulement si le pilote est concluant et doit passer en production.

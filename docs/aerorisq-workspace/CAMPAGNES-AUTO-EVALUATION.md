# AERORISQ — Campagnes d’auto-évaluation planifiées

> **Statut** : Lot 2.1/2.2 livré (22/12/2026).
> **Principe** : l’auto-évaluation exploitant est calée sur les plannings de surveillance, avec des dates proposées par l’ANACIM, confirmables ou reportables par le point focal. Le DG exploitant dispose d’une synthèse courte pour piloter, sans détail technique ni validation.

## 1. Cycle d’une campagne

1. **Création** : dès qu’un planning de surveillance à venir existe pour l’aérodrome (synchro côté point focal) ou lors de l’envoi de la checklist par l’inspecteur.
   - Date cible par défaut : **J-15 avant le début de la surveillance** (jamais dans le passé).
   - Type : `preparation`, `pac` (pour `suivi_ecarts` / `mise_oeuvre_pac`), `periodique`, `ciblee`, `reglementaire`, `post_surveillance`.
2. **Date définie ensemble** :
   - point focal : **Confirmer la date** ou **Demander un report** (nouvelle date + motif) ;
   - inspecteur/admin : dans la modale de préparation du planning, **Accepter** ou **Refuser** le report ;
   - l’exploitant est notifié de la décision.
3. **Auto-évaluation** : le point focal ouvre la campagne, répond aux items standard + SGS (PAOE), la progression et les scores sont enregistrés sur la campagne.
4. **Transmission** : le point focal **transmet** l’auto-évaluation à l’ANACIM (lecture seule ensuite, possibilité de reprendre).
5. **Rappels** : cron quotidien `/api/cron/relances-auto-evaluation` (J-7, J-1, retard), idempotent via `rappels_envoyes`.

## 2. Priorités « à réévaluer »

Moteur déterministe `lib/exploitant/prioritesAutoEvaluation.ts` (aucune IA) :
- critères faibles du profil de risque (< 50) : C1 SGS, C2 PAC, C3 conformité, C4 charge critique, C5 résilience ;
- écarts ouverts par domaine (critiques en tête) ;
- PAC dont l’échéance est ≤ 30 jours ou dépassée ;
- points **NS** de la dernière surveillance transmise ;
- repli : auto-évaluation générale si aucun signal.

Affiché dans **Mon Planning** (point focal) et la vue **DG exploitant**.

## 3. Vue DG exploitant (synthèse uniquement)

Le DG exploitant voit un bloc court « Pilotage sécurité — auto-évaluation » :
- **Ce qui ne va pas** : signaux critiques/élevés, dernière conformité et maturité SGS si faibles ;
- **Ce qui aurait dû être fait** : PAC échus, écarts sans PAC, auto-évaluations non transmises à date, items non satisfaisants ;
- **Ce qui doit être fait** : PAC/écarts prioritaires, préparation de la prochaine auto-évaluation.

Pas de validation, pas de détail item par item. Il peut adresser une **consigne interne au point focal** via la messagerie existante.

## 4. Accès et sécurité

- Table `self_assessment_campaigns` (migration 24).
- RLS :
  - lecture : `admin`, `inspector`, `dg_anacim` + rôles exploitants de leur aérodrome ;
  - écriture : `admin`, `inspector`, `focal_operator` de son aérodrome ;
  - `dg_operator` et `staff_operator` restent en **lecture seule**.
- Aucune IA côté exploitant.

## 5. Migration et tests

- Exécuter `supabase/sql/24_aerorisq_campagnes_auto_evaluation.sql` (ou l’agrégat régénéré).
- Tests : `lib/__tests__/campagnesAutoEvaluation.test.ts` (dates, jalons, priorisation).
- Workflow : `.github/workflows/cron-relances-auto-evaluation.yml`.

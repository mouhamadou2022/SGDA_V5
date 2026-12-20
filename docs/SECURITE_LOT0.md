# Lot 0 — Socle de sécurité (Phase 2)

> Objectif : verrouiller les accès avant toute nouvelle brique IA, sans casser les
> workflows verrouillés (Planning → Surveillance → Écart → Portail exploitant).

## 1. Authentification serveur centralisée

- `lib/api/serverAuth.ts`
  - `requireSession(request)` : vérifie le JWT Supabase (`Authorization: Bearer …`)
    via `service_role`, sans exiger de ligne `utilisateurs`.
  - `requireAuth(request, rolesAutorises?)` : vérifie le JWT **puis** le profil
    applicatif (`utilisateurs.auth_id`) et le rôle. Retourne `401` (jeton absent /
    invalide), `403` (profil introuvable / rôle non autorisé), `500` (configuration
    serveur manquante).
  - `requireCron(request)` : vérifie `CRON_SECRET` (header ou `?secret=`).
- `lib/api/authFetch.ts` : wrapper client `fetch` qui injecte automatiquement le
  jeton Supabase courant. Tous les appels clients vers les routes protégées
  passent désormais par `authFetch`.

## 2. Routes protégées

Protégées par `requireAuth` (JWT + rôle quand nécessaire) :

- `/api/ia/*` et `/api/ai/*` (chat, analyse, génération, lecture document, RAG web,
  rédaction d'écart, ML predict/train/samples, transcrire, entraînement, etc.)
- `/api/auth/create-user`, `/api/auth/delete-user`, `/api/auth/reset-password`
  (rôle `admin`), `/api/auth/demandes-acces` (rôles autorisés),
  `/api/auth/link-anonymous` (`requireSession` + email vérifié)
- `/api/storage/upload`, `/api/sync`
- `/api/notifications/email`, `/api/notifications/sms`
- `/api/certifications`, `/api/homologations`, `/api/evenements`
- `/api/bayes-cpts`, `/api/risque/score-history`, `/api/aerorisq/langage-clair`

Routes publiques assumées, protégées par rate limiting :

- `/api/auth/login-code`
- `/api/auth/demande-acces`
- `/api/aerorisq/assistant`
- `/api/aerorisq/supervision-publique`

## 3. Mots de passe

- Le mot de passe partagé codé en dur a été supprimé du code, des formulaires et
  des notifications.
- `lib/api/tempPassword.ts` génère un mot de passe temporaire aléatoire fort
  (≥ 12 caractères, majuscule/minuscule/chiffre/symbole).
- `create-user` et `reset-password` génèrent ce mot de passe côté serveur et ne
  l'exposent qu'à l'administrateur appelant.
- `login-code` génère un mot de passe aléatoire à usage unique et fait tourner le
  mot de passe du compte Auth avant d'ouvrir la session.

## 4. Rate limiting

- `lib/api/rateLimit.ts` : limiteur en mémoire par IP et par clé (best-effort,
  par instance). À compléter en Phase 2 par un limiteur partagé (Redis/Upstash)
  pour un déploiement multi-instances.

## 5. RLS (tables IA)

Le schéma de référence modulaire (`supabase/sql/`, agrégé dans
`SGDA_v5_FINAL_COMPLET.sql`) remplace les lectures
publiques `USING (true)` par des lectures réservées au rôle `authenticated` :

- `ia_langage_clair`, `ia_training_dataset`, `ia_training_logs`, `ml_samples`
  → policy `ia_lecture_authentifiee`
- `prediction_suivi` → policy `prediction_suivi_lecture_authentifiee`

Aucune politique d'écriture publique : les écritures restent via `service_role`
(routes/crons protégés).

### À appliquer sur une base déjà en production

Les parties idempotentes de `supabase/sql/` contiennent déjà ces policies
(partie `13_aerorisq_langage_suivi.sql` pour les tables IA / section 21,
partie `14_boucle_apprentissage.sql` pour `prediction_suivi` / section 24).
Exécuter les fichiers `01` → `18` dans l’ordre dans le SQL Editor Supabase
(voir `supabase/sql/README.md`). Pour référence, le bloc équivalent est :

```sql
-- Tables IA : lecture authentifiée uniquement
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_langage_clair;
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_training_dataset;
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_training_logs;
DROP POLICY IF EXISTS "ia_lecture_publique" ON ml_samples;
DROP POLICY IF EXISTS "prediction_suivi_lecture_publique" ON prediction_suivi;

DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_langage_clair;
CREATE POLICY "ia_lecture_authentifiee" ON ia_langage_clair FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_training_dataset;
CREATE POLICY "ia_lecture_authentifiee" ON ia_training_dataset FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_training_logs;
CREATE POLICY "ia_lecture_authentifiee" ON ia_training_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ml_samples;
CREATE POLICY "ia_lecture_authentifiee" ON ml_samples FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "prediction_suivi_lecture_authentifiee" ON prediction_suivi;
CREATE POLICY "prediction_suivi_lecture_authentifiee" ON prediction_suivi
  FOR SELECT TO authenticated USING (true);
```

## 6. CI

`.github/workflows/ci.yml` exécute `npm ci`, `npm run typecheck` et les tests
Jest sur les branches `main` et `master` ainsi que sur les pull requests.

## 7. Tests

`lib/__tests__/securityLot0.test.ts` couvre :

- génération de mots de passe temporaires ;
- rate limiting par IP ;
- `requireAuth` (401/403/200 selon jeton et rôle) ;
- absence de mot de passe codé en dur dans le code applicatif ;
- présence d'une protection sur toutes les routes API (ou allowlist publique
  limitée) ;
- policies RLS des tables IA restreintes aux authentifiés.

## 8. Limites connues / suites

- Le rate limiting en mémoire n'est pas partagé entre instances/serverless.
- La fonction SQL historique `upsert_operator_by_code` reste dans le schéma de
  référence ; elle n'est plus utilisée par `link-anonymous`. À supprimer ou
  révoquer lors d'un nettoyage SQL ultérieur si le mode anonyme n'est pas activé.
- Les policies RLS doivent être appliquées manuellement sur la base existante
  (voir §5).

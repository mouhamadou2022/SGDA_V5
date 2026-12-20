-- ============================================================
-- SGDA V5 ? Partie 17/18 : V?rifications post-ex?cution et annexes manuelles (sections 10, 1, 11)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 10 — VÉRIFICATIONS POST-EXÉCUTION
-- ============================================================

-- 10.A Tables avec RLS activé mais AUCUNE policy
-- → DOIT retourner 0 ligne après exécution de ce fichier
SELECT relname AS table_sans_policy
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relrowsecurity = true
  AND c.relname NOT IN (
    SELECT tablename FROM pg_policies WHERE schemaname = 'public'
  );

-- 10.B Compter les policies par table
SELECT tablename, count(*) AS nb_policies
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;

-- 10.C Vérifier que l'admin est bien en base
SELECT id, email, "role", "statut", auth_id,
       CASE WHEN auth_id IS NULL THEN '⚠ auth_id manquant' ELSE '✅ OK' END AS etat_auth
FROM utilisateurs
WHERE email = 'admin@anacim.sn';


-- ╔══════════════════════════════════════════════════════════╗
-- ║  ANNEXES — OPÉRATIONS MANUELLES                          ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================
-- SECTION 1 — RÉPARATION MANUELLE (auth_id / doublons ghost)
-- Opérations ponctuelles à exécuter manuellement si nécessaire.
-- Lie les auth_id manquants aux utilisateurs existants.
-- ============================================================

-- 1.A Réparer l'admin et tout utilisateur dont auth_id = null
-- Dès qu'un utilisateur se reconnecte après ce fix, le trigger
-- correct va lier son auth_id automatiquement.
-- En attendant, forcer la liaison pour l'admin si vous connaissez
-- son UUID Supabase Auth (cherchez dans Authentication > Users) :

-- REMPLACER 'VOTRE-AUTH-UUID-ICI' par l'UUID réel de l'admin
-- dans Supabase Dashboard → Authentication → Users
-- Puis décommenter :
-- UPDATE utilisateurs
-- SET auth_id = 'VOTRE-AUTH-UUID-ICI'::uuid
-- WHERE email = 'admin@anacim.sn' AND auth_id IS NULL;

-- 1.B Supprimer les doublons ghost créés par le mauvais trigger
-- (utilisateurs role='guest' créés automatiquement qui doublonnent)
-- Attention : vérifier d'abord avec le SELECT en commentaire
-- SELECT id, email, role, auth_id, created_at FROM utilisateurs
-- WHERE role = 'guest' AND auth_id IS NOT NULL
-- ORDER BY created_at;
-- Puis si ces lignes sont bien des fantômes :
-- DELETE FROM utilisateurs
-- WHERE role = 'guest'
--   AND auth_id IS NOT NULL
--   AND email LIKE '%@anacim.sn'
--   AND created_at > now() - interval '30 days';

-- ============================================================
-- ⚠  SECTION 11 — MODIFICATION REQUISE DANS auth.ts
-- CE PROBLÈME NE PEUT PAS ÊTRE RÉSOLU EN SQL SEUL
-- ============================================================
--
-- PROBLÈME : loginWithCode() ne crée pas de session Supabase Auth.
-- Les opérateurs (focal_operator, staff_operator, dg_operator)
-- ont auth.uid() = null → toutes les policies RLS les bloquent.
--
-- SOLUTION : Ajouter signInAnonymously() dans loginWithCode()
-- APRÈS avoir trouvé/créé l'utilisateur :
--
--   // Créer une session Supabase Auth anonyme
--   const { data: anonData, error: anonError } =
--     await supabase.auth.signInAnonymously()
--
--   if (!anonError && anonData?.user) {
--     // Lier cet auth_id à l'utilisateur
--     // (utiliser service_role ou une Edge Function)
--     await supabase
--       .from('utilisateurs')
--       .update({ auth_id: anonData.user.id })
--       .eq('id', utilisateur.id)
--       .eq('statut', 'actif')
--   }
--
-- PRÉREQUIS Supabase : activer "Anonymous sign-ins" dans
-- Dashboard → Authentication → Providers → Anonymous
--
-- ALTERNATIVE (plus robuste) :
-- Créer une Supabase Edge Function "login-with-code" qui
-- utilise le service_role pour lier l'auth_id, puis retourne
-- un custom JWT. Cela évite d'accumuler des sessions anonymes.
--
-- ============================================================

-- ============================================================

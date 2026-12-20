-- ============================================================
-- SGDA V5 ? Partie 07/18 : Permissions et seed admin (sections 8, 9)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 8 — PERMISSIONS (inchangées, rappel idempotent)
-- ============================================================

GRANT USAGE              ON SCHEMA public              TO anon, authenticated;
GRANT ALL                ON ALL TABLES    IN SCHEMA public TO authenticated;
GRANT ALL                ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL                ON ALL ROUTINES  IN SCHEMA public TO authenticated;
GRANT SELECT             ON ALL TABLES    IN SCHEMA public TO anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES    TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON TABLES TO anon;

-- ============================================================
-- SECTION 9 — SEED ADMIN (mise à jour idempotente)
-- ============================================================

INSERT INTO utilisateurs (
  id,
  auth_id,
  email,
  identifiant,
  nom,
  prenom,
  "role",
  "statut",
  force_pwd_change,
  notifications_email
)
VALUES (
  gen_random_uuid(),
  null,
  'admin@anacim.sn',
  'admin',
  'ANACIM',
  'Administrateur',
  'admin',
  'actif',
  false,
  true
)
ON CONFLICT (email) DO UPDATE SET
  "role"           = 'admin',
  "statut"         = 'actif',
  force_pwd_change = false;
-- Note : auth_id reste null jusqu'à la première connexion Supabase Auth
-- Le trigger corrigé (section 5) le liera automatiquement.


-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE B — ÉVOLUTIONS MÉTIER                            ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================

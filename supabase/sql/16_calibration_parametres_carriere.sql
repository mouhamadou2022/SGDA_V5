-- ============================================================
-- SGDA V5 ? Partie 16/18 : Feedback inspecteur, param?tres, modules, carri?re et domaines (sections 29 ? 33)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 29 — FEEDBACK INSPECTEUR & CALIBRATION DES MODÈLES (2026-12-19)
-- Remplace le stockage 100 % localStorage du Profil de Risque par une
-- persistance serveur partagée (cache local conservé hors-ligne).
--   feedback_inspecteur : précision des prédictions évaluée par les inspecteurs
--   correction_modele   : corrections de calibration appliquées par l'admin
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================

CREATE TABLE IF NOT EXISTS feedback_inspecteur (
  id              TEXT PRIMARY KEY,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id    UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  domaine         TEXT,
  type            TEXT NOT NULL DEFAULT 'prediction_3m'
                  CHECK (type IN ('prediction_3m','prediction_6m','alerte','recommandation')),
  valeur_predite  NUMERIC,
  valeur_reelle   NUMERIC,
  erreur          NUMERIC,
  commentaire     TEXT,
  inspecteur_id   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  submitted_at    TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS aerodrome_id UUID;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS domaine TEXT;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'prediction_3m';
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS valeur_predite NUMERIC;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS valeur_reelle NUMERIC;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS erreur NUMERIC;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS commentaire TEXT;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS inspecteur_id UUID;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_feedback_inspecteur_aerodrome ON feedback_inspecteur(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_feedback_inspecteur_inspecteur ON feedback_inspecteur(inspecteur_id);
CREATE INDEX IF NOT EXISTS idx_feedback_inspecteur_submitted ON feedback_inspecteur(submitted_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_feedback_inspecteur_updated_at') THEN
    CREATE TRIGGER trg_feedback_inspecteur_updated_at
      BEFORE UPDATE ON feedback_inspecteur
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE feedback_inspecteur ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON feedback_inspecteur TO authenticated;

DROP POLICY IF EXISTS "feedback_inspecteur_select" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_select" ON feedback_inspecteur
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','super_admin','inspector','dg_anacim')
      OR (
        get_user_role() IN ('focal_operator','dg_operator','staff_operator')
        AND aerodrome_id = get_user_aerodrome_id()
      )
    )
  );

DROP POLICY IF EXISTS "feedback_inspecteur_insert" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_insert" ON feedback_inspecteur
  FOR INSERT WITH CHECK (
    get_user_role() IN ('admin','super_admin','inspector')
    AND (inspecteur_id IS NULL OR inspecteur_id = get_user_internal_id())
  );

DROP POLICY IF EXISTS "feedback_inspecteur_update" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_update" ON feedback_inspecteur
  FOR UPDATE USING (
    get_user_role() IN ('admin','super_admin')
    OR inspecteur_id = get_user_internal_id()
  );

DROP POLICY IF EXISTS "feedback_inspecteur_delete" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_delete" ON feedback_inspecteur
  FOR DELETE USING (get_user_role() IN ('admin','super_admin'));

CREATE TABLE IF NOT EXISTS correction_modele (
  id                TEXT PRIMARY KEY,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id      UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  modele            TEXT NOT NULL
                    CHECK (modele IN ('matrix','bayesian','triggers','aggravators','frequency')),
  type_correction   TEXT NOT NULL
                    CHECK (type_correction IN ('seuil','poids','vraisemblance')),
  ancienne_valeur   NUMERIC,
  nouvelle_valeur   NUMERIC,
  raison            TEXT,
  appliquee_le      TIMESTAMPTZ NOT NULL DEFAULT now(),
  appliquee_par     TEXT NOT NULL DEFAULT 'auto'
                    CHECK (appliquee_par IN ('auto','admin'))
);

ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS aerodrome_id UUID;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS modele TEXT;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS type_correction TEXT;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS ancienne_valeur NUMERIC;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS nouvelle_valeur NUMERIC;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS raison TEXT;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS appliquee_le TIMESTAMPTZ DEFAULT now();
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS appliquee_par TEXT DEFAULT 'auto';

CREATE INDEX IF NOT EXISTS idx_correction_modele_aerodrome ON correction_modele(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_correction_modele_appliquee ON correction_modele(appliquee_le DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_correction_modele_updated_at') THEN
    CREATE TRIGGER trg_correction_modele_updated_at
      BEFORE UPDATE ON correction_modele
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE correction_modele ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON correction_modele TO authenticated;

DROP POLICY IF EXISTS "correction_modele_select" ON correction_modele;
CREATE POLICY "correction_modele_select" ON correction_modele
  FOR SELECT USING (get_user_role() IN ('admin','super_admin','inspector'));

DROP POLICY IF EXISTS "correction_modele_write" ON correction_modele;
CREATE POLICY "correction_modele_write" ON correction_modele
  FOR ALL USING (get_user_role() IN ('admin','super_admin'));

-- ============================================================
-- SECTION 30 — PARAMÈTRES SYSTÈME & PRÉFÉRENCES D'AFFICHAGE (2026-12-19)
--   app_settings      : réglages d'organisation (apparence, marque…),
--                        clé/valeur JSON, lecture authentifiée, écriture admin.
--   user_preferences  : préférences d'affichage par utilisateur (thème,
--                        taille, densité, animations réduites).
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================

CREATE TABLE IF NOT EXISTS app_settings (
  key          TEXT PRIMARY KEY,
  value        JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL
);

ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS value JSONB DEFAULT '{}'::jsonb;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS updated_by UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_app_settings_updated_at') THEN
    CREATE TRIGGER trg_app_settings_updated_at
      BEFORE UPDATE ON app_settings
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON app_settings TO authenticated;

DROP POLICY IF EXISTS "app_settings_select_auth" ON app_settings;
CREATE POLICY "app_settings_select_auth" ON app_settings
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "app_settings_write_admin" ON app_settings;
CREATE POLICY "app_settings_write_admin" ON app_settings
  FOR ALL USING (get_user_role() IN ('admin','super_admin'))
  WITH CHECK (get_user_role() IN ('admin','super_admin'));

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id       UUID PRIMARY KEY REFERENCES utilisateurs(id) ON DELETE CASCADE,
  preferences   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferences JSONB DEFAULT '{}'::jsonb;
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_user_preferences_updated_at') THEN
    CREATE TRIGGER trg_user_preferences_updated_at
      BEFORE UPDATE ON user_preferences
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_preferences TO authenticated;

DROP POLICY IF EXISTS "user_preferences_owner" ON user_preferences;
CREATE POLICY "user_preferences_owner" ON user_preferences
  FOR ALL USING (user_id = get_user_internal_id())
  WITH CHECK (user_id = get_user_internal_id());

-- ============================================================
-- SECTION 31 — MODULES PAR UTILISATEUR (2026-12-19)
-- Restriction des modules autorisés par le rôle d'un compte.
-- Écriture réservée à l'admin ; lecture admin ou propriétaire.
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================

CREATE TABLE IF NOT EXISTS user_modules (
  user_id             UUID PRIMARY KEY REFERENCES utilisateurs(id) ON DELETE CASCADE,
  modules_desactives  JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by          UUID REFERENCES utilisateurs(id) ON DELETE SET NULL
);

ALTER TABLE user_modules ADD COLUMN IF NOT EXISTS modules_desactives JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE user_modules ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE user_modules ADD COLUMN IF NOT EXISTS updated_by UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_user_modules_updated_at') THEN
    CREATE TRIGGER trg_user_modules_updated_at
      BEFORE UPDATE ON user_modules
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE user_modules ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_modules TO authenticated;

DROP POLICY IF EXISTS "user_modules_select" ON user_modules;
CREATE POLICY "user_modules_select" ON user_modules
  FOR SELECT USING (
    user_id = get_user_internal_id()
    OR get_user_role() IN ('admin','super_admin')
  );

DROP POLICY IF EXISTS "user_modules_write_admin" ON user_modules;
CREATE POLICY "user_modules_write_admin" ON user_modules
  FOR ALL USING (get_user_role() IN ('admin','super_admin'))
  WITH CHECK (get_user_role() IN ('admin','super_admin'));

-- ============================================================
-- SECTION 32 — PARCOURS DE CARRIÈRE DES INSPECTEURS (2026-12-19)
-- Historisation de la date de nomination au grade actuel et des
-- nominations successives (parcours : Cadre technique → Stagiaire →
-- Titulaire → Principal). Le référentiel des règles de nomination et
-- de maintien des compétences est stocké dans app_settings, clé
-- `carriere_inspecteur` (aucune table supplémentaire nécessaire).
-- Idempotent : réexécutable sans risque.
-- ============================================================

ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS date_nomination_grade DATE;
ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS historique_carriere JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Les politiques RLS existantes sur inspecteurs (lecture connectée,
-- écriture admin/inspector) couvrent automatiquement ces colonnes.

-- ============================================================
-- SECTION 33 — DOMAINES D'INSPECTION DES INSPECTEURS (2026-12-19)
-- Un inspecteur a un domaine fixe parmi 4 : exploitation, sli (SLI-RA),
-- genie_civil, genie_electrique. L'ancien domaine séparé
-- « risque_animalier » est rattaché à SLI-RA.
-- Backfill : les fiches inspecteurs créées automatiquement depuis un
-- compte avaient toutes domaine_principal = 'exploitation'. On les
-- réaligne sur la première spécialité renseignée du compte
-- (EXPL, SLI_RA, GC, GE). Idempotent.
-- ============================================================

UPDATE inspecteurs
SET domaine_principal = 'sli'
WHERE domaine_principal = 'risque_animalier';

-- La table utilisateurs n'a pas de colonne inspecteur_id : le lien est
-- inspecteurs.user_id -> utilisateurs.id (ou, à défaut, l'email du compte).
UPDATE inspecteurs i
SET user_id = u.id
FROM utilisateurs u
WHERE u.role = 'inspector'
  AND i.user_id IS NULL
  AND u.email IS NOT NULL
  AND lower(u.email) = lower(i.email);

UPDATE inspecteurs i
SET domaine_principal = CASE (u.specialites->>0)
  WHEN 'GC'     THEN 'genie_civil'
  WHEN 'GE'     THEN 'genie_electrique'
  WHEN 'SLI_RA' THEN 'sli'
  WHEN 'EXPL'   THEN 'exploitation'
  ELSE i.domaine_principal
END
FROM utilisateurs u
WHERE u.id = i.user_id
  AND jsonb_typeof(u.specialites) = 'array'
  AND jsonb_array_length(u.specialites) > 0
  AND i.domaine_principal IN ('exploitation', 'risque_animalier')
  AND (u.specialites->>0) IN ('EXPL', 'SLI_RA', 'GC', 'GE');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE C — VÉRIFICATIONS POST-EXÉCUTION                 ║
-- ╚══════════════════════════════════════════════════════════╝

-- Nettoyage : le helper de conversion n'a plus d'utilité après la PARTIE B.
-- On le supprime pour ne pas laisser de fonction exécutable en RPC.
DROP FUNCTION IF EXISTS public.sgda_alter_column_type(text, text, text, text, text);

-- ============================================================

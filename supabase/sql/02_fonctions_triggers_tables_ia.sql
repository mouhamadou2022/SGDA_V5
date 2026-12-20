-- ============================================================
-- SGDA V5 ? Partie 02/18 : Fonctions, triggers et tables IA (sections 4, 5)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 4.A — INDEX DE PERFORMANCE RLS
-- Les fonctions helper interrogent utilisateurs à chaque ligne
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_utilisateurs_auth_role
  ON utilisateurs(auth_id, role, aerodrome_id, id)
  WHERE deleted_at IS NULL;

-- ============================================================
-- SECTION 4.B — FONCTIONS HELPER RLS (inchangées, rappel)
-- SECURITY DEFINER → bypass RLS → pas de récursion infinie
-- ============================================================

CREATE OR REPLACE FUNCTION get_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT "role"
  FROM utilisateurs
  WHERE auth_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION get_user_aerodrome_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT aerodrome_id
  FROM utilisateurs
  WHERE auth_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION get_user_internal_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT id
  FROM utilisateurs
  WHERE auth_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;
$$;

-- ============================================================
-- SECTION 5 — TRIGGER CORRIGÉ (cause racine #1)
-- Comportement : upsert par EMAIL (ON CONFLICT email) pour lier
-- le auth_id. Le pattern UPDATE + INSERT IF NOT FOUND échouait
-- quand l'email existait déjà AVEC un auth_id (l'UPDATE ne
-- matchait rien → INSERT → violation UNIQUE(email) → l'exception
-- annulait l'INSERT dans auth.users → "Database error creating
-- new user").
-- ============================================================

DROP FUNCTION IF EXISTS handle_new_user() CASCADE;

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(new.raw_user_meta_data->>'role', 'guest');

  INSERT INTO public.utilisateurs (
    auth_id, email, identifiant, nom, prenom, "role", "statut", force_pwd_change
  )
  VALUES (
    new.id, new.email, split_part(new.email, '@', 1),
    COALESCE(new.raw_user_meta_data->>'nom', ''),
    COALESCE(new.raw_user_meta_data->>'prenom', ''),
    v_role, 'actif', true
  )
  ON CONFLICT (email) DO UPDATE SET
    auth_id         = EXCLUDED.auth_id,
    identifiant     = EXCLUDED.identifiant,
    nom             = EXCLUDED.nom,
    prenom          = EXCLUDED.prenom,
    "role"          = EXCLUDED."role",
    force_pwd_change = EXCLUDED.force_pwd_change;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ============================================================
-- SECTION 5.B — TABLE SUGGESTION FEEDBACKS (APPRENTISSAGE IA)
-- Trace les feedbacks sur les suggestions IA pour améliorer
-- les seuils et prédictions par aérodrome
-- ============================================================

CREATE TABLE IF NOT EXISTS suggestion_feedbacks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  suggestion_type TEXT NOT NULL,
  mission_type_suggeree TEXT NOT NULL,
  mission_type_effectif TEXT,
  etait_pertinent BOOLEAN NOT NULL DEFAULT true,
  raison_inexactitude TEXT,
  contexte_json   JSONB,
  ecart_ids       UUID[],
  date_suggestion TIMESTAMPTZ NOT NULL DEFAULT now(),
  date_feedback   TIMESTAMPTZ DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suggestion_fb_aerodrome ON suggestion_feedbacks(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_suggestion_fb_type ON suggestion_feedbacks(suggestion_type);
CREATE INDEX IF NOT EXISTS idx_suggestion_fb_pertinent ON suggestion_feedbacks(aerodrome_id, etait_pertinent);

-- ============================================================
-- SECTION 5.C.1 — TABLE ML MODEL WEIGHTS (PERSISTANCE CÔTÉ SERVEUR)
-- Stocke les poids du modèle ML pour synchronisation multi-postes
-- Le localStorage reste la source principale, cette table permet
-- la persistance cloud et le partage entre inspecteurs
-- ============================================================

CREATE TABLE IF NOT EXISTS ml_model_weights (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL DEFAULT 1,
  weights         JSONB NOT NULL DEFAULT '{}'::jsonb,
  biases          JSONB NOT NULL DEFAULT '{}'::jsonb,
  learning_rate   FLOAT NOT NULL DEFAULT 0.05,
  total_feedbacks INTEGER NOT NULL DEFAULT 0,
  accuracy_history FLOAT[] DEFAULT ARRAY[]::float[],
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_ml_weights_aerodrome ON ml_model_weights(aerodrome_id);

-- ============================================================
-- SECTION 5.C.2 — API KEYS (gestion dynamique des clés via UI admin)
-- ============================================================

CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service TEXT NOT NULL,
  key_value TEXT NOT NULL,
  label TEXT,
  is_active BOOLEAN DEFAULT true,
  fallback_order INTEGER DEFAULT 0,
  last_tested_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_service ON api_keys (service, fallback_order);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "api_keys_admin" ON api_keys;
CREATE POLICY "api_keys_admin" ON api_keys
  FOR ALL USING (get_user_role() = 'admin');

-- ============================================================
-- TABLE self_assessments — auto-évaluation exploitants
-- ============================================================
CREATE TABLE IF NOT EXISTS self_assessments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES utilisateurs(id) ON DELETE CASCADE,
  aerodrome_id UUID REFERENCES aerodromes(id) ON DELETE SET NULL,
  reponses JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE self_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "self_assessments_owner" ON self_assessments;
-- 2026-10-08 — l'id applicatif (utilisateurs.id) n'est JAMAIS égal à auth.uid()
-- (mapping via utilisateurs.auth_id) : l'ancienne condition ne matchait donc
-- jamais et rendait la table illisible/inscriptible. Aligné sur notifications.
-- (À appliquer dans Supabase.)
CREATE POLICY "self_assessments_owner" ON self_assessments
  FOR ALL USING (user_id = get_user_internal_id());

-- ============================================================
-- SECTION 5.D — COLONNES HIÉRARCHIE ANACIM
-- poste : fonction hiérarchique (inspecteur, chef_ssa, chef_sna, chef_dnsa)
-- superieur_id : lien vers le supérieur direct
-- ============================================================

DO $$ BEGIN
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS poste             text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS superieur_id      text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS type_inspecteur   text;
  ALTER TABLE inspecteurs  ADD COLUMN IF NOT EXISTS poste             text;
  ALTER TABLE inspecteurs  ADD COLUMN IF NOT EXISTS superieur_id      text;
  ALTER TABLE dossiers     ADD COLUMN IF NOT EXISTS extensions        jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers     ADD COLUMN IF NOT EXISTS date_limite_initiale timestamptz;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================
-- SECTION 5.E — COLONNES MESSAGES MANQUANTES
-- cc_id : destinataires en copie (JSONB pour compatibilité multi)
-- archived_by : utilisateurs ayant archivé le message
-- ============================================================

DO $$ BEGIN
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS cc_id        JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS archived_by  JSONB DEFAULT '[]'::jsonb;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================

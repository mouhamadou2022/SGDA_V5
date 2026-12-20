-- ============================================================
-- SGDA V5 ? Partie 13/18 : AERORISQ langage clair, inspecteur virtuel et demandes d?acc?s (sections 21 ? 23)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 21 — AERORISQ : LANGAGE CLAIR & ENTRAÎNEMENT (2026-08-04)
-- Persiste les échanges « langage clair » IA affichés sur les vues
-- exploitant / DG (texte + contexte chiffré + fallback + vote) et
-- alimente le dataset d'entraînement quotidien de l'IA maison AERORISQ.
-- Table 1 : ia_langage_clair — chaque texte affiché (dédoublonné par
--           (module, texte_hash) ; un vote met à jour la ligne).
-- Table 2 : ia_training_dataset — exemples validés (vote up, non-fallback).
-- Table 3 : ia_training_logs — journal des runs du cron quotidien.
-- ============================================================

CREATE TABLE IF NOT EXISTS ia_langage_clair (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module      text NOT NULL,
  texte_hash  text NOT NULL,
  aerodrome_id text,
  contexte    jsonb,
  texte       text NOT NULL,
  fallback_ia boolean NOT NULL DEFAULT false,
  vote        text CHECK (vote IN ('up', 'down')),
  user_id     text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, texte_hash)
);

CREATE TABLE IF NOT EXISTS ia_training_dataset (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module      text NOT NULL,
  texte_hash  text NOT NULL,
  contexte    jsonb,
  texte       text NOT NULL,
  fallback_ia boolean NOT NULL DEFAULT false,
  vote        text CHECK (vote IN ('up', 'down')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, texte_hash)
);

CREATE TABLE IF NOT EXISTS ia_training_logs (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type     text NOT NULL,
  resume   jsonb,
  run_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_langage_clair_module  ON ia_langage_clair (module);
CREATE INDEX IF NOT EXISTS idx_ia_langage_clair_created ON ia_langage_clair (created_at);
CREATE INDEX IF NOT EXISTS idx_ia_training_logs_type    ON ia_training_logs (type, run_at);

-- 2026-10-06 — RLS sur les tables ia_*/ml_samples : sans RLS, la clé anon
-- (publique, dans le client) permettait LECTURE + ÉCRITURE + SUPPRESSION —
-- soit un empoisonnement du dataset d'entraînement (textes injectés dans les
-- futurs few-shot/Modelfile) et un effacement silencieux.
-- LOT 0 SÉCURITÉ (2026-12) : la lecture publique `USING (true)` est remplacée
-- par une lecture réservée au rôle `authenticated`. Les lectures dashboard
-- passent par le client Supabase connecté (JWT) ou par la route serveur
-- protégée /api/ia/apprentissage-status (service_role). AUCUNE politique
-- d'écriture publique : seules les routes/crons service_role écrivent.
DO $$ BEGIN
  ALTER TABLE ia_langage_clair ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ia_training_dataset ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ia_training_logs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ml_samples ENABLE ROW LEVEL SECURITY;
END $$;

DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_langage_clair;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_langage_clair;
CREATE POLICY "ia_lecture_authentifiee" ON ia_langage_clair FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_training_dataset;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_training_dataset;
CREATE POLICY "ia_lecture_authentifiee" ON ia_training_dataset FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_training_logs;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_training_logs;
CREATE POLICY "ia_lecture_authentifiee" ON ia_training_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_publique" ON ml_samples;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ml_samples;
CREATE POLICY "ia_lecture_authentifiee" ON ml_samples FOR SELECT TO authenticated USING (true);

-- ============================================================
-- SECTION 22 — INSPECTEUR VIRTUEL : SUIVI ML (2026-08-04)
-- Suivi acceptation / correction / rejet par capacité + maturité
-- ============================================================

CREATE TABLE IF NOT EXISTS inspecteur_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Capacité de l'inspecteur virtuel qui a produit la suggestion
  capacite      TEXT NOT NULL CHECK (capacite IN ('checklist','ecart','rapport','certification','evenement')),

  -- Décision utilisateur sur la suggestion
  action        TEXT NOT NULL CHECK (action IN ('acceptee','corrigee','rejetee')),

  -- Contexte
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  surveillance_id UUID REFERENCES surveillances(id) ON DELETE SET NULL,
  user_id       UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- qui a réagi

  -- Confiance affichée au moment de la suggestion
  confiance     NUMERIC,

  -- Flag de synchro
  synced_at     TIMESTAMPTZ
);

-- Index pour les requêtes par aérodrome + capacité
CREATE INDEX IF NOT EXISTS idx_inspecteur_feedback_aerodrome ON inspecteur_feedback(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_inspecteur_feedback_capacite ON inspecteur_feedback(capacite);
CREATE INDEX IF NOT EXISTS idx_inspecteur_feedback_user ON inspecteur_feedback(user_id);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION trigger_inspecteur_feedback_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inspecteur_feedback_updated_at ON inspecteur_feedback;
CREATE TRIGGER trg_inspecteur_feedback_updated_at
  BEFORE UPDATE ON inspecteur_feedback
  FOR EACH ROW EXECUTE FUNCTION trigger_inspecteur_feedback_updated_at();

-- RLS
ALTER TABLE inspecteur_feedback ENABLE ROW LEVEL SECURITY;

-- Lecture : admin, dg_anacim et inspecteurs voient tout, opérateurs leur aérodrome
DROP POLICY IF EXISTS inspecteur_feedback_select_all ON inspecteur_feedback;
CREATE POLICY inspecteur_feedback_select_all ON inspecteur_feedback
  FOR SELECT USING (
    get_user_role() IN ('admin','dg_anacim','inspector')
    OR (
      get_user_role() IN ('dg_operator','focal_operator')
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Écriture : tout utilisateur authentifié peut créer un retour
DROP POLICY IF EXISTS inspecteur_feedback_insert_all ON inspecteur_feedback;
CREATE POLICY inspecteur_feedback_insert_all ON inspecteur_feedback
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Mise à jour : seul l'auteur (id interne) ou admin peut modifier
DROP POLICY IF EXISTS inspecteur_feedback_update_owner ON inspecteur_feedback;
CREATE POLICY inspecteur_feedback_update_owner ON inspecteur_feedback
  FOR UPDATE USING (
    user_id = get_user_internal_id()
    OR get_user_role() IN ('admin','dg_anacim')
  );

-- Vue agrégée pour le tableau de bord Inspecteur Virtuel
CREATE OR REPLACE VIEW v_inspecteur_feedback_stats AS
SELECT
  aerodrome_id,
  capacite,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE action = 'acceptee') AS acceptees,
  COUNT(*) FILTER (WHERE action = 'corrigee') AS corrigees,
  COUNT(*) FILTER (WHERE action = 'rejetee') AS rejetees,
  ROUND(AVG(confiance) FILTER (WHERE confiance IS NOT NULL)) AS confiance_moyenne,
  MAX(created_at) AS dernier_retour
FROM inspecteur_feedback
GROUP BY aerodrome_id, capacite;

GRANT SELECT ON inspecteur_feedback TO authenticated;
GRANT INSERT, UPDATE ON inspecteur_feedback TO authenticated;

-- ============================================================
-- FIN SECTION 22 — INSPECTEUR VIRTUEL
-- ============================================================

-- ============================================================
-- SECTION 23 — DEMANDES D'ACCÈS PORTAIL PUBLIC
-- Table utilisée par le bouton "Demander un accès au système"
-- du dashboard Invité. Un visiteur (anonyme ou guest) soumet une
-- demande ; l'admin la consulte et la traite (création de compte)
-- depuis le module Utilisateurs.
-- ============================================================

CREATE TABLE IF NOT EXISTS demandes_acces (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Coordonnées du demandeur
  nom           TEXT NOT NULL,
  email         TEXT NOT NULL,
  structure     TEXT,          -- exploitant, société, administration…
  type_demande  TEXT NOT NULL DEFAULT 'compte' CHECK (type_demande IN ('compte','assistance','autre')),
  message       TEXT,

  -- Traitement
  statut        TEXT NOT NULL DEFAULT 'nouveau' CHECK (statut IN ('nouveau','en_traitement','traitee','rejetee')),
  traitee_par   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  traitee_le    TIMESTAMPTZ,
  note_traitement TEXT
);

-- Index pour le tri par statut / date
CREATE INDEX IF NOT EXISTS idx_demandes_acces_statut ON demandes_acces(statut);
CREATE INDEX IF NOT EXISTS idx_demandes_acces_created ON demandes_acces(created_at);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION trigger_demandes_acces_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_demandes_acces_updated_at ON demandes_acces;
CREATE TRIGGER trg_demandes_acces_updated_at
  BEFORE UPDATE ON demandes_acces
  FOR EACH ROW EXECUTE FUNCTION trigger_demandes_acces_updated_at();

-- RLS
ALTER TABLE demandes_acces ENABLE ROW LEVEL SECURITY;

-- Lecture : admin, dg_anacim, inspector voient toutes les demandes
DROP POLICY IF EXISTS demandes_acces_select ON demandes_acces;
CREATE POLICY demandes_acces_select ON demandes_acces
  FOR SELECT USING (
    get_user_role() IN ('admin','dg_anacim','inspector')
  );

-- Insertion : tout visiteur (anonyme ou authentifié) peut soumettre une demande
DROP POLICY IF EXISTS demandes_acces_insert ON demandes_acces;
CREATE POLICY demandes_acces_insert ON demandes_acces
  FOR INSERT WITH CHECK (
    auth.role() IN ('authenticated','anon','service_role')
  );

-- Mise à jour : admin / dg_anacim peuvent traiter
DROP POLICY IF EXISTS demandes_acces_update ON demandes_acces;
CREATE POLICY demandes_acces_update ON demandes_acces
  FOR UPDATE USING (
    get_user_role() IN ('admin','dg_anacim')
  );

GRANT SELECT ON demandes_acces TO authenticated;
GRANT INSERT ON demandes_acces TO authenticated, anon;

-- ============================================================
-- FIN SECTION 23 — DEMANDES D'ACCÈS PORTEIL PUBLIC
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗

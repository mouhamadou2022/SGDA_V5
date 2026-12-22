-- ============================================================
-- SGDA V5 — Partie 26 : interopérabilité encadrée (connecteurs signés)
-- et index de performance pour le passage à l'échelle
-- Fichier idempotent — exécuter après 25_aerorisq_mises_a_jour_reglementaires.sql.
-- ============================================================
-- SECTION 43 — INTEROPÉRABILITÉ ENCADRÉE & PERFORMANCE
--
-- Connecteurs externes en LECTURE SEULE :
--   - jeton aléatoire remis une seule fois à la création, seul son hash
--     SHA-256 est stocké ;
--   - scopes explicites (ex. lecture:aerodromes, lecture:etat_aerodrome) ;
--   - restriction éventuelle à un aérodrome ;
--   - expiration et révocation ;
--   - audit des appels dans interop_audit (sans donnée métier sensible).
-- ============================================================

CREATE TABLE IF NOT EXISTS interop_connecteurs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom                text NOT NULL,
  description        text NOT NULL DEFAULT '',
  aerodrome_id       uuid REFERENCES aerodromes(id) ON DELETE CASCADE,
  scopes             jsonb NOT NULL DEFAULT '[]'::jsonb,
  jeton_hash         text NOT NULL UNIQUE,
  jeton_prefixe      text NOT NULL DEFAULT '',
  actif              boolean NOT NULL DEFAULT true,
  expire_le          timestamptz,
  dernier_appel_le   timestamptz,
  created_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interop_connecteurs_actif
  ON interop_connecteurs (actif, expire_le);
CREATE INDEX IF NOT EXISTS idx_interop_connecteurs_aerodrome
  ON interop_connecteurs (aerodrome_id);

CREATE TABLE IF NOT EXISTS interop_audit (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connecteur_id  uuid REFERENCES interop_connecteurs(id) ON DELETE SET NULL,
  route          text NOT NULL,
  methode        text NOT NULL DEFAULT 'GET',
  statut         integer NOT NULL DEFAULT 200,
  aerodrome_id   uuid,
  metadata       jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interop_audit_connecteur
  ON interop_audit (connecteur_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interop_audit_created
  ON interop_audit (created_at DESC);

ALTER TABLE interop_connecteurs ENABLE ROW LEVEL SECURITY;
ALTER TABLE interop_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "interop_connecteurs_admin" ON interop_connecteurs;
CREATE POLICY "interop_connecteurs_admin" ON interop_connecteurs
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "interop_audit_admin" ON interop_audit;
CREATE POLICY "interop_audit_admin" ON interop_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- Index de performance pour le passage à l'échelle (20+ aérodromes,
-- dizaines de surveillances, centaines d'écarts/dossiers).
CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome_statut
  ON ecarts (aerodrome_id, statut);
CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome_niveau
  ON ecarts (aerodrome_id, niveau_risque);
CREATE INDEX IF NOT EXISTS idx_ecarts_created
  ON ecarts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecarts_deleted
  ON ecarts (deleted_at) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_surveillances_aerodrome_date
  ON surveillances (aerodrome_id, date_debut DESC);
CREATE INDEX IF NOT EXISTS idx_surveillances_aerodrome_statut
  ON surveillances (aerodrome_id, statut);

CREATE INDEX IF NOT EXISTS idx_plannings_aerodrome_date
  ON plannings (aerodrome_id, date_debut DESC);
CREATE INDEX IF NOT EXISTS idx_plannings_aerodrome_statut
  ON plannings (aerodrome_id, statut);

CREATE INDEX IF NOT EXISTS idx_dossiers_aerodrome_statut
  ON dossiers (aerodrome_id, statut);
CREATE INDEX IF NOT EXISTS idx_dossiers_statut_date_limite
  ON dossiers (statut, date_limite);
CREATE INDEX IF NOT EXISTS idx_dossiers_updated
  ON dossiers (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_sent
  ON notifications (user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_non_lues
  ON notifications (user_id) WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_evenements_aerodrome_date
  ON evenements_securite (aerodrome_id, date DESC);

CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_aerodrome_statut
  ON self_assessment_campaigns (aerodrome_id, statut, date_cible);

CREATE INDEX IF NOT EXISTS idx_regulatory_suivi_aerodrome_update
  ON regulatory_update_suivi (aerodrome_id, update_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON interop_connecteurs TO authenticated;
GRANT SELECT, INSERT ON interop_audit TO authenticated;

-- ============================================================
-- FIN SECTION 43 — INTEROPÉRABILITÉ ENCADRÉE & PERFORMANCE
-- ============================================================

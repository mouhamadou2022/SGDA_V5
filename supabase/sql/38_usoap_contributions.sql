-- SGDA V5 — Partie 38 : USOAP CMA AGA — Contributions humaines,
-- demandes de preuves/corrections, traçabilité et leçons apprises (section 55)
--
-- Les inspecteurs et l'admin peuvent créer des demandes de correction, des
-- suggestions ou des demandes de preuves ciblées (notamment par PQ). L'admin
-- contrôle, accepte/refuse et clôture ; chaque transition est tracée dans un
-- journal d'événements append-only et dans le journal d'audit USOAP.
-- Les leçons apprises validées alimentent l'assistant AERORISQ et le retour
-- d'expérience (aucune écriture automatique de statut officiel).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 55.1 — CONTRIBUTIONS (CORRECTIONS, SUGGESTIONS, PREUVES)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_contributions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id        uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  cible_type      text NOT NULL CHECK (cible_type IN (
                    'pq', 'preuve', 'evaluation', 'document', 'pac',
                    'resultat_officiel', 'deficience', 'referentiel', 'autre')),
  cible_id        uuid,
  cible_libelle   text,
  type_demande    text NOT NULL CHECK (type_demande IN (
                    'correction', 'suggestion', 'demande_preuve', 'demande_evaluation')),
  titre           text NOT NULL,
  motif           text,
  proposition     jsonb NOT NULL DEFAULT '{}'::jsonb,
  priorite        text NOT NULL DEFAULT 'moyenne'
                  CHECK (priorite IN ('basse', 'moyenne', 'haute', 'critique')),
  echeance        date,
  statut          text NOT NULL DEFAULT 'ouverte'
                  CHECK (statut IN ('ouverte', 'en_revue', 'acceptee', 'refusee', 'appliquee', 'cloturee')),
  origine         text NOT NULL DEFAULT 'humain'
                  CHECK (origine IN ('humain', 'ia', 'import_oaci')),
  source_reference text,
  cle_externe     text UNIQUE,
  demandeur_id    uuid,
  demandeur_role  text,
  traite_par      uuid,
  traite_le       timestamptz,
  decision_motif  text,
  lecon_apprise   text,
  applique_par    uuid,
  applique_le     timestamptz,
  note_application text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_contrib_cycle
  ON usoap_contributions (cycle_id, statut, priorite);
CREATE INDEX IF NOT EXISTS idx_usoap_contrib_cible
  ON usoap_contributions (cible_type, cible_id);
CREATE INDEX IF NOT EXISTS idx_usoap_contrib_demandeur
  ON usoap_contributions (demandeur_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_contributions_touch ON usoap_contributions;
CREATE TRIGGER trg_usoap_contributions_touch
  BEFORE UPDATE ON usoap_contributions
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- ============================================================
-- SECTION 55.2 — HISTORIQUE APPEND-ONLY DES CONTRIBUTIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_contribution_evenements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid NOT NULL REFERENCES usoap_contributions(id) ON DELETE CASCADE,
  type_evenement  text NOT NULL,
  acteur_id       uuid,
  acteur_role     text,
  avant           jsonb,
  apres           jsonb,
  message         text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_contrib_evt
  ON usoap_contribution_evenements (contribution_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_contribution_evt_guard ON usoap_contribution_evenements;
CREATE TRIGGER trg_usoap_contribution_evt_guard
  BEFORE UPDATE OR DELETE ON usoap_contribution_evenements
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- ============================================================
-- SECTION 55.3 — LEÇONS APPRISES (RETOUR D'EXPÉRIENCE AERORISQ)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_lecons_apprises (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id            uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  contribution_id     uuid UNIQUE REFERENCES usoap_contributions(id) ON DELETE SET NULL,
  cible_type          text,
  cible_id            uuid,
  cible_libelle       text,
  contexte            text,
  erreur_constatee    text,
  correction_appliquee text,
  regle_a_appliquer   text,
  origine             text NOT NULL DEFAULT 'correction_humaine'
                      CHECK (origine IN ('correction_humaine', 'import_oaci', 'suggestion')),
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_lecons_cycle
  ON usoap_lecons_apprises (cycle_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_lecons_guard ON usoap_lecons_apprises;
CREATE TRIGGER trg_usoap_lecons_guard
  BEFORE UPDATE OR DELETE ON usoap_lecons_apprises
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- ============================================================
-- SECTION 55.4 — RLS DES CONTRIBUTIONS ET LEÇONS APPRISES
-- ============================================================

ALTER TABLE usoap_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE usoap_contribution_evenements ENABLE ROW LEVEL SECURITY;
ALTER TABLE usoap_lecons_apprises ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS usoap_contributions_select ON usoap_contributions;
CREATE POLICY usoap_contributions_select ON usoap_contributions
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_contributions_insert ON usoap_contributions;
CREATE POLICY usoap_contributions_insert ON usoap_contributions
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_contributions_update ON usoap_contributions;
CREATE POLICY usoap_contributions_update ON usoap_contributions
  FOR UPDATE TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS usoap_contrib_evt_select ON usoap_contribution_evenements;
CREATE POLICY usoap_contrib_evt_select ON usoap_contribution_evenements
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_contrib_evt_insert ON usoap_contribution_evenements;
CREATE POLICY usoap_contrib_evt_insert ON usoap_contribution_evenements
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_lecons_select ON usoap_lecons_apprises;
CREATE POLICY usoap_lecons_select ON usoap_lecons_apprises
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector', 'dg_anacim'));

DROP POLICY IF EXISTS usoap_lecons_insert ON usoap_lecons_apprises;
CREATE POLICY usoap_lecons_insert ON usoap_lecons_apprises
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

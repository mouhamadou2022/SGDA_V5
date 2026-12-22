-- ============================================================
-- SGDA V5 — Partie 24 : campagnes d'auto-évaluation exploitant
-- Fichier idempotent — exécuter après 23_aerorisq_preparation_exploitant.sql.
-- ============================================================
-- SECTION 41 — CAMPAGNES D'AUTO-ÉVALUATION PLANIFIÉES
--
-- Une campagne est rattachée à un aérodrome et, en général, à un planning de
-- surveillance. Elle porte une date cible (proposée par l'ANACIM, confirmable
-- ou reportable par l'exploitant), un périmètre, et les réponses standard/SGS
-- ainsi que les scores figés lors de la transmission.
--
-- Accès :
--   - lecture : rôles ANACIM + rôles exploitants de leur aérodrome ;
--   - écriture : admin/inspector + point focal de son aérodrome ;
--   - le DG exploitant et le personnel exploitant restent en lecture seule.
-- ============================================================

CREATE TABLE IF NOT EXISTS self_assessment_campaigns (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id             uuid NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  planning_id              uuid REFERENCES plannings(id) ON DELETE SET NULL,
  surveillance_id          uuid REFERENCES surveillances(id) ON DELETE SET NULL,
  type                     text NOT NULL DEFAULT 'preparation'
                           CHECK (type IN ('preparation', 'periodique', 'ciblee', 'reglementaire', 'pac', 'post_surveillance')),
  titre                    text NOT NULL,
  portee                   jsonb NOT NULL DEFAULT '[]'::jsonb,
  date_cible               timestamptz NOT NULL,
  date_confirmee           timestamptz,
  statut                   text NOT NULL DEFAULT 'planifiee'
                           CHECK (statut IN ('planifiee', 'confirmee', 'report_demandee', 'en_cours', 'transmise', 'cloturee', 'annulee')),
  report_demande_le        timestamptz,
  report_demande_par       uuid,
  report_motif             text,
  report_date_proposee     timestamptz,
  report_decision          text CHECK (report_decision IN ('acceptee', 'refusee')),
  report_decide_le         timestamptz,
  report_decide_par        uuid,
  reponses_standard        jsonb NOT NULL DEFAULT '{}'::jsonb,
  sgs_reponses             jsonb NOT NULL DEFAULT '{}'::jsonb,
  progression              integer NOT NULL DEFAULT 0,
  score_standard           integer,
  score_sgs                integer,
  transmise_le             timestamptz,
  transmise_par            uuid,
  rappels_envoyes          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by               uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_aerodrome
  ON self_assessment_campaigns (aerodrome_id, date_cible DESC);
CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_planning
  ON self_assessment_campaigns (planning_id) WHERE planning_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_statut
  ON self_assessment_campaigns (statut, date_cible);

-- Une seule campagne de préparation active par planning.
CREATE UNIQUE INDEX IF NOT EXISTS uq_campagne_preparation_planning
  ON self_assessment_campaigns (planning_id, type)
  WHERE planning_id IS NOT NULL AND statut <> 'annulee';

ALTER TABLE self_assessment_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campagnes_auto_eval_select" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_select" ON self_assessment_campaigns
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector', 'dg_anacim')
    OR (
      get_user_role() IN ('dg_operator', 'focal_operator', 'staff_operator')
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "campagnes_auto_eval_insert" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_insert" ON self_assessment_campaigns
  FOR INSERT TO authenticated
  WITH CHECK (
    get_user_role() IN ('admin', 'inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "campagnes_auto_eval_update" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_update" ON self_assessment_campaigns
  FOR UPDATE TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  )
  WITH CHECK (
    get_user_role() IN ('admin', 'inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "campagnes_auto_eval_delete" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_delete" ON self_assessment_campaigns
  FOR DELETE TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'));

GRANT SELECT, INSERT, UPDATE ON self_assessment_campaigns TO authenticated;

-- ============================================================
-- FIN SECTION 41 — CAMPAGNES D'AUTO-ÉVALUATION PLANIFIÉES
-- ============================================================

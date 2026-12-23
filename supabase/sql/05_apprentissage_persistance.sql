-- ============================================================
-- SGDA V5 ? Sch?ma SQL : lot 05/08
-- Boucle d?apprentissage, persistance serveur et calibration/carri?re
-- Regroupe les anciennes parties : 14_boucle_apprentissage, 15_persistance_serveur, 16_calibration_parametres_carriere
-- Idempotent ? ex?cuter les lots 01 ? 08 dans l'ordre dans Supabase SQL Editor.
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 14/18 : Boucle d?apprentissage AERORISQ (section 24)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- ║  SECTION 24 — BOUCLE D'APPRENTISSAGE AERORISQ            ║
-- ║  Rattrapage des migrations 2026-07-08 → 2026-08-25       ║
-- ║                                                          ║
-- ║  24.A  ia_model_state        — poids des modèles ML      ║
-- ║  24.B  ia_feedback           — votes utilisateurs         ║
-- ║  24.C  ia_thresholds         — seuils dynamiques          ║
-- ║  24.D  ia_decisions          — historique décisions       ║
-- ║  24.E  decision outcomes     — évaluation auto 6 mois     ║
-- ║  24.F  ia_bayes_network_state— réseau bayésien causal    ║
-- ║  24.G  ml_samples            — échantillons ML terrain    ║
-- ╚══════════════════════════════════════════════════════════╝

-- ------------------------------------------------------------
-- 24.A — TABLE ia_model_state
-- Persistance durable des modèles entraînés (Bayesian, LSTM, XGBoost, RF, Ensemble)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_model_state (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Clé unique : modèle + aérodrome (optionnel)
  model_name    TEXT NOT NULL,
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,

  -- Version du modèle
  version       INTEGER NOT NULL DEFAULT 1,

  -- Poids et paramètres (JSON)
  weights       JSONB NOT NULL DEFAULT '{}',
  biases        JSONB NOT NULL DEFAULT '{}',

  -- Métriques
  total_feedbacks  INTEGER NOT NULL DEFAULT 0,
  accuracy_history  JSONB NOT NULL DEFAULT '[]',
  learning_rate    NUMERIC NOT NULL DEFAULT 0.05,

  -- Données spécifiques au modèle (ex: aerodrome_specific pour Bayesian)
  model_data    JSONB NOT NULL DEFAULT '{}',

  -- Flag actif
  actif         BOOLEAN NOT NULL DEFAULT true,

  UNIQUE(model_name, aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_ia_model_state_model ON ia_model_state(model_name);
CREATE INDEX IF NOT EXISTS idx_ia_model_state_aerodrome ON ia_model_state(aerodrome_id);

CREATE OR REPLACE FUNCTION trigger_ia_model_state_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_model_state_updated_at ON ia_model_state;
CREATE TRIGGER trg_ia_model_state_updated_at
  BEFORE UPDATE ON ia_model_state
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_model_state_updated_at();

ALTER TABLE ia_model_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_model_state_select_all ON ia_model_state;
CREATE POLICY ia_model_state_select_all ON ia_model_state
  FOR SELECT USING (get_user_role() IN ('admin','super_admin','inspector','focal_operator'));

DROP POLICY IF EXISTS ia_model_state_insert_admin ON ia_model_state;
CREATE POLICY ia_model_state_insert_admin ON ia_model_state
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','super_admin'));

DROP POLICY IF EXISTS ia_model_state_update_admin ON ia_model_state;
CREATE POLICY ia_model_state_update_admin ON ia_model_state
  FOR UPDATE USING (get_user_role() IN ('admin','super_admin'));

-- ------------------------------------------------------------
-- 24.B — TABLE ia_feedback + vue d'agrégation
-- Apprentissage continu AERORISQ : votes des engines décisionnels
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Engine qui a produit la décision
  engine_type   TEXT NOT NULL CHECK (engine_type IN ('riskProfile','compliance','recommendation','certificate','team')),

  -- Contexte
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  planning_id   UUID REFERENCES plannings(id) ON DELETE SET NULL,
  surveillance_id UUID REFERENCES surveillances(id) ON DELETE SET NULL,
  user_id       UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- qui a voté

  -- Décision originale
  decision_type TEXT NOT NULL,
  decision_data JSONB DEFAULT '{}',

  -- Feedback
  vote          TEXT NOT NULL CHECK (vote IN ('pertinent','non_pertinent','partiellement')),
  commentaire   TEXT,

  -- Flag de synchro
  synced_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ia_feedback_aerodrome ON ia_feedback(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_ia_feedback_engine ON ia_feedback(engine_type);
CREATE INDEX IF NOT EXISTS idx_ia_feedback_user ON ia_feedback(user_id);

-- 2026-10-08 — engine_type 'aerodromeEnrichment' manquant : le code
-- (EngineType, engineFeedback) l'émet depuis le formulaire aérodrome mais le
-- CHECK le rejetait, tuant tout le batch syncIAFeedbacks (upsert atomique).
-- À appliquer dans Supabase.
ALTER TABLE ia_feedback DROP CONSTRAINT IF EXISTS ia_feedback_engine_type_check;
ALTER TABLE ia_feedback ADD CONSTRAINT ia_feedback_engine_type_check CHECK (engine_type IN (
  'riskProfile','compliance','recommendation','certificate','team','aerodromeEnrichment'
));

CREATE OR REPLACE FUNCTION trigger_ia_feedback_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_feedback_updated_at ON ia_feedback;
CREATE TRIGGER trg_ia_feedback_updated_at
  BEFORE UPDATE ON ia_feedback
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_feedback_updated_at();

ALTER TABLE ia_feedback ENABLE ROW LEVEL SECURITY;

-- Lecture : admin et inspecteurs voient tout, operateurs voient leur aérodrome
DROP POLICY IF EXISTS ia_feedback_select_all ON ia_feedback;
CREATE POLICY ia_feedback_select_all ON ia_feedback
  FOR SELECT USING (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Écriture : tout utilisateur authentifié peut créer un feedback
DROP POLICY IF EXISTS ia_feedback_insert_all ON ia_feedback;
CREATE POLICY ia_feedback_insert_all ON ia_feedback
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Mise à jour : seul l'auteur ou admin peut modifier
DROP POLICY IF EXISTS ia_feedback_update_owner ON ia_feedback;
CREATE POLICY ia_feedback_update_owner ON ia_feedback
  FOR UPDATE USING (
    user_id = auth.uid()
    OR get_user_role() IN ('admin','super_admin')
  );

-- Vue aggrégée pour le tableau de bord AERORISQ
CREATE OR REPLACE VIEW v_ia_feedback_stats AS
SELECT
  aerodrome_id,
  engine_type,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE vote = 'pertinent') AS pertinents,
  CASE WHEN COUNT(*) > 0
    THEN ROUND(COUNT(*) FILTER (WHERE vote = 'pertinent')::numeric / COUNT(*) * 100)
    ELSE 0
  END AS taux_pertinence,
  MAX(created_at) AS dernier_feedback
FROM ia_feedback
GROUP BY aerodrome_id, engine_type;

-- ------------------------------------------------------------
-- 24.C — TABLE ia_thresholds — seuils dynamiques persistés
-- Chargés par le cron recalculate-risk avant calculateGlobalScore()
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_thresholds (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  parametre     TEXT NOT NULL UNIQUE,
  valeur        NUMERIC NOT NULL,
  engine        TEXT NOT NULL DEFAULT 'recommendation',
  raison        TEXT,
  actif         BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS idx_ia_thresholds_engine ON ia_thresholds(engine);
CREATE INDEX IF NOT EXISTS idx_ia_thresholds_actif ON ia_thresholds(actif);

CREATE OR REPLACE FUNCTION trigger_ia_thresholds_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_thresholds_updated_at ON ia_thresholds;
CREATE TRIGGER trg_ia_thresholds_updated_at
  BEFORE UPDATE ON ia_thresholds
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_thresholds_updated_at();

ALTER TABLE ia_thresholds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_thresholds_select_all ON ia_thresholds;
CREATE POLICY ia_thresholds_select_all ON ia_thresholds
  FOR SELECT USING (get_user_role() IN ('admin','super_admin','inspector','focal_operator'));

DROP POLICY IF EXISTS ia_thresholds_insert_admin ON ia_thresholds;
CREATE POLICY ia_thresholds_insert_admin ON ia_thresholds
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','super_admin'));

DROP POLICY IF EXISTS ia_thresholds_update_admin ON ia_thresholds;
CREATE POLICY ia_thresholds_update_admin ON ia_thresholds
  FOR UPDATE USING (get_user_role() IN ('admin','super_admin'));

-- ------------------------------------------------------------
-- 24.D — TABLE ia_decisions — historique des décisions AERORISQ
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_decisions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  type          TEXT NOT NULL CHECK (type IN ('recommendation','certificat','declencheur','type_suggestion')),
  date_decision TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Décision originale
  recommendation_action TEXT,
  recommendation_type   TEXT,
  recommendation_urgence TEXT,
  certificat_action     TEXT,
  declencheur_type      TEXT,
  suggestion_type       TEXT,
  suggestion_confiance  NUMERIC,

  -- Suivi
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','applied','dismissed','expired')),
  effectiveness TEXT NOT NULL DEFAULT 'non_evalue' CHECK (effectiveness IN ('efficace','partiel','inefficace','non_evalue')),
  applied_at    TIMESTAMPTZ,
  commentaire   TEXT,

  -- Confiance mesurée à l'instant de la décision
  confiance     NUMERIC DEFAULT 50
);

CREATE INDEX IF NOT EXISTS idx_ia_decisions_aerodrome ON ia_decisions(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_ia_decisions_status ON ia_decisions(status);
CREATE INDEX IF NOT EXISTS idx_ia_decisions_type ON ia_decisions(type);

CREATE OR REPLACE FUNCTION trigger_ia_decisions_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_decisions_updated_at ON ia_decisions;
CREATE TRIGGER trg_ia_decisions_updated_at
  BEFORE UPDATE ON ia_decisions
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_decisions_updated_at();

ALTER TABLE ia_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_decisions_select_all ON ia_decisions;
CREATE POLICY ia_decisions_select_all ON ia_decisions
  FOR SELECT USING (
    -- Rôles réels en base : 'inspector' / 'focal_operator' (jamais 'inspecteur',
    -- qui ne matchait aucune ligne). Les inspecteurs sont nationaux ; un
    -- exploitant ne voit que son aérodrome (via auth_id, jamais id = auth.uid()).
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS ia_decisions_insert_all ON ia_decisions;
CREATE POLICY ia_decisions_insert_all ON ia_decisions
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS ia_decisions_update_owner ON ia_decisions;
CREATE POLICY ia_decisions_update_owner ON ia_decisions
  FOR UPDATE
  USING (
    -- Sans ce droit, checklistFeedbackEngine (créer → appliquer → évaluer)
    -- voyait ses UPDATE ignorés en silence quand la checklist était signée
    -- par un inspecteur : aucune décision n'était évaluée.
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  )
  WITH CHECK (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Vue agrégée : taux d'application et d'efficacité par aérodrome
CREATE OR REPLACE VIEW v_ia_decision_stats AS
SELECT
  aerodrome_id,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE status = 'applied') AS appliquees,
  COUNT(*) FILTER (WHERE effectiveness = 'efficace') AS efficaces,
  CASE WHEN COUNT(*) > 0
    THEN ROUND(COUNT(*) FILTER (WHERE status = 'applied')::numeric / COUNT(*) * 100)
    ELSE 0
  END AS taux_application,
  CASE WHEN COUNT(*) FILTER (WHERE status = 'applied') > 0
    THEN ROUND(COUNT(*) FILTER (WHERE effectiveness = 'efficace')::numeric / COUNT(*) FILTER (WHERE status = 'applied') * 100)
    ELSE 0
  END AS taux_efficacite,
  MAX(created_at) AS derniere_decision
FROM ia_decisions
GROUP BY aerodrome_id;

-- ------------------------------------------------------------
-- 24.E — DECISION OUTCOMES : évaluation automatique des décisions
-- Relie chaque décision → évolution du score 6 mois après
-- Boucle d'apprentissage décision → outcome
-- ------------------------------------------------------------

-- Colonnes de suivi d'évolution à ia_decisions
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_before       NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_after_3m     NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_after_6m     NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_delta_6m     NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_tendance_at_outcome TEXT;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS evaluated_at       TIMESTAMPTZ;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS auto_evaluated     BOOLEAN DEFAULT false;

-- TABLE score_history (si pas déjà créée ailleurs)
CREATE TABLE IF NOT EXISTS score_history (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  score_global  NUMERIC NOT NULL,
  c1            NUMERIC,
  c2            NUMERIC,
  c3            NUMERIC,
  c4            NUMERIC,
  c5            NUMERIC,
  niveau        TEXT,
  tendance      TEXT,
  computed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_score_history_aerodrome ON score_history(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_score_history_computed ON score_history(aerodrome_id, computed_at);

-- RLS score_history — sans policy d'écriture, tout insert client renvoie 403
-- et l'historique n'est alimenté que par le cron (service_role).
ALTER TABLE score_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "score_history_select" ON score_history;
CREATE POLICY "score_history_select" ON score_history
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "score_history_write" ON score_history;
CREATE POLICY "score_history_write" ON score_history
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Fonction d'évaluation automatique
CREATE OR REPLACE FUNCTION evaluate_decision_outcomes()
RETURNS TABLE (
  decision_id       UUID,
  aerodrome_id      UUID,
  score_before      NUMERIC,
  score_after_6m    NUMERIC,
  delta             NUMERIC,
  effectiveness     TEXT
) AS $$
DECLARE
  rec RECORD;
  v_score_before NUMERIC;
  v_score_after_6m NUMERIC;
  v_score_after_3m NUMERIC;
  v_tendance TEXT;
  v_delta NUMERIC;
  v_effectiveness TEXT;
BEGIN
  FOR rec IN
    SELECT d.id, d.aerodrome_id, d.date_decision
    FROM ia_decisions d
    WHERE d.evaluated_at IS NULL
      AND d.date_decision <= NOW() - INTERVAL '6 months'
      AND d.status IN ('applied', 'pending')
    ORDER BY d.date_decision
  LOOP
    -- Score à la date de la décision (score_history le plus proche avant la décision)
    SELECT sh.score_global INTO v_score_before
    FROM score_history sh
    WHERE sh.aerodrome_id = rec.aerodrome_id
      AND sh.computed_at <= rec.date_decision
    ORDER BY sh.computed_at DESC
    LIMIT 1;

    -- Score 3 mois après la décision
    SELECT sh.score_global INTO v_score_after_3m
    FROM score_history sh
    WHERE sh.aerodrome_id = rec.aerodrome_id
      AND sh.computed_at >= rec.date_decision + INTERVAL '3 months'
      AND sh.computed_at <= rec.date_decision + INTERVAL '4 months'
    ORDER BY sh.computed_at ASC
    LIMIT 1;

    -- Score 6 mois après la décision (fenêtre 5-8 mois)
    SELECT sh.score_global, sh.tendance INTO v_score_after_6m, v_tendance
    FROM score_history sh
    WHERE sh.aerodrome_id = rec.aerodrome_id
      AND sh.computed_at >= rec.date_decision + INTERVAL '5 months'
      AND sh.computed_at <= rec.date_decision + INTERVAL '8 months'
    ORDER BY sh.computed_at ASC
    LIMIT 1;

    -- Si pas de score 6 mois après, prendre le dernier score disponible
    IF v_score_after_6m IS NULL THEN
      SELECT sh.score_global, sh.tendance INTO v_score_after_6m, v_tendance
      FROM score_history sh
      WHERE sh.aerodrome_id = rec.aerodrome_id
      ORDER BY sh.computed_at DESC
      LIMIT 1;
    END IF;

    -- Calculer le delta et l'effectiveness
    IF v_score_before IS NOT NULL AND v_score_after_6m IS NOT NULL THEN
      v_delta := v_score_after_6m - v_score_before;

      IF v_delta > 5 THEN
        v_effectiveness := 'efficace';
      ELSIF v_delta >= -5 THEN
        v_effectiveness := 'partiel';
      ELSE
        v_effectiveness := 'inefficace';
      END IF;

      -- Mettre à jour la décision
      UPDATE ia_decisions
      SET
        score_before = v_score_before,
        score_after_3m = v_score_after_3m,
        score_after_6m = v_score_after_6m,
        score_delta_6m = v_delta,
        score_tendance_at_outcome = v_tendance,
        effectiveness = v_effectiveness,
        evaluated_at = NOW(),
        auto_evaluated = true
      WHERE id = rec.id;

      decision_id := rec.id;
      aerodrome_id := rec.aerodrome_id;
      score_before := v_score_before;
      score_after_6m := v_score_after_6m;
      delta := v_delta;
      effectiveness := v_effectiveness;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Vue : bilan des outcomes par aérodrome
CREATE OR REPLACE VIEW v_decision_outcome_stats AS
SELECT
  d.aerodrome_id,
  COUNT(*) AS total_evaluees,
  COUNT(*) FILTER (WHERE d.effectiveness = 'efficace') AS efficaces,
  COUNT(*) FILTER (WHERE d.effectiveness = 'partiel') AS partielles,
  COUNT(*) FILTER (WHERE d.effectiveness = 'inefficace') AS inefficaces,
  ROUND(AVG(d.score_delta_6m) FILTER (WHERE d.score_delta_6m IS NOT NULL), 1) AS delta_moyen,
  MAX(d.evaluated_at) AS derniere_evaluation
FROM ia_decisions d
WHERE d.auto_evaluated = true
GROUP BY d.aerodrome_id;

-- ------------------------------------------------------------
-- 24.F — TABLE ia_bayes_network_state
-- État du réseau bayésien causal par aérodrome et domaine bow-tie.
-- Supabase est l'autorité unique. IndexedDB sert de cache de lecture.
-- Chaque ligne = les CPT (observations incluses) d'un réseau pour un couple.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_bayes_network_state (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  bow_tie_domaine TEXT NOT NULL,
  noeuds JSONB NOT NULL DEFAULT '[]'::jsonb,
  nb_observations_total INTEGER NOT NULL DEFAULT 0,
  derniere_maj TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Une seule ligne par couple (aerodrome, domaine)
  CONSTRAINT uq_aerodrome_domaine UNIQUE (aerodrome_id, bow_tie_domaine)
);

-- Index pour chargement rapide par aérodrome
CREATE INDEX IF NOT EXISTS idx_bayes_network_aerodrome ON ia_bayes_network_state(aerodrome_id);

-- Index pour les mises à jour récentes
CREATE INDEX IF NOT EXISTS idx_bayes_network_maj ON ia_bayes_network_state(derniere_maj DESC);

COMMENT ON TABLE ia_bayes_network_state IS 'État persistant du réseau bayésien causal (CPT + observations) par aérodrome/domaine';
COMMENT ON COLUMN ia_bayes_network_state.noeuds IS 'JSON : tableau BayesNode[] avec les CPT complètes (table + observations)';
COMMENT ON COLUMN ia_bayes_network_state.nb_observations_total IS 'Somme de toutes les observations sur tous les nœuds, utilisée pour calculer la confiance';

-- ------------------------------------------------------------
-- 24.G — TABLE ml_samples — échantillons ML labellisés terrain
-- Chaque signature de checklist crée un échantillon :
--   features = profil de risque AVANT inspection (prédiction formule)
--   label    = conformité réellement constatée (taux SA/NS → niveau)
-- Matière première des modèles ML (Random Forest navigateur aujourd'hui,
-- XGBoost/fine-tuning serveur demain).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_samples (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    text NOT NULL,
  surveillance_id text NOT NULL,
  features        jsonb NOT NULL,
  label           text NOT NULL CHECK (label IN ('critique', 'eleve', 'moyen', 'faible')),
  label_source    text NOT NULL DEFAULT 'terrain',
  contexte        jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (surveillance_id, aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_ml_samples_aero    ON ml_samples (aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_ml_samples_created ON ml_samples (created_at);

-- ------------------------------------------------------------
-- 24.H — TABLE prediction_suivi — prédictions 3m/6m à vérifier
-- Chaque recalcul (cron recalculate-risk) enregistre ses prédictions ;
-- le cron evaluer-predictions compare au score réel (score_history) une fois
-- l'horizon atteint et publie MAE/biais dans ia_thresholds (pred_mae_3m,
-- pred_biais_3m, pred_mae_6m, pred_biais_6m). Mesure d'abord, correction ensuite.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prediction_suivi (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    uuid REFERENCES aerodromes(id) ON DELETE CASCADE,
  predicted_at    timestamptz NOT NULL DEFAULT now(),
  pred_3m         numeric NOT NULL,
  pred_6m         numeric NOT NULL,
  verifie_3m      boolean NOT NULL DEFAULT false,
  verifie_6m      boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prediction_suivi_aero ON prediction_suivi (aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_prediction_suivi_date ON prediction_suivi (predicted_at);

-- RLS + lecture authentifiée (LOT 0 SÉCURITÉ 2026-12) : le tableau de bord
-- d'apprentissage lit via /api/ia/apprentissage-status (serveur protégé).
ALTER TABLE prediction_suivi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "prediction_suivi_lecture_publique" ON prediction_suivi;
DROP POLICY IF EXISTS "prediction_suivi_lecture_authentifiee" ON prediction_suivi;
CREATE POLICY "prediction_suivi_lecture_authentifiee" ON prediction_suivi
  FOR SELECT TO authenticated USING (true);

-- ============================================================
-- FIN SECTION 24 — BOUCLE D'APPRENTISSAGE AERORISQ
-- ============================================================

-- ╔════════════════════════════════════════════════════════════════════════════╗
-- ║  NOTE : Fichiers migrations archivés (2026-08-25)                         ║
-- ║                                                                           ║
-- ║  Les fichiers migrations/ étaient des patches incrémentaux.               ║
-- ║  Tout est désormais consolidé dans ce fichier unique.                     ║
-- ║  → Archivés dans _archived_migrations/ (à supprimer après validation)    ║
-- ╚════════════════════════════════════════════════════════════════════════════╝


-- ============================================================

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/15_persistance_serveur.sql
-- ============================================================

-- ============================================================
-- SGDA V5 ? Partie 15/18 : Persistance serveur exemptions, enqu?tes, templates et m?moire checklist (sections 25 ? 28)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 25 — PERSISTANCE SERVEUR DES EXEMPTIONS (2026-09-20)
-- La table existait (RLS + politiques 7.10) mais n'était ni lue ni écrite
-- (données 100 % locales). Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
-- Colonnes métier du slice (mesures imbriquées en JSONB, comme
-- checklist_hierarchy sur surveillances).
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS reference            text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS parent_id            uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS parent_type          text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS certification_id     uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS homologation_id      uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS aerodrome_id         uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_demande         timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS domaines_concerne    jsonb DEFAULT '[]'::jsonb;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS description          text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS etude_securite_url   text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS formulaire_dg_url    text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS decision             text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS numero_arrete        text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_arrete          timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_debut           timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_fin             timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_fin_prevue      timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS duree_mois           integer;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS statut               text DEFAULT 'active';
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS mesures              jsonb DEFAULT '[]'::jsonb;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS created_at           timestamptz DEFAULT now();
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS updated_at           timestamptz DEFAULT now();
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS created_by           uuid;

-- updated_at automatique (même trigger que les autres tables si présent).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_exemptions_updated_at') THEN
    CREATE TRIGGER trg_exemptions_updated_at
      BEFORE UPDATE ON exemptions
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Fonction utilitaire absente sur certaines bases : non bloquant.
  NULL;
END $$;

-- ============================================================
-- SECTION 26 — PERSISTANCE SERVEUR DES ENQUÊTES + RÉPONSES (2026-09-20)
-- Les enquêtes et leurs réponses étaient 100 % locales (perdues au
-- rechargement — les réponses alimentent le score C1 via profilsSlice).
-- La table delegations existait déjà (ligne 1275) mais n'était ni lue
-- ni écrite : aucun changement SQL requis pour elle.
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
CREATE TABLE IF NOT EXISTS enquetes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  reference       TEXT,
  titre           TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  type_enquete    TEXT NOT NULL DEFAULT '',
  aerodrome_ids   JSONB NOT NULL DEFAULT '[]'::jsonb,
  questions       JSONB NOT NULL DEFAULT '[]'::jsonb,
  deadline        TIMESTAMPTZ,
  statut          TEXT NOT NULL DEFAULT 'brouillon',
  created_by      UUID
);

CREATE TABLE IF NOT EXISTS reponses_enquetes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  enquete_id      UUID NOT NULL REFERENCES enquetes(id) ON DELETE CASCADE,
  aerodrome_id    UUID,
  repondant_id    UUID,
  repondant_nom   TEXT NOT NULL DEFAULT '',
  repondant_role  TEXT NOT NULL DEFAULT '',
  reponses        JSONB NOT NULL DEFAULT '{}'::jsonb,
  score_c1        NUMERIC,
  submitted_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Robustesse (erreur 42703 constatée) : si les tables pré-existaient avec
-- un autre schéma, CREATE IF NOT EXISTS est sauté mais les politiques
-- ci-dessous exigent ces colonnes → on les complète (modèle SECTION 25).
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS titre TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS type_enquete TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS aerodrome_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS questions JSONB DEFAULT '[]'::jsonb;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS deadline TIMESTAMPTZ;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS statut TEXT DEFAULT 'brouillon';
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS created_by UUID;
-- Équipe pilote (chef pilote + membres) — même principe que les autres processus.
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS responsable_id UUID;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS equipe_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS chef_id UUID;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS assigne_le TIMESTAMPTZ;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS assigne_par TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS cloture_par UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS enquete_id UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS aerodrome_id UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS repondant_id UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS repondant_nom TEXT;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS repondant_role TEXT;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS reponses JSONB DEFAULT '{}'::jsonb;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS score_c1 NUMERIC;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_enquetes_statut ON enquetes(statut);
CREATE INDEX IF NOT EXISTS idx_reponses_enquete ON reponses_enquetes(enquete_id);
CREATE INDEX IF NOT EXISTS idx_reponses_aerodrome ON reponses_enquetes(aerodrome_id);

-- updated_at automatique (même garde-fou que la SECTION 25).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_enquetes_updated_at') THEN
    CREATE TRIGGER trg_enquetes_updated_at
      BEFORE UPDATE ON enquetes
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_reponses_enquetes_updated_at') THEN
    CREATE TRIGGER trg_reponses_enquetes_updated_at
      BEFORE UPDATE ON reponses_enquetes
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE enquetes ENABLE ROW LEVEL SECURITY;
ALTER TABLE reponses_enquetes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON enquetes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON reponses_enquetes TO authenticated;

-- Lecture : ANACIM + exploitants des aérodromes ciblés (ou sans filtre).
DROP POLICY IF EXISTS "enquetes_select" ON enquetes;
CREATE POLICY "enquetes_select" ON enquetes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_ids = '[]'::jsonb
      OR aerodrome_ids @> to_jsonb(get_user_aerodrome_id()::text)
    )
  );

DROP POLICY IF EXISTS "enquetes_write" ON enquetes;
CREATE POLICY "enquetes_write" ON enquetes
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "reponses_select" ON reponses_enquetes;
CREATE POLICY "reponses_select" ON reponses_enquetes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
      OR repondant_id = get_user_internal_id()
    )
  );

-- Écriture : ANACIM + tout utilisateur authentifié répondant (insert),
-- modification/suppression réservées ANACIM.
DROP POLICY IF EXISTS "reponses_insert" ON reponses_enquetes;
CREATE POLICY "reponses_insert" ON reponses_enquetes
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "reponses_update" ON reponses_enquetes;
CREATE POLICY "reponses_update" ON reponses_enquetes
  FOR UPDATE USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "reponses_delete" ON reponses_enquetes;
CREATE POLICY "reponses_delete" ON reponses_enquetes
  FOR DELETE USING (get_user_role() IN ('admin','inspector'));

-- ============================================================
-- SECTION 27 — NATURE DES TEMPLATES (2026-09-20)
-- Les templates ne sont plus que des checklists : fiches, formulaires,
-- guides cohabitent dans la même table. La sélection pour les
-- surveillances ne retient QUE les checklists (voir loadTemplates...).
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS nature text DEFAULT 'checklist';
UPDATE checklist_templates SET nature = 'checklist' WHERE nature IS NULL;

-- ============================================================
-- SECTION 28 — MÉMOIRE CHECKLIST PARTAGÉE (2026-09-20)
-- L'apprentissage (historique par item) vivait en IndexedDB par poste :
-- perdu au changement de poste, jamais mutualisé. Cette table le
-- partage entre inspecteurs (last-write-wins à l'upsert, comme exemptions).
-- id = clé composite texte (aerodrome_type_domaine_..._item), PAS un uuid.
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
CREATE TABLE IF NOT EXISTS checklist_memory (
  id                      TEXT PRIMARY KEY,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id            TEXT,
  type_inspection         TEXT,
  domaine                 TEXT,
  sous_domaine            TEXT,
  sous_sous_domaine       TEXT,
  item_id                 TEXT,
  item_numero             TEXT,
  item_description        TEXT,
  historique_resultats    JSONB NOT NULL DEFAULT '[]'::jsonb,
  taux_conformite         NUMERIC,
  nb_occurrences          INTEGER NOT NULL DEFAULT 0,
  dernier_resultat        TEXT,
  derniere_observation    TEXT,
  fichiers_types          JSONB DEFAULT '[]'::jsonb,
  confiance               NUMERIC,
  feedback_ajustement     NUMERIC,
  dernier_feedback        TIMESTAMPTZ,
  feedback_correction     TEXT,
  nb_corrections          INTEGER NOT NULL DEFAULT 0,
  nb_erreurs_correction   INTEGER NOT NULL DEFAULT 0,
  alerte_ecart_recurrent  BOOLEAN NOT NULL DEFAULT false,
  text_modifications      JSONB DEFAULT '[]'::jsonb
);

-- Robustesse (modèle SECTION 26) : complète si la table pré-existait autrement.
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS aerodrome_id TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS type_inspection TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS domaine TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS sous_domaine TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS sous_sous_domaine TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS item_id TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS item_numero TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS item_description TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS historique_resultats JSONB DEFAULT '[]'::jsonb;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS taux_conformite NUMERIC;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS nb_occurrences INTEGER DEFAULT 0;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS dernier_resultat TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS derniere_observation TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS fichiers_types JSONB DEFAULT '[]'::jsonb;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS confiance NUMERIC;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS feedback_ajustement NUMERIC;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS dernier_feedback TIMESTAMPTZ;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS feedback_correction TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS nb_corrections INTEGER DEFAULT 0;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS nb_erreurs_correction INTEGER DEFAULT 0;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS alerte_ecart_recurrent BOOLEAN DEFAULT false;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS text_modifications JSONB DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_checklist_memory_aerodrome ON checklist_memory(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_checklist_memory_item ON checklist_memory(item_id);
CREATE INDEX IF NOT EXISTS idx_checklist_memory_domaine ON checklist_memory(domaine);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_checklist_memory_updated_at') THEN
    CREATE TRIGGER trg_checklist_memory_updated_at
      BEFORE UPDATE ON checklist_memory
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE checklist_memory ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON checklist_memory TO authenticated;

-- Lecture : apprentissage mutualisé — tout ANACIM + exploitants.
DROP POLICY IF EXISTS "checklist_memory_select" ON checklist_memory;
CREATE POLICY "checklist_memory_select" ON checklist_memory
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()::text
    )
  );

-- Écriture : ANACIM (upsert last-write-wins).
DROP POLICY IF EXISTS "checklist_memory_write" ON checklist_memory;
CREATE POLICY "checklist_memory_write" ON checklist_memory
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ============================================================

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/16_calibration_parametres_carriere.sql
-- ============================================================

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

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

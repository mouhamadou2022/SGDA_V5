-- SGDA V5 — Partie 33 : USOAP CMA AGA — Évaluations internes, historique
-- et snapshots EI (section 50)
--
-- Séparation stricte : l'évaluation interne AERORISQ n'est jamais un statut
-- officiel OACI. L'EI officiel provient uniquement des résultats officiels
-- validés (partie 31). L'EI interne provient uniquement des évaluations
-- internes validées. Une PAC déclarée réalisée ne modifie jamais l'EI.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 50.1 — ÉVALUATIONS INTERNES PAR PQ / CYCLE / ÉDITION
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_evaluations (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id              uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  pq_id                 uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  edition_id            uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE RESTRICT,
  statut_interne        text NOT NULL CHECK (statut_interne IN (
                          'satisfaisant', 'non_satisfaisant', 'en_cours_analyse',
                          'a_verifier', 'na')),
  justification         text,
  synthese              text,
  statut_interne_valide text CHECK (statut_interne_valide IN (
                          'satisfaisant', 'non_satisfaisant', 'en_cours_analyse',
                          'a_verifier', 'na')),
  source_decision       text NOT NULL DEFAULT 'humain'
                        CHECK (source_decision IN ('humain', 'ia_suggestion')),
  etat_cycle_vie        text NOT NULL DEFAULT 'brouillon'
                        CHECK (etat_cycle_vie IN (
                          'brouillon', 'en_attente_validation', 'valide', 'a_reviser', 'archive')),
  a_reviser             boolean NOT NULL DEFAULT false,
  motif_a_reviser       text,
  propose_par           uuid,
  propose_le            timestamptz,
  valide_par            uuid,
  valide_le             timestamptz,
  version               integer NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, pq_id, edition_id),
  CHECK (statut_interne <> 'na' OR length(btrim(coalesce(justification, ''))) > 0),
  CHECK (etat_cycle_vie <> 'valide'
         OR (valide_par IS NOT NULL AND valide_le IS NOT NULL AND statut_interne_valide IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_usoap_evaluations_cycle
  ON usoap_evaluations (cycle_id, edition_id, etat_cycle_vie);
CREATE INDEX IF NOT EXISTS idx_usoap_evaluations_pq ON usoap_evaluations (pq_id);

DROP TRIGGER IF EXISTS trg_usoap_evaluations_touch ON usoap_evaluations;
CREATE TRIGGER trg_usoap_evaluations_touch
  BEFORE UPDATE ON usoap_evaluations
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Historique append-only des évaluations internes.
CREATE TABLE IF NOT EXISTS usoap_evaluation_historique (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id  uuid NOT NULL REFERENCES usoap_evaluations(id) ON DELETE CASCADE,
  version        integer NOT NULL,
  statut_interne text NOT NULL,
  justification  text,
  synthese       text,
  etat_cycle_vie text NOT NULL,
  a_reviser      boolean NOT NULL DEFAULT false,
  motif_a_reviser text,
  acteur_id      uuid,
  acteur_role    text,
  action         text NOT NULL,
  commentaire    text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_eval_hist_eval
  ON usoap_evaluation_historique (evaluation_id, created_at DESC);

CREATE OR REPLACE FUNCTION fn_usoap_evaluation_historique_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'L''historique des évaluations USOAP est en insertion seule';
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_eval_hist_guard ON usoap_evaluation_historique;
CREATE TRIGGER trg_usoap_eval_hist_guard
  BEFORE UPDATE OR DELETE ON usoap_evaluation_historique
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_evaluation_historique_append_only();

-- ============================================================
-- SECTION 50.2 — SNAPSHOTS EI (OFFICIEL / INTERNE)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_ei_snapshots (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id           uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  edition_id         uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE RESTRICT,
  mission_id         uuid REFERENCES usoap_missions(id) ON DELETE SET NULL,
  type_ei            text NOT NULL CHECK (type_ei IN ('officiel', 'interne')),
  portee             text NOT NULL CHECK (portee IN ('domaine', 'ec', 'ppq')),
  ec_code            text REFERENCES usoap_ec(code),
  ppq_only           boolean NOT NULL DEFAULT false,
  portee_calcul      text NOT NULL CHECK (portee_calcul IN ('mission', 'cumul_cycle', 'edition')),
  nb_satisfaisantes  integer NOT NULL DEFAULT 0,
  nb_non_satisfaisantes integer NOT NULL DEFAULT 0,
  nb_non_applicables integer NOT NULL DEFAULT 0,
  nb_non_evaluees    integer NOT NULL DEFAULT 0,
  nb_applicables     integer NOT NULL DEFAULT 0,
  valeur             numeric(5,2),
  taux_couverture    numeric(5,2),
  formule_version    text NOT NULL DEFAULT 'USOAP-EI-v1',
  declencheur        text NOT NULL CHECK (declencheur IN (
                       'mission_officielle', 'resultat_officiel_valide',
                       'resultat_officiel_corrige', 'evaluation_interne_validee',
                       'edition_activee', 'recalcul_manuel')),
  source_evenement_id uuid,
  calcule_le         timestamptz NOT NULL DEFAULT now(),
  calcule_par        uuid,
  details            jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK (portee <> 'ec' OR ec_code IS NOT NULL),
  CHECK (portee <> 'ppq' OR ppq_only = true)
);

CREATE INDEX IF NOT EXISTS idx_usoap_ei_snapshots_cycle
  ON usoap_ei_snapshots (cycle_id, edition_id, type_ei, calcule_le DESC);
CREATE INDEX IF NOT EXISTS idx_usoap_ei_snapshots_serie
  ON usoap_ei_snapshots (cycle_id, type_ei, portee, ec_code, ppq_only, calcule_le DESC);

CREATE OR REPLACE FUNCTION fn_usoap_ei_snapshots_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Les snapshots EI USOAP sont en insertion seule';
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_ei_snapshots_guard ON usoap_ei_snapshots;
CREATE TRIGGER trg_usoap_ei_snapshots_guard
  BEFORE UPDATE OR DELETE ON usoap_ei_snapshots
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_ei_snapshots_append_only();

-- Dernier snapshot par grandeur (cycle, édition, type, portée, EC, PPQ, mode).
CREATE OR REPLACE VIEW v_usoap_derniers_snapshots_ei AS
SELECT DISTINCT ON (
  cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only, portee_calcul
)
  *
FROM usoap_ei_snapshots
ORDER BY cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only,
         portee_calcul, calcule_le DESC, id DESC;

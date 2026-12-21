-- ============================================================
-- SGDA V5 — Partie 20 : AERORISQ Skills — Évaluation (L1-Éval)
-- Fichier idempotent — exécuter après 19_aerorisq_skills.sql.
-- ============================================================
-- SECTION 37 — AERORISQ SKILLS : JEUX DE TESTS INSPECTEURS ET ÉVALUATION
--
-- Un jeu de tests regroupe des cas rédigés par les inspecteurs (demande,
-- contexte, points attendus, références attendues, sections attendues,
-- éléments interdits). Une exécution évalue UNE version de Skill sur les cas
-- actifs du jeu via l'AI Gateway, puis note chaque réponse sur 5 critères :
-- pertinence, complétude, exactitude, structure, prudence.
--
-- Aucune permutation de périmètre : l'évaluation ne modifie pas le Skill, ne
-- l'active pas et ne contourne pas l'AI Gateway. Les résultats contiennent la
-- réponse produite pour revue par l'admin : accès RLS admin uniquement, aucune
-- copie dans les journaux techniques (ia_gateway_logs / ia_skill_audit).
-- ============================================================

-- Jeux de tests inspecteurs.
CREATE TABLE IF NOT EXISTS ia_eval_sets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom         text NOT NULL CHECK (char_length(nom) BETWEEN 3 AND 120),
  description text NOT NULL DEFAULT '',
  domaine     text NOT NULL DEFAULT '',
  cree_par    uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Cas de test d'un jeu. Les listes sont normalisées côté application.
CREATE TABLE IF NOT EXISTS ia_eval_cases (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id                 uuid NOT NULL REFERENCES ia_eval_sets(id) ON DELETE CASCADE,
  titre                  text NOT NULL CHECK (char_length(titre) BETWEEN 3 AND 160),
  demande                text NOT NULL CHECK (char_length(demande) BETWEEN 5 AND 4000),
  contexte               text NOT NULL DEFAULT '',
  attendus               jsonb NOT NULL DEFAULT '[]'::jsonb,
  references_attendues   jsonb NOT NULL DEFAULT '[]'::jsonb,
  interdits              jsonb NOT NULL DEFAULT '[]'::jsonb,
  sections_attendues     jsonb NOT NULL DEFAULT '[]'::jsonb,
  mots_cles_sujet        jsonb NOT NULL DEFAULT '[]'::jsonb,
  actif                  boolean NOT NULL DEFAULT true,
  ordre                  integer NOT NULL DEFAULT 0 CHECK (ordre >= 0),
  cree_par               uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_cases_set
  ON ia_eval_cases (set_id, ordre, created_at);

-- Exécutions d'évaluation (historique). ON DELETE RESTRICT sur le jeu car un
-- jeu déjà évalué ne doit pas disparaître avec son historique.
CREATE TABLE IF NOT EXISTS ia_eval_runs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id         uuid NOT NULL REFERENCES ia_eval_sets(id) ON DELETE RESTRICT,
  skill_id       text NOT NULL REFERENCES ia_skills(id) ON DELETE CASCADE,
  skill_version  integer NOT NULL CHECK (skill_version >= 1),
  empreinte      text NOT NULL DEFAULT '',
  statut         text NOT NULL DEFAULT 'termine'
                 CHECK (statut IN ('en_cours', 'termine', 'echec')),
  score_global   integer CHECK (score_global BETWEEN 0 AND 100),
  scores         jsonb NOT NULL DEFAULT '{}'::jsonb,
  modele         text,
  fournisseur    text,
  execution      text CHECK (execution IN ('local', 'cloud')),
  duree_ms       integer,
  nb_cas         integer NOT NULL DEFAULT 0,
  nb_succes      integer NOT NULL DEFAULT 0,
  nb_echecs      integer NOT NULL DEFAULT 0,
  erreur         text,
  cree_par       uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  terminee_le    timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_runs_set
  ON ia_eval_runs (set_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_eval_runs_skill
  ON ia_eval_runs (skill_id, skill_version, created_at DESC);

-- Résultats détaillés par cas. ON DELETE RESTRICT sur le cas : un cas déjà
-- évalué ne peut pas être supprimé (intégrité de l'historique).
CREATE TABLE IF NOT EXISTS ia_eval_results (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id       uuid NOT NULL REFERENCES ia_eval_runs(id) ON DELETE CASCADE,
  case_id      uuid NOT NULL REFERENCES ia_eval_cases(id) ON DELETE RESTRICT,
  statut       text NOT NULL CHECK (statut IN ('succes', 'echec')),
  reponse      text,
  scores       jsonb,
  score_global integer CHECK (score_global BETWEEN 0 AND 100),
  details      jsonb,
  fournisseur  text,
  modele       text,
  execution    text CHECK (execution IN ('local', 'cloud')),
  duree_ms     integer,
  erreur       text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_results_run
  ON ia_eval_results (run_id);
CREATE INDEX IF NOT EXISTS idx_ia_eval_results_case
  ON ia_eval_results (case_id);

-- Audit des actions d'administration de l'évaluation (métadonnées seulement :
-- jamais la demande, la réponse ni les instructions du Skill).
CREATE TABLE IF NOT EXISTS ia_eval_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acteur     uuid,
  role       text,
  action     text NOT NULL CHECK (action IN (
               'creation_jeu', 'edition_jeu', 'suppression_jeu',
               'creation_cas', 'edition_cas', 'suppression_cas',
               'execution_evaluation'
             )),
  set_id     uuid,
  case_id    uuid,
  run_id     uuid,
  metadata   jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_audit_set
  ON ia_eval_audit (set_id, created_at DESC);

-- Mise à jour automatique de updated_at.
CREATE OR REPLACE FUNCTION ia_eval_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ia_eval_sets_updated_at ON ia_eval_sets;
CREATE TRIGGER trg_ia_eval_sets_updated_at
  BEFORE UPDATE ON ia_eval_sets
  FOR EACH ROW EXECUTE FUNCTION ia_eval_touch_updated_at();

DROP TRIGGER IF EXISTS trg_ia_eval_cases_updated_at ON ia_eval_cases;
CREATE TRIGGER trg_ia_eval_cases_updated_at
  BEFORE UPDATE ON ia_eval_cases
  FOR EACH ROW EXECUTE FUNCTION ia_eval_touch_updated_at();

-- RLS : accès réservé aux administrateurs (le Studio passe par service_role).
ALTER TABLE ia_eval_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_eval_sets_admin" ON ia_eval_sets;
CREATE POLICY "ia_eval_sets_admin" ON ia_eval_sets
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_cases_admin" ON ia_eval_cases;
CREATE POLICY "ia_eval_cases_admin" ON ia_eval_cases
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_runs_admin" ON ia_eval_runs;
CREATE POLICY "ia_eval_runs_admin" ON ia_eval_runs
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_results_admin" ON ia_eval_results;
CREATE POLICY "ia_eval_results_admin" ON ia_eval_results
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_audit_admin" ON ia_eval_audit;
CREATE POLICY "ia_eval_audit_admin" ON ia_eval_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- ============================================================
-- FIN SECTION 37 — AERORISQ SKILLS ÉVALUATION
-- ============================================================

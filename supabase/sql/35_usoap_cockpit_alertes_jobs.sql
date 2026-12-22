-- SGDA V5 — Partie 35 : USOAP CMA AGA — Cockpit, alertes, événements,
-- audit, préparation de missions, simulations, exports et file de jobs (section 52)
--
-- Les alertes sont déterministes et dérivées des mêmes tables que le cockpit
-- et le portail DG. Les snapshots d'indicateurs de préparation sont des
-- historiques dérivés ; aucune table d'indicateurs n'est saisie manuellement.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 52.1 — ÉVÉNEMENTS ET AUDIT (INSERTION SEULE)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_evenements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id     uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  type_evenement text NOT NULL,
  entite_type  text NOT NULL,
  entite_id    uuid,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  acteur_id    uuid,
  acteur_role  text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_evenements_cycle ON usoap_evenements (cycle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usoap_evenements_entite ON usoap_evenements (entite_type, entite_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_evenements_guard ON usoap_evenements;
CREATE TRIGGER trg_usoap_evenements_guard
  BEFORE UPDATE OR DELETE ON usoap_evenements
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

CREATE TABLE IF NOT EXISTS usoap_audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acteur_id   uuid,
  acteur_role text,
  action      text NOT NULL,
  entite_type text NOT NULL,
  entite_id   uuid,
  avant       jsonb,
  apres       jsonb,
  motif       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_audit_entite ON usoap_audit_log (entite_type, entite_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usoap_audit_acteur ON usoap_audit_log (acteur_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_audit_guard ON usoap_audit_log;
CREATE TRIGGER trg_usoap_audit_guard
  BEFORE UPDATE OR DELETE ON usoap_audit_log
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- ============================================================
-- SECTION 52.2 — ALERTES ET PARAMÈTRES
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_parametres (
  cle         text PRIMARY KEY,
  valeur      jsonb NOT NULL,
  description text,
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO usoap_parametres (cle, valeur, description) VALUES
  ('seuils_alertes', '{"ei_ec_bas":60,"baisse_ei_points":5,"jours_retard":0}'::jsonb,
   'Seuils stratégiques USOAP (EI par EC bas, baisse EI, jours de retard)')
ON CONFLICT (cle) DO NOTHING;

CREATE TABLE IF NOT EXISTS usoap_alertes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id           uuid REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  pq_id              uuid REFERENCES usoap_pq(id) ON DELETE SET NULL,
  ec_code            text REFERENCES usoap_ec(code),
  type_alerte        text NOT NULL CHECK (type_alerte IN (
                       'pac_retard', 'pac_non_accepte', 'deficience_persistante',
                       'ec_difficulte', 'ppq_non_satisfaisante', 'preuve_efficacite_manquante',
                       'evolution_ei_defavorable', 'nouvelle_preuve', 'contradiction_potentielle',
                       'preuve_obsolete', 'evaluation_a_revoir', 'changement_referentiel',
                       'couverture_insuffisante', 'autre')),
  gravite            text NOT NULL DEFAULT 'avertissement'
                     CHECK (gravite IN ('info', 'avertissement', 'majeure', 'critique')),
  niveau_strategique boolean NOT NULL DEFAULT false,
  titre              text NOT NULL,
  detail             text,
  source_type        text,
  source_id          uuid,
  origine            text NOT NULL DEFAULT 'systeme'
                     CHECK (origine IN ('systeme', 'ia', 'humain')),
  statut             text NOT NULL DEFAULT 'nouvelle'
                     CHECK (statut IN ('nouvelle', 'en_revue', 'resolue', 'ignoree')),
  traite_par         uuid,
  traite_le          timestamptz,
  decision           text,
  commentaire        text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_alertes_cycle ON usoap_alertes (cycle_id, statut, gravite);
CREATE INDEX IF NOT EXISTS idx_usoap_alertes_dg ON usoap_alertes (cycle_id, niveau_strategique, statut);

-- ============================================================
-- SECTION 52.3 — PRÉPARATIONS INTERNES, SIMULATIONS, SUGGESTIONS IA
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_preparations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_cible_id   uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  titre            text NOT NULL,
  type_preparation text NOT NULL DEFAULT 'full_scope_blanc'
                   CHECK (type_preparation IN ('full_scope_blanc', 'icvm_blanche', 'revue_interne')),
  statut           text NOT NULL DEFAULT 'brouillon'
                   CHECK (statut IN ('brouillon', 'en_preparation', 'terminee', 'archivee')),
  edition_id       uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE RESTRICT,
  perimetre        jsonb NOT NULL DEFAULT '{}'::jsonb,
  date_cible       date,
  objectifs        text,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_usoap_preparations_touch ON usoap_preparations;
CREATE TRIGGER trg_usoap_preparations_touch
  BEFORE UPDATE ON usoap_preparations
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE TABLE IF NOT EXISTS usoap_preparation_pq (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparation_id uuid NOT NULL REFERENCES usoap_preparations(id) ON DELETE CASCADE,
  pq_id          uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id  uuid NOT NULL REFERENCES usoap_pq_versions(id) ON DELETE RESTRICT,
  incluse        boolean NOT NULL DEFAULT true,
  priorite       integer NOT NULL DEFAULT 3,
  commentaire    text,
  UNIQUE (preparation_id, pq_id)
);

CREATE TABLE IF NOT EXISTS usoap_preparation_indicateurs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparation_id uuid NOT NULL REFERENCES usoap_preparations(id) ON DELETE CASCADE,
  calcule_le     timestamptz NOT NULL DEFAULT now(),
  donnees        jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS usoap_simulations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparation_id uuid REFERENCES usoap_preparations(id) ON DELETE CASCADE,
  mission_id     uuid REFERENCES usoap_missions(id) ON DELETE SET NULL,
  type_simulation text NOT NULL DEFAULT 'auditeur_oaci',
  perimetre      jsonb NOT NULL DEFAULT '{}'::jsonb,
  resultat       jsonb NOT NULL DEFAULT '{}'::jsonb,
  sources        jsonb NOT NULL DEFAULT '[]'::jsonb,
  modele         text,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS usoap_suggestions_ia (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cible_type     text NOT NULL CHECK (cible_type IN (
                   'preuve', 'evaluation', 'lien_pq', 'impact', 'pac', 'simulation')),
  cible_id       uuid,
  type_suggestion text NOT NULL,
  contenu        jsonb NOT NULL DEFAULT '{}'::jsonb,
  sources        jsonb NOT NULL DEFAULT '[]'::jsonb,
  modele         text,
  tache          text,
  statut         text NOT NULL DEFAULT 'proposee'
                 CHECK (statut IN ('proposee', 'acceptee', 'rejetee', 'expiree')),
  traite_par     uuid,
  traite_le      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- SECTION 52.4 — EXPORTS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_exports (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type_export  text NOT NULL CHECK (type_export IN (
                 'dossier_pq', 'dossier_cycle', 'synthese_pac', 'rapport_evaluation',
                 'archive_preuves', 'tableau_bord')),
  format       text NOT NULL CHECK (format IN ('pdf', 'docx', 'xlsx', 'zip')),
  mode         text NOT NULL DEFAULT 'travail' CHECK (mode IN ('travail', 'valide')),
  perimetre    jsonb NOT NULL DEFAULT '{}'::jsonb,
  statut       text NOT NULL DEFAULT 'en_attente'
               CHECK (statut IN ('en_attente', 'en_cours', 'termine', 'echec')),
  fichier_path text,
  fichier_nom  text,
  taille       integer,
  sha256       text,
  genere_par   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  termine_le   timestamptz,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_usoap_exports_date ON usoap_exports (created_at DESC);

-- ============================================================
-- SECTION 52.5 — FILE DE JOBS PERSISTANTE
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_jobs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type_job       text NOT NULL CHECK (type_job IN (
                   'import_referentiel', 'comparer_referentiel',
                   'analyser_impact_referentiel', 'extraire_document',
                   'indexer_document', 'analyser_impact_document',
                   'suggestion_ia', 'simulation_auditeur', 'export_dossier',
                   'recalcul_ei', 'controle_alertes')),
  statut         text NOT NULL DEFAULT 'en_attente'
                 CHECK (statut IN ('en_attente', 'en_cours', 'termine', 'echec', 'annule')),
  priorite       integer NOT NULL DEFAULT 5,
  dedupe_key     text,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  resultat       jsonb NOT NULL DEFAULT '{}'::jsonb,
  etape          text,
  progression    integer NOT NULL DEFAULT 0 CHECK (progression BETWEEN 0 AND 100),
  erreur         text,
  tentatives      integer NOT NULL DEFAULT 0,
  max_tentatives integer NOT NULL DEFAULT 3,
  verrou_par     text,
  verrou_le      timestamptz,
  demarre_le     timestamptz,
  termine_le     timestamptz,
  cree_par       uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_jobs_dedupe_actif
  ON usoap_jobs (dedupe_key)
  WHERE dedupe_key IS NOT NULL AND statut IN ('en_attente', 'en_cours');

CREATE INDEX IF NOT EXISTS idx_usoap_jobs_file ON usoap_jobs (statut, priorite DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_usoap_jobs_type ON usoap_jobs (type_job, statut);

DROP TRIGGER IF EXISTS trg_usoap_jobs_touch ON usoap_jobs;
CREATE TRIGGER trg_usoap_jobs_touch
  BEFORE UPDATE ON usoap_jobs
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Réserve atomique de jobs (FOR UPDATE SKIP LOCKED), reprise par bail expiré.
CREATE OR REPLACE FUNCTION fn_usoap_claim_jobs(p_type text DEFAULT NULL, p_limit integer DEFAULT 5)
RETURNS SETOF usoap_jobs
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidats AS (
    SELECT id
    FROM usoap_jobs
    WHERE statut = 'en_attente'
      AND (p_type IS NULL OR type_job = p_type)
    ORDER BY priorite DESC, created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(coalesce(p_limit, 5), 50))
  )
  UPDATE usoap_jobs j
  SET statut = 'en_cours',
      verrou_le = now(),
      verrou_par = 'cron/usoap-jobs',
      demarre_le = coalesce(j.demarre_le, now()),
      tentatives = j.tentatives + 1
  FROM candidats c
  WHERE j.id = c.id
  RETURNING j.*;
$$;

CREATE OR REPLACE FUNCTION fn_usoap_requeue_baux_expires(p_bail_minutes integer DEFAULT 15)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nb integer;
BEGIN
  UPDATE usoap_jobs
  SET statut = 'en_attente',
      verrou_par = NULL,
      verrou_le = NULL,
      erreur = COALESCE(erreur, 'Bail expiré — reprise automatique')
  WHERE statut = 'en_cours'
    AND verrou_le IS NOT NULL
    AND verrou_le < now() - make_interval(mins => GREATEST(1, p_bail_minutes))
    AND tentatives < max_tentatives;
  GET DIAGNOSTICS v_nb = ROW_COUNT;

  UPDATE usoap_jobs
  SET statut = 'echec',
      termine_le = now(),
      erreur = COALESCE(erreur, 'Tentatives maximales atteintes')
  WHERE statut = 'en_cours'
    AND verrou_le IS NOT NULL
    AND verrou_le < now() - make_interval(mins => GREATEST(1, p_bail_minutes))
    AND tentatives >= max_tentatives;
  RETURN v_nb;
END;
$$;

-- Vue de synthèse des indicateurs PAC par cycle et EC (source unique cockpit/DG).
CREATE OR REPLACE VIEW v_usoap_pac_synthese AS
SELECT
  p.cycle_id,
  p.ec_principal AS ec_code,
  count(*) AS total_pac,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'non_soumis') AS non_soumis,
  count(*) FILTER (WHERE p.date_soumission IS NOT NULL OR p.statut_soumission_oaci <> 'non_soumis') AS soumis,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'soumis_en_attente') AS en_attente_evaluation,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'accepte') AS acceptes,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'retourne_complement') AS retournes_complement,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'rejete') AS rejetes,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'en_cours', 'declare_realise', 'mise_en_oeuvre_demontree',
    'efficacite_verifiee', 'deficience_resolue')) AS en_cours_mise_en_oeuvre,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'declare_realise', 'mise_en_oeuvre_demontree',
    'efficacite_verifiee', 'deficience_resolue')) AS declares_realises,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS mise_en_oeuvre_demontree,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'efficacite_verifiee', 'deficience_resolue')) AS efficacite_verifiee,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre = 'deficience_resolue') AS deficience_resolue,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre <> 'deficience_resolue'
    AND p.echeance_cible IS NOT NULL
    AND p.echeance_cible < CURRENT_DATE) AS en_retard
FROM usoap_pac p
WHERE p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
GROUP BY p.cycle_id, p.ec_principal;

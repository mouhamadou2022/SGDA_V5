-- ============================================================
-- SGDA V5 ? Sch?ma SQL : lot 08/08
-- USOAP PAC, cockpit/alertes, RLS, vues et contributions humaines
-- Regroupe les anciennes parties : 34_usoap_pac, 35_usoap_cockpit_alertes_jobs, 36_usoap_rls, 37_usoap_vues, 38_usoap_contributions
-- Idempotent ? ex?cuter les lots 01 ? 08 dans l'ordre dans Supabase SQL Editor.
-- ============================================================
-- SGDA V5 — Partie 34 : USOAP CMA AGA — PAC OACI (Corrective Action Plans)
-- multi-PQ, multi-déficiences, multi-structures et 6 étapes contrôlées (section 51)
--
-- Un PAC couvre une ou plusieurs PQ, déficiences et structures. La soumission
-- OACI et la mise en œuvre sont deux axes distincts. Les 6 étapes sont
-- ordonnées et validées par un humain ; les étapes 4, 5 et 6 exigent des
-- preuves validées. Aucune étape PAC ne modifie l'EI (interne ou officiel).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 51.1 — STRUCTURES DE L'ÉTAT (DESCRIPTIF, SANS DROIT)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_structures (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom        text NOT NULL,
  code       text UNIQUE,
  type       text NOT NULL DEFAULT 'service'
             CHECK (type IN ('direction', 'service', 'bureau', 'exploitant', 'autre')),
  parent_id  uuid REFERENCES usoap_structures(id) ON DELETE SET NULL,
  actif      boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO usoap_structures (nom, code, type) VALUES
  ('Direction Générale ANACIM', 'ANACIM-DG', 'direction'),
  ('Direction de la Navigation Aérienne et des Aérodromes', 'DNAA', 'direction')
ON CONFLICT (code) DO NOTHING;

DROP TRIGGER IF EXISTS trg_usoap_structures_touch ON usoap_structures;
CREATE TRIGGER trg_usoap_structures_touch
  BEFORE UPDATE ON usoap_structures
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- ============================================================
-- SECTION 51.2 — PAC OACI
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pac (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id               uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  reference              text NOT NULL UNIQUE,
  titre                  text NOT NULL,
  description            text,
  origine                text NOT NULL DEFAULT 'audit_oaci'
                         CHECK (origine IN ('evaluation_interne', 'audit_oaci',
                           'mission_icvm', 'revue_documentaire', 'autre')),
  statut_soumission_oaci text NOT NULL DEFAULT 'non_soumis'
                         CHECK (statut_soumission_oaci IN (
                           'non_soumis', 'soumis_en_attente', 'accepte',
                           'retourne_complement', 'rejete')),
  date_soumission        date,
  date_evaluation_oaci   date,
  date_acceptation       date,
  reference_oaci         text,
  document_soumission_id uuid REFERENCES usoap_documents(id) ON DELETE SET NULL,
  statut_mise_en_oeuvre  text NOT NULL DEFAULT 'planifie'
                         CHECK (statut_mise_en_oeuvre IN (
                           'planifie', 'en_cours', 'declare_realise',
                           'mise_en_oeuvre_demontree', 'efficacite_verifiee',
                           'deficience_resolue', 'annule')),
  etape_courante         text NOT NULL DEFAULT 'planifiee',
  ec_principal           text NOT NULL REFERENCES usoap_ec(code),
  echeance_cible         date,
  responsable_structure_id uuid REFERENCES usoap_structures(id) ON DELETE SET NULL,
  responsable_id         uuid,
  created_by             uuid,
  valide_par             uuid,
  valide_le              timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  deleted_at             timestamptz
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_cycle ON usoap_pac (cycle_id, statut_soumission_oaci, statut_mise_en_oeuvre);
CREATE INDEX IF NOT EXISTS idx_usoap_pac_ec ON usoap_pac (cycle_id, ec_principal);
CREATE INDEX IF NOT EXISTS idx_usoap_pac_structure ON usoap_pac (responsable_structure_id);
CREATE INDEX IF NOT EXISTS idx_usoap_pac_echeance ON usoap_pac (echeance_cible);

DROP TRIGGER IF EXISTS trg_usoap_pac_touch ON usoap_pac;
CREATE TRIGGER trg_usoap_pac_touch
  BEFORE UPDATE ON usoap_pac
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Couverture multi-PQ.
CREATE TABLE IF NOT EXISTS usoap_pac_pq (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id        uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  pq_id         uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id uuid REFERENCES usoap_pq_versions(id) ON DELETE SET NULL,
  commentaire   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, pq_id)
);

-- Couverture multi-déficiences.
CREATE TABLE IF NOT EXISTS usoap_pac_deficiences (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id         uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  deficience_id  uuid NOT NULL REFERENCES usoap_deficiences(id) ON DELETE CASCADE,
  role           text NOT NULL DEFAULT 'principale'
                 CHECK (role IN ('principale', 'complementaire')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, deficience_id)
);

-- Couverture multi-structures.
CREATE TABLE IF NOT EXISTS usoap_pac_structures (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id       uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  structure_id uuid NOT NULL REFERENCES usoap_structures(id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'concernee'
               CHECK (role IN ('responsable', 'appui', 'concernee')),
  commentaire  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, structure_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_pac_structure_responsable_unique
  ON usoap_pac_structures (pac_id)
  WHERE role = 'responsable';

-- Décomposition optionnelle en actions.
CREATE TABLE IF NOT EXISTS usoap_pac_actions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id             uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  ordre              integer NOT NULL DEFAULT 0,
  libelle            text NOT NULL,
  description        text,
  responsable_id     uuid,
  structure_id       uuid REFERENCES usoap_structures(id) ON DELETE SET NULL,
  date_debut_prevue  date,
  date_fin_prevue    date,
  date_fin_reelle    date,
  statut             text NOT NULL DEFAULT 'planifiee'
                     CHECK (statut IN ('planifiee', 'en_cours', 'realisee', 'verifiee')),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_actions_pac ON usoap_pac_actions (pac_id, ordre);

-- ============================================================
-- SECTION 51.3 — LES 6 ÉTAPES CONTRÔLÉES
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pac_etapes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id           uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  etape            text NOT NULL CHECK (etape IN (
                     'planifiee', 'en_cours', 'declaree_realisee',
                     'mise_en_oeuvre_demontree', 'efficacite_verifiee',
                     'deficience_resolue')),
  ordre            integer NOT NULL CHECK (ordre BETWEEN 1 AND 6),
  statut           text NOT NULL DEFAULT 'a_faire'
                   CHECK (statut IN ('a_faire', 'en_cours', 'atteinte', 'non_atteinte', 'non_applicable')),
  date_prevue      date,
  date_atteinte    date,
  declaree_par     uuid,
  realisee_par     uuid,
  validee_par      uuid,
  validee_le       timestamptz,
  niveau_validation text NOT NULL DEFAULT 'interne'
                    CHECK (niveau_validation IN ('interne', 'officielle_oaci')),
  reference_oaci   text,
  commentaire      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, etape),
  UNIQUE (pac_id, ordre),
  CHECK (statut <> 'atteinte' OR validee_par IS NOT NULL),
  CHECK (niveau_validation <> 'officielle_oaci' OR length(btrim(coalesce(reference_oaci, ''))) > 0),
  CHECK (statut <> 'non_applicable' OR length(btrim(coalesce(commentaire, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_etapes_pac ON usoap_pac_etapes (pac_id, ordre);

DROP TRIGGER IF EXISTS trg_usoap_pac_etapes_touch ON usoap_pac_etapes;
CREATE TRIGGER trg_usoap_pac_etapes_touch
  BEFORE UPDATE ON usoap_pac_etapes
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE OR REPLACE FUNCTION fn_usoap_pac_etape_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_precedent text;
  v_nb_preuves integer;
BEGIN
  IF NEW.statut IN ('atteinte', 'en_cours') THEN
    IF NEW.ordre > 1 THEN
      SELECT statut INTO v_precedent
      FROM usoap_pac_etapes
      WHERE pac_id = NEW.pac_id AND ordre = NEW.ordre - 1;
      IF v_precedent IS NULL OR v_precedent NOT IN ('atteinte', 'non_applicable') THEN
        RAISE EXCEPTION 'L''étape % ne peut être activée/atteinte avant l''étape précédente (statut: %)',
          NEW.etape, COALESCE(v_precedent, 'absente');
      END IF;
    END IF;
  END IF;
  IF NEW.statut = 'atteinte' AND NEW.etape IN (
       'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue') THEN
    SELECT count(*) INTO v_nb_preuves
    FROM usoap_pac_preuves pp
    JOIN usoap_preuves p ON p.id = pp.preuve_id
    WHERE pp.pac_id = NEW.pac_id
      AND pp.etape = NEW.etape
      AND p.etat_validation = 'validee'
      AND p.deleted_at IS NULL;
    IF v_nb_preuves = 0 THEN
      RAISE EXCEPTION 'L''étape % exige au moins une preuve validée liée', NEW.etape;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Preuves liées aux étapes PAC.
CREATE TABLE IF NOT EXISTS usoap_pac_preuves (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id      uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  etape       text NOT NULL CHECK (etape IN (
                'planifiee', 'en_cours', 'declaree_realisee',
                'mise_en_oeuvre_demontree', 'efficacite_verifiee',
                'deficience_resolue')),
  preuve_id   uuid NOT NULL REFERENCES usoap_preuves(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'preuve_principale'
              CHECK (role IN ('preuve_principale', 'preuve_complementaire')),
  commentaire text,
  ajoute_par  uuid,
  ajoute_le   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, etape, preuve_id)
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_preuves_pac ON usoap_pac_preuves (pac_id, etape);

DROP TRIGGER IF EXISTS trg_usoap_pac_etapes_guard ON usoap_pac_etapes;
CREATE TRIGGER trg_usoap_pac_etapes_guard
  BEFORE INSERT OR UPDATE ON usoap_pac_etapes
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_pac_etape_guard();

-- Mise à jour dérivée du PAC et des déficiences liées après changement d'étape.
CREATE OR REPLACE FUNCTION fn_usoap_pac_maj_statut(p_pac_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_etape text;
  v_ordre integer;
  v_statut text;
  v_statut_def text;
BEGIN
  SELECT e.etape, e.ordre INTO v_etape, v_ordre
  FROM usoap_pac_etapes e
  WHERE e.pac_id = p_pac_id AND e.statut = 'atteinte'
  ORDER BY e.ordre DESC
  LIMIT 1;

  v_statut := CASE COALESCE(v_etape, '')
    WHEN 'deficience_resolue' THEN 'deficience_resolue'
    WHEN 'efficacite_verifiee' THEN 'efficacite_verifiee'
    WHEN 'mise_en_oeuvre_demontree' THEN 'mise_en_oeuvre_demontree'
    WHEN 'declaree_realisee' THEN 'declare_realise'
    WHEN 'en_cours' THEN 'en_cours'
    WHEN 'planifiee' THEN 'planifie'
    ELSE 'planifie'
  END;

  UPDATE usoap_pac
  SET statut_mise_en_oeuvre = v_statut,
      etape_courante = COALESCE(v_etape, 'planifiee')
  WHERE id = p_pac_id AND statut_mise_en_oeuvre <> 'annule';

  v_statut_def := CASE COALESCE(v_etape, '')
    WHEN 'deficience_resolue' THEN 'resolue_interne'
    WHEN 'efficacite_verifiee' THEN 'efficacite_verifiee'
    WHEN 'mise_en_oeuvre_demontree' THEN 'mise_en_oeuvre_demontree'
    WHEN 'declaree_realisee' THEN 'en_traitement'
    WHEN 'en_cours' THEN 'en_traitement'
    ELSE 'ouverte'
  END;

  UPDATE usoap_deficiences d
  SET statut_interne = v_statut_def,
      date_resolution_interne = CASE WHEN v_statut_def = 'resolue_interne'
                                     THEN COALESCE(d.date_resolution_interne, CURRENT_DATE)
                                     ELSE NULL END
  WHERE d.id IN (SELECT deficience_id FROM usoap_pac_deficiences WHERE pac_id = p_pac_id)
    AND d.statut_interne IS DISTINCT FROM v_statut_def;
END;
$$;

CREATE OR REPLACE FUNCTION fn_usoap_pac_etape_after()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM fn_usoap_pac_maj_statut(OLD.pac_id);
  ELSE
    PERFORM fn_usoap_pac_maj_statut(NEW.pac_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_pac_etape_after ON usoap_pac_etapes;
CREATE TRIGGER trg_usoap_pac_etape_after
  AFTER INSERT OR UPDATE OR DELETE ON usoap_pac_etapes
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_pac_etape_after();

-- ============================================================
-- SECTION 51.4 — HISTORIQUE, ÉVÉNEMENTS ET LIEN ÉCARTS EXISTANTS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pac_evenements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id      uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  type_evenement text NOT NULL,
  acteur_id   uuid,
  acteur_role text,
  avant       jsonb,
  apres       jsonb,
  motif       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_evenements_pac ON usoap_pac_evenements (pac_id, created_at DESC);

CREATE OR REPLACE FUNCTION fn_usoap_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table d''historique USOAP en insertion seule';
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_pac_evenements_guard ON usoap_pac_evenements;
CREATE TRIGGER trg_usoap_pac_evenements_guard
  BEFORE UPDATE OR DELETE ON usoap_pac_evenements
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- Lien optionnel vers les écarts existants (lecture seule côté écart).
CREATE TABLE IF NOT EXISTS usoap_pac_liens_ecarts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id     uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  ecart_id   uuid NOT NULL REFERENCES ecarts(id) ON DELETE CASCADE,
  commentaire text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, ecart_id)
);

-- Contraintes différées (tables créées dans une partie antérieure).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_usoap_deficiences_pac_principal'
  ) THEN
    ALTER TABLE usoap_deficiences
      ADD CONSTRAINT fk_usoap_deficiences_pac_principal
      FOREIGN KEY (pac_principal_id) REFERENCES usoap_pac(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_usoap_missions_document_rapport'
  ) THEN
    ALTER TABLE usoap_missions
      ADD CONSTRAINT fk_usoap_missions_document_rapport
      FOREIGN KEY (document_rapport_id) REFERENCES usoap_documents(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/35_usoap_cockpit_alertes_jobs.sql
-- ============================================================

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

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/36_usoap_rls.sql
-- ============================================================

-- SGDA V5 — Partie 36 : USOAP CMA AGA — RLS, gouvernance et stockage (section 53)
--
-- Règle : admin et inspector écrivent les données opérationnelles ; dg_anacim
-- est strictement en lecture seule sur les données USOAP ; les exploitants et
-- invités n'ont aucun accès USOAP. Les tables d'historique/audit/snapshots sont
-- en lecture et insertion seule (écriture via service_role/triggers serveur).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 53.1 — RLS DES TABLES USOAP
-- ============================================================

DO $$
DECLARE
  t text;
  tables_operationnelles text[] := ARRAY[
    'usoap_editions', 'usoap_ec', 'usoap_pq', 'usoap_pq_versions',
    'usoap_pq_lignage', 'usoap_referentiel_imports', 'usoap_referentiel_amendements',
    'usoap_analyses_impact_referentiel', 'usoap_analyses_impact_lignes',
    'usoap_cycles', 'usoap_missions', 'usoap_mission_pq',
    'usoap_resultats_officiels', 'usoap_deficiences', 'usoap_resultats_officiels_liens',
    'usoap_documents', 'usoap_document_versions', 'usoap_document_extractions',
    'usoap_document_chunks', 'usoap_chunk_embeddings',
    'usoap_rubriques', 'usoap_preuves', 'usoap_pq_preuves',
    'usoap_evaluations', 'usoap_structures', 'usoap_pac', 'usoap_pac_pq',
    'usoap_pac_deficiences', 'usoap_pac_structures', 'usoap_pac_actions',
    'usoap_pac_etapes', 'usoap_pac_preuves', 'usoap_pac_liens_ecarts',
    'usoap_parametres', 'usoap_alertes', 'usoap_preparations',
    'usoap_preparation_pq', 'usoap_preparation_indicateurs', 'usoap_simulations',
    'usoap_suggestions_ia', 'usoap_exports', 'usoap_jobs'
  ];
  tables_historique text[] := ARRAY[
    'usoap_evaluation_historique', 'usoap_ei_snapshots',
    'usoap_pac_evenements', 'usoap_evenements', 'usoap_audit_log'
  ];
BEGIN
  FOREACH t IN ARRAY tables_operationnelles LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_user_role() IN (''admin'', ''inspector'', ''dg_anacim''))',
      t || '_select', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_insert', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (get_user_role() IN (''admin'', ''inspector'')) WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_update', t
    );
  END LOOP;

  FOREACH t IN ARRAY tables_historique LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_user_role() IN (''admin'', ''inspector'', ''dg_anacim''))',
      t || '_select', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_insert', t
    );
  END LOOP;
END;
$$;

-- ============================================================
-- SECTION 53.2 — STOCKAGE PRIVÉ DES PREUVES
-- ============================================================

DROP POLICY IF EXISTS "usoap_evidence_lecture" ON storage.objects;
CREATE POLICY "usoap_evidence_lecture" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'usoap-evidence'
    AND get_user_role() IN ('admin', 'inspector', 'dg_anacim')
  );

DROP POLICY IF EXISTS "usoap_evidence_insert" ON storage.objects;
CREATE POLICY "usoap_evidence_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'usoap-evidence'
    AND get_user_role() IN ('admin', 'inspector')
  );

-- Aucune politique UPDATE/DELETE : les originaux sont immuables.
-- Les corrections/versions créent un nouvel objet et une nouvelle version.

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/37_usoap_vues.sql
-- ============================================================

-- SGDA V5 — Partie 37 : USOAP CMA AGA — Vues agrégées, séries et vues
-- partagées entre le module USOAP et l'espace DG (section 54)
--
-- Ces vues ne stockent aucune donnée : elles agrègent à la volée les tables
-- sources uniques. Le module USOAP et le portail DG lisent les mêmes vues.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 54.1 — SÉRIES EI (HISTORIQUE)
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ei_series AS
SELECT
  s.id,
  s.cycle_id,
  s.edition_id,
  s.mission_id,
  s.type_ei,
  s.portee,
  s.ec_code,
  s.ppq_only,
  s.portee_calcul,
  s.nb_satisfaisantes,
  s.nb_non_satisfaisantes,
  s.nb_non_applicables,
  s.nb_non_evaluees,
  s.nb_applicables,
  s.valeur,
  s.taux_couverture,
  s.formule_version,
  s.declencheur,
  s.source_evenement_id,
  s.calcule_le,
  s.calcule_par,
  s.details,
  CASE
    WHEN s.valeur IS NULL OR LAG(s.valeur) OVER (
      PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                   COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
      ORDER BY s.calcule_le, s.id
    ) IS NULL THEN NULL
    ELSE round(
      s.valeur - LAG(s.valeur) OVER (
        PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                     COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
        ORDER BY s.calcule_le, s.id
      ), 2)
  END AS variation_points,
  LAG(s.valeur) OVER (
    PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                 COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
    ORDER BY s.calcule_le, s.id
  ) AS valeur_precedente
FROM usoap_ei_snapshots s;

-- ============================================================
-- SECTION 54.2 — SYNTHÈSE PAR ÉLÉMENT CRITIQUE (EC) ET CYCLE
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ec_synthese AS
SELECT
  c.id AS cycle_id,
  c.edition_id,
  ec.code AS ec_code,
  ec.libelle AS ec_libelle,
  ec.ordre AS ec_ordre,
  (
    SELECT count(*)
    FROM usoap_pq_versions v
    WHERE v.edition_id = c.edition_id
      AND v.ec_code = ec.code
      AND v.statut_ligne = 'active'
  ) AS nb_pq,
  (
    SELECT count(*)
    FROM usoap_pq_versions v
    WHERE v.edition_id = c.edition_id
      AND v.ec_code = ec.code
      AND v.statut_ligne = 'active'
      AND v.ppq = true
  ) AS nb_ppq,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
  ) AS nb_deficiences,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
      AND d.statut_interne = 'resolue_interne'
  ) AS nb_deficiences_resolues_internes,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
      AND d.statut_officiel = 'resolue_oaci'
  ) AS nb_deficiences_resolues_officielles,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
  ) AS nb_pac,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.statut_mise_en_oeuvre = 'deficience_resolue'
  ) AS nb_pac_resolues,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.statut_soumission_oaci <> 'accepte'
  ) AS nb_pac_non_acceptes,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.echeance_cible IS NOT NULL AND p.echeance_cible < CURRENT_DATE
      AND p.statut_mise_en_oeuvre <> 'deficience_resolue'
  ) AS nb_pac_en_retard,
  (
    SELECT count(*)
    FROM usoap_alertes a
    WHERE a.cycle_id = c.id AND a.ec_code = ec.code AND a.statut = 'nouvelle'
  ) AS nb_alertes_ouvertes
FROM usoap_cycles c
CROSS JOIN usoap_ec ec
WHERE ec.actif = true;

-- ============================================================
-- SECTION 54.3 — VUE ALERTES ACTIVES ET SITUATION CYCLES
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_alertes_actives AS
SELECT a.*
FROM usoap_alertes a
WHERE a.statut IN ('nouvelle', 'en_revue');

CREATE OR REPLACE VIEW v_usoap_cycles_situation AS
SELECT
  c.id,
  c.domaine_code,
  c.code,
  c.libelle,
  c.statut,
  c.date_ouverture,
  c.date_cloture,
  c.edition_id,
  e.code_edition,
  e.revision,
  e.libelle AS edition_libelle,
  (
    SELECT count(*)
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
  ) AS nb_icvm_realisees,
  (
    SELECT m.date_fin
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_derniere_icvm,
  (
    SELECT m.date_fin
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_dernier_full_scope,
  (
    SELECT m.code_oaci
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS reference_dernier_full_scope,
  (
    SELECT m.date_debut
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS date_prochaine_mission_confirmee,
  (
    SELECT m.titre
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS libelle_prochaine_mission_confirmee,
  (
    SELECT m.reference_oaci
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS reference_prochaine_mission_confirmee,
  c.created_at,
  c.updated_at,
  (
    SELECT m.date_debut
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_debut_derniere_icvm,
  (
    SELECT m.date_debut
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_debut_dernier_full_scope
FROM usoap_cycles c
LEFT JOIN usoap_editions e ON e.id = c.edition_id;

-- ============================================================
-- SECTION 54.4 — SYNTHÈSE PAC GLOBALE PAR CYCLE
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_pac_synthese_cycle AS
SELECT
  p.cycle_id,
  count(*) AS total_pac,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'non_soumis') AS non_soumis,
  count(*) FILTER (WHERE p.date_soumission IS NOT NULL OR p.statut_soumission_oaci <> 'non_soumis') AS soumis,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'soumis_en_attente') AS en_attente_evaluation,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'accepte') AS acceptes,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'retourne_complement') AS retournes_complement,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'rejete') AS rejetes,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('en_cours', 'declare_realise', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS en_cours_mise_en_oeuvre,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('declare_realise', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS declares_realises,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS mise_en_oeuvre_demontree,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('efficacite_verifiee', 'deficience_resolue')) AS efficacite_verifiee,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre = 'deficience_resolue') AS deficience_resolue,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre <> 'deficience_resolue' AND p.echeance_cible IS NOT NULL AND p.echeance_cible < CURRENT_DATE) AS en_retard
FROM usoap_pac p
WHERE p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
GROUP BY p.cycle_id;

-- ============================================================
-- SECTION 54.5 — DERNIERS SNAPSHOTS EI PAR PORTÉE (VUE PARTAGÉE)
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ei_courant AS
SELECT DISTINCT ON (
  cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only, portee_calcul
)
  *
FROM usoap_ei_snapshots
ORDER BY cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only,
         portee_calcul, calcule_le DESC, id DESC;

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/38_usoap_contributions.sql
-- ============================================================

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

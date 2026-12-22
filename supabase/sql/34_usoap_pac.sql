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

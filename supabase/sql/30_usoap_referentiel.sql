-- SGDA V5 — Partie 30 : USOAP CMA AGA — Référentiel PQ versionné (section 47)
--
-- Référentiel OACI dynamique et versionné : éditions, PQ stables, versions
-- verbatim par édition, éléments critiques EC-1 à EC-8, lignage inter-éditions,
-- imports contrôlés et analyses d'impact. Aucune édition n'est figée comme
-- référentiel permanent : l'édition active est un choix humain tracé.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 47 — SOCLE COMMUN USOAP
-- ============================================================

CREATE OR REPLACE FUNCTION fn_usoap_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================
-- SECTION 47.1 — ÉDITIONS DU RÉFÉRENTIEL
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_editions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domaine_code      text NOT NULL DEFAULT 'AGA',
  code_edition      text NOT NULL,
  libelle           text NOT NULL,
  revision          text,
  langue            text NOT NULL DEFAULT 'fr',
  date_edition      date,
  date_reception    date,
  source_document_id uuid,
  empreinte_source  text,
  nb_pq_attendu     integer,
  nb_pq_importees   integer,
  statut            text NOT NULL DEFAULT 'brouillon'
                    CHECK (statut IN ('brouillon', 'active', 'remplacee', 'archivee')),
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb,
  importe_par       uuid,
  valide_par        uuid,
  valide_le         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_editions_identite
  ON usoap_editions (domaine_code, code_edition, COALESCE(revision, ''));

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_editions_active_unique
  ON usoap_editions (domaine_code)
  WHERE statut = 'active';

CREATE INDEX IF NOT EXISTS idx_usoap_editions_domaine ON usoap_editions (domaine_code, statut);

DROP TRIGGER IF EXISTS trg_usoap_editions_touch ON usoap_editions;
CREATE TRIGGER trg_usoap_editions_touch
  BEFORE UPDATE ON usoap_editions
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- ============================================================
-- SECTION 47.2 — ÉLÉMENTS CRITIQUES EC-1 À EC-8
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_ec (
  code       text PRIMARY KEY,
  libelle    text NOT NULL,
  ordre      integer NOT NULL,
  actif      boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO usoap_ec (code, libelle, ordre) VALUES
  ('EC-1', 'Législation primaire de l''aviation civile', 1),
  ('EC-2', 'Organisation de l''aviation civile', 2),
  ('EC-3', 'Personnel navigant et licences', 3),
  ('EC-4', 'Exploitation technique des aéronefs', 4),
  ('EC-5', 'Navigabilité des aéronefs', 5),
  ('EC-6', 'Aérodromes', 6),
  ('EC-7', 'Services de la navigation aérienne', 7),
  ('EC-8', 'Enquêtes sur les accidents et incidents d''aviation civile', 8)
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- SECTION 47.3 — PQ STABLES ET VERSIONS PAR ÉDITION
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pq (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domaine_code   text NOT NULL DEFAULT 'AGA',
  code_canonique text NOT NULL,
  actif          boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (domaine_code, code_canonique)
);

CREATE TABLE IF NOT EXISTS usoap_pq_versions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pq_id             uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  edition_id        uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  numero_affiche    text NOT NULL,
  question_texte    text NOT NULL CHECK (length(btrim(question_texte)) > 0),
  directives_texte  text NOT NULL CHECK (length(btrim(directives_texte)) > 0),
  references_oaci   text,
  ppq               boolean NOT NULL DEFAULT false,
  ec_code           text NOT NULL REFERENCES usoap_ec(code),
  notes_auditeur    text,
  ordre             integer NOT NULL DEFAULT 0,
  empreinte_contenu text NOT NULL,
  statut_ligne      text NOT NULL DEFAULT 'active'
                    CHECK (statut_ligne IN ('active', 'supprimee', 'fusionnee', 'scindee', 'remplacee')),
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (edition_id, numero_affiche),
  UNIQUE (pq_id, edition_id)
);

CREATE INDEX IF NOT EXISTS idx_usoap_pq_versions_edition ON usoap_pq_versions (edition_id, ordre);
CREATE INDEX IF NOT EXISTS idx_usoap_pq_versions_ec ON usoap_pq_versions (edition_id, ec_code);
CREATE INDEX IF NOT EXISTS idx_usoap_pq_versions_ppq ON usoap_pq_versions (edition_id, ppq);

CREATE OR REPLACE FUNCTION fn_usoap_pq_version_verbatim_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_edition_statut text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT statut INTO v_edition_statut FROM usoap_editions WHERE id = OLD.edition_id;
    IF v_edition_statut IN ('active', 'remplacee', 'archivee')
       AND (OLD.question_texte IS DISTINCT FROM NEW.question_texte
            OR OLD.directives_texte IS DISTINCT FROM NEW.directives_texte
            OR OLD.numero_affiche IS DISTINCT FROM NEW.numero_affiche
            OR OLD.ec_code IS DISTINCT FROM NEW.ec_code
            OR OLD.ppq IS DISTINCT FROM NEW.ppq) THEN
      RAISE EXCEPTION 'Texte/identité d''une PQ d''une édition validée non modifiable (édition %)', v_edition_statut;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_pq_versions_verbatim ON usoap_pq_versions;
CREATE TRIGGER trg_usoap_pq_versions_verbatim
  BEFORE UPDATE ON usoap_pq_versions
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_pq_version_verbatim_guard();

-- ============================================================
-- SECTION 47.4 — LIGNAGE INTER-ÉDITIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pq_lignage (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_source_id uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  edition_cible_id  uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  pq_source_id      uuid REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_cible_id       uuid REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  type_relation     text NOT NULL CHECK (type_relation IN (
                      'inchangee', 'revisee', 'fusionnee_vers', 'scindee_depuis',
                      'supprimee', 'ajoutee')),
  justification     text,
  statut            text NOT NULL DEFAULT 'propose'
                    CHECK (statut IN ('propose', 'valide', 'rejete')),
  propose_par       uuid,
  valide_par        uuid,
  valide_le         timestamptz,
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_pq_lignage_editions
  ON usoap_pq_lignage (edition_source_id, edition_cible_id, statut);

-- ============================================================
-- SECTION 47.5 — IMPORTS ET AMENDEMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_referentiel_imports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id       uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  fichier_nom      text NOT NULL,
  fichier_path     text,
  sha256           text,
  statut           text NOT NULL DEFAULT 'en_attente'
                   CHECK (statut IN ('en_attente', 'analyse', 'a_valider', 'valide', 'rejete')),
  rapport_controle jsonb NOT NULL DEFAULT '{}'::jsonb,
  donnees_brutes   jsonb,
  cree_par         uuid,
  valide_par       uuid,
  valide_le        timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_imports_edition ON usoap_referentiel_imports (edition_id, statut);

DROP TRIGGER IF EXISTS trg_usoap_imports_touch ON usoap_referentiel_imports;
CREATE TRIGGER trg_usoap_imports_touch
  BEFORE UPDATE ON usoap_referentiel_imports
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE TABLE IF NOT EXISTS usoap_referentiel_amendements (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id         uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  pq_ancien_numero   text,
  pq_nouveau_numero  text,
  type_amendement    text,
  description        text,
  donnees_brutes     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_amendements_edition ON usoap_referentiel_amendements (edition_id);

-- ============================================================
-- SECTION 47.6 — ANALYSES D'IMPACT DU RÉFÉRENTIEL
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_analyses_impact_referentiel (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_source_id uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  edition_cible_id  uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE CASCADE,
  statut            text NOT NULL DEFAULT 'en_attente'
                    CHECK (statut IN ('en_attente', 'en_cours', 'terminee', 'validee')),
  resume            jsonb NOT NULL DEFAULT '{}'::jsonb,
  cree_par          uuid,
  valide_par        uuid,
  valide_le         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS usoap_analyses_impact_lignes (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analyse_id             uuid NOT NULL REFERENCES usoap_analyses_impact_referentiel(id) ON DELETE CASCADE,
  pq_id                  uuid REFERENCES usoap_pq(id) ON DELETE SET NULL,
  pq_version_cible_id    uuid REFERENCES usoap_pq_versions(id) ON DELETE SET NULL,
  type_changement        text NOT NULL CHECK (type_changement IN (
                           'inchangee', 'revisee', 'ajoutee', 'supprimee',
                           'fusionnee', 'scindee', 'reclassee')),
  preuves_impactees      jsonb NOT NULL DEFAULT '[]'::jsonb,
  evaluations_impactees  jsonb NOT NULL DEFAULT '[]'::jsonb,
  pac_impactes           jsonb NOT NULL DEFAULT '[]'::jsonb,
  decision_humaine       text CHECK (decision_humaine IN ('a_revoir', 'maintenir', 'reclasser', 'invalider')),
  commentaire            text,
  traite_par             uuid,
  traite_le              timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_analyses_lignes_analyse
  ON usoap_analyses_impact_lignes (analyse_id, type_changement);

DROP TRIGGER IF EXISTS trg_usoap_analyses_impact_touch ON usoap_analyses_impact_referentiel;
CREATE TRIGGER trg_usoap_analyses_impact_touch
  BEFORE UPDATE ON usoap_analyses_impact_referentiel
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

DROP TRIGGER IF EXISTS trg_usoap_pq_touch ON usoap_pq;
CREATE TRIGGER trg_usoap_pq_touch
  BEFORE UPDATE ON usoap_pq
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

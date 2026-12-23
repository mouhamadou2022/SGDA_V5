-- ============================================================
-- SGDA V5 ? Sch?ma SQL : lot 07/08
-- Interop/perf, exemptions, groupes de v?rification, plan annuel et USOAP r?f?rentiel/documents
-- Regroupe les anciennes parties : 26_aerorisq_phase3_interop_performance, 27_exemptions_liees_ecarts, 28_groupes_verification, 29_plan_annuel_pertinence, 30_usoap_referentiel, 31_usoap_cycles_missions, 32_usoap_documents_preuves, 33_usoap_evaluations_ei
-- Idempotent ? ex?cuter les lots 01 ? 08 dans l'ordre dans Supabase SQL Editor.
-- ============================================================
-- ============================================================
-- SGDA V5 — Partie 26 : interopérabilité encadrée (connecteurs signés)
-- et index de performance pour le passage à l'échelle
-- Fichier idempotent — exécuter après 25_aerorisq_mises_a_jour_reglementaires.sql.
-- ============================================================
-- SECTION 43 — INTEROPÉRABILITÉ ENCADRÉE & PERFORMANCE
--
-- Connecteurs externes en LECTURE SEULE :
--   - jeton aléatoire remis une seule fois à la création, seul son hash
--     SHA-256 est stocké ;
--   - scopes explicites (ex. lecture:aerodromes, lecture:etat_aerodrome) ;
--   - restriction éventuelle à un aérodrome ;
--   - expiration et révocation ;
--   - audit des appels dans interop_audit (sans donnée métier sensible).
-- ============================================================

CREATE TABLE IF NOT EXISTS interop_connecteurs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom                text NOT NULL,
  description        text NOT NULL DEFAULT '',
  aerodrome_id       uuid REFERENCES aerodromes(id) ON DELETE CASCADE,
  scopes             jsonb NOT NULL DEFAULT '[]'::jsonb,
  jeton_hash         text NOT NULL UNIQUE,
  jeton_prefixe      text NOT NULL DEFAULT '',
  actif              boolean NOT NULL DEFAULT true,
  expire_le          timestamptz,
  dernier_appel_le   timestamptz,
  created_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interop_connecteurs_actif
  ON interop_connecteurs (actif, expire_le);
CREATE INDEX IF NOT EXISTS idx_interop_connecteurs_aerodrome
  ON interop_connecteurs (aerodrome_id);

CREATE TABLE IF NOT EXISTS interop_audit (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connecteur_id  uuid REFERENCES interop_connecteurs(id) ON DELETE SET NULL,
  route          text NOT NULL,
  methode        text NOT NULL DEFAULT 'GET',
  statut         integer NOT NULL DEFAULT 200,
  aerodrome_id   uuid,
  metadata       jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interop_audit_connecteur
  ON interop_audit (connecteur_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interop_audit_created
  ON interop_audit (created_at DESC);

ALTER TABLE interop_connecteurs ENABLE ROW LEVEL SECURITY;
ALTER TABLE interop_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "interop_connecteurs_admin" ON interop_connecteurs;
CREATE POLICY "interop_connecteurs_admin" ON interop_connecteurs
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "interop_audit_admin" ON interop_audit;
CREATE POLICY "interop_audit_admin" ON interop_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- Index de performance pour le passage à l'échelle (20+ aérodromes,
-- dizaines de surveillances, centaines d'écarts/dossiers).
CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome_statut
  ON ecarts (aerodrome_id, statut);
CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome_niveau
  ON ecarts (aerodrome_id, niveau_risque);
CREATE INDEX IF NOT EXISTS idx_ecarts_created
  ON ecarts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecarts_deleted
  ON ecarts (deleted_at) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_surveillances_aerodrome_date
  ON surveillances (aerodrome_id, date_debut DESC);
CREATE INDEX IF NOT EXISTS idx_surveillances_aerodrome_statut
  ON surveillances (aerodrome_id, statut);

CREATE INDEX IF NOT EXISTS idx_plannings_aerodrome_date
  ON plannings (aerodrome_id, date_debut DESC);
CREATE INDEX IF NOT EXISTS idx_plannings_aerodrome_statut
  ON plannings (aerodrome_id, statut);

CREATE INDEX IF NOT EXISTS idx_dossiers_aerodrome_statut
  ON dossiers (aerodrome_id, statut);
CREATE INDEX IF NOT EXISTS idx_dossiers_statut_date_limite
  ON dossiers (statut, date_limite);
CREATE INDEX IF NOT EXISTS idx_dossiers_updated
  ON dossiers (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_sent
  ON notifications (user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_non_lues
  ON notifications (user_id) WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_evenements_aerodrome_date
  ON evenements_securite (aerodrome_id, date DESC);

CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_aerodrome_statut
  ON self_assessment_campaigns (aerodrome_id, statut, date_cible);

CREATE INDEX IF NOT EXISTS idx_regulatory_suivi_aerodrome_update
  ON regulatory_update_suivi (aerodrome_id, update_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON interop_connecteurs TO authenticated;
GRANT SELECT, INSERT ON interop_audit TO authenticated;

-- ============================================================
-- FIN SECTION 43 — INTEROPÉRABILITÉ ENCADRÉE & PERFORMANCE
-- ============================================================

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/27_exemptions_liees_ecarts.sql
-- ============================================================

-- SGDA V5 — Partie 27 : Exemptions rattachées aux écarts (section 44)
--
-- Une exemption est une demande de l'exploitant portant sur un écart qu'il ne
-- peut pas corriger dans les délais requis, en raison de contraintes
-- financières, topographiques, environnementales, techniques, réglementaires
-- ou opérationnelles. L'inspecteur instruit ensuite la demande et suit les
-- mesures d'atténuation en surveillance continue.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS ecart_id uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS contraintes jsonb DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'ecarts'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exemptions_ecart_id_fkey'
  ) THEN
    ALTER TABLE exemptions
      ADD CONSTRAINT exemptions_ecart_id_fkey
      FOREIGN KEY (ecart_id) REFERENCES ecarts(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_exemptions_ecart_id ON exemptions(ecart_id);

COMMENT ON COLUMN exemptions.ecart_id IS
  'Écart concerné : l''exemption couvre un écart que l''exploitant ne peut corriger dans les délais requis';
COMMENT ON COLUMN exemptions.contraintes IS
  'Contraintes justifiant l''exemption : financiere, topographique, environnementale, technique, reglementaire, operationnelle, autre';

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/28_groupes_verification.sql
-- ============================================================

-- SGDA V5 — Partie 28 : Groupes de vérification (section 45)
--
-- Permet de définir des groupes d'inspecteurs (chef de groupe, domaines
-- attribués, membres) directement depuis les modules Planning et Surveillance.
-- Les groupes sont persistés en JSONB sur le planning (préparation) et sur la
-- surveillance (exécution), puis synchronisés avec les dossiers liés.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

ALTER TABLE plannings ADD COLUMN IF NOT EXISTS groupes JSONB DEFAULT '[]'::jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS groupes JSONB DEFAULT '[]'::jsonb;

COMMENT ON COLUMN plannings.groupes IS
  'Groupes de vérification du planning : [{ id, nom, chef_id, membres_ids, experts_externes, domaines }]';
COMMENT ON COLUMN surveillances.groupes IS
  'Groupes de vérification de la surveillance : [{ id, nom, chef_id, membres_ids, experts_externes, domaines }]';

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/29_plan_annuel_pertinence.sql
-- ============================================================

-- SGDA V5 — Partie 29 : Plan annuel — traçabilité de la pertinence et clôture (section 46)
--
-- - source : origine de la mission (profil de risque, carry-over écart/PAC/mission N,
--   renouvellement certification/homologation, suggestion AERORISQ, ajout manuel) ;
-- - pertinence : score 0-100, niveau, justifications et impact conservés pour
--   l'audit et l'affichage du plan annuel ;
-- - cloture_le : date de clôture réelle (surveillance clôturée + rapport transmis
--   à l'exploitant) ;
-- - decision_n1 : décision d'arbitrage N+1 (refus / report motivé).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.
-- Les écritures tolèrent l'absence de ces colonnes via ecrireAvecReparation,
-- mais leur exécution est nécessaire pour conserver ces informations en base.

ALTER TABLE plannings ADD COLUMN IF NOT EXISTS source JSONB;
ALTER TABLE plannings ADD COLUMN IF NOT EXISTS pertinence JSONB;
ALTER TABLE plannings ADD COLUMN IF NOT EXISTS cloture_le TIMESTAMPTZ;
ALTER TABLE plannings ADD COLUMN IF NOT EXISTS decision_n1 JSONB;

COMMENT ON COLUMN plannings.source IS
  'Origine de la mission : { type, raison, details[] }';
COMMENT ON COLUMN plannings.pertinence IS
  'Score de pertinence : { score, niveau, justifications[], impact }';
COMMENT ON COLUMN plannings.cloture_le IS
  'Date de clôture réelle : surveillance clôturée et rapport transmis à l''exploitant';
COMMENT ON COLUMN plannings.decision_n1 IS
  'Décision d''arbitrage N+1 conservée pour audit : { statut, motif, le }';

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/30_usoap_referentiel.sql
-- ============================================================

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

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/31_usoap_cycles_missions.sql
-- ============================================================

-- SGDA V5 — Partie 31 : USOAP CMA AGA — Cycles, missions officielles,
-- résultats officiels OACI et déficiences (section 48)
--
-- Un cycle est ouvert par un audit Full Scope et se clôture par une décision
-- humaine. Il contient plusieurs missions ICVM successives. Chaque mission
-- conserve son périmètre, ses dates, ses résultats et l'édition du référentiel
-- utilisée. Les travaux internes sont dans les tables usoap_preparations.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 48.1 — CYCLES USOAP CMA
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_cycles (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domaine_code        text NOT NULL DEFAULT 'AGA',
  code                text NOT NULL UNIQUE,
  libelle             text NOT NULL,
  statut              text NOT NULL DEFAULT 'en_cours'
                      CHECK (statut IN ('en_cours', 'cloture', 'archive')),
  date_ouverture      date NOT NULL DEFAULT CURRENT_DATE,
  date_cloture        date,
  edition_id          uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE RESTRICT,
  created_by          uuid,
  valide_par          uuid,
  valide_le           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (statut = 'en_cours' OR date_cloture IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_cycles_en_cours_unique
  ON usoap_cycles (domaine_code)
  WHERE statut = 'en_cours';

CREATE INDEX IF NOT EXISTS idx_usoap_cycles_domaine ON usoap_cycles (domaine_code, statut);

DROP TRIGGER IF EXISTS trg_usoap_cycles_touch ON usoap_cycles;
CREATE TRIGGER trg_usoap_cycles_touch
  BEFORE UPDATE ON usoap_cycles
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- ============================================================
-- SECTION 48.2 — MISSIONS OFFICIELLES OACI (FULL SCOPE / ICVM)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_missions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id              uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  type_mission          text NOT NULL CHECK (type_mission IN ('full_scope', 'icvm')),
  code_oaci             text,
  titre                 text NOT NULL,
  ordre_sequence        integer NOT NULL DEFAULT 1,
  date_debut            date,
  date_fin              date,
  date_confirmation_oaci date,
  statut                text NOT NULL DEFAULT 'confirmee_oaci'
                        CHECK (statut IN ('confirmee_oaci', 'realisee', 'annulee')),
  edition_id            uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE RESTRICT,
  perimetre_type        text NOT NULL DEFAULT 'partiel'
                        CHECK (perimetre_type IN ('complet', 'partiel', 'cible')),
  perimetre             jsonb NOT NULL DEFAULT '{}'::jsonb,
  document_rapport_id   uuid,
  reference_oaci        text,
  observations          text,
  cree_par              uuid,
  valide_par            uuid,
  valide_le             timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_missions_un_full_scope
  ON usoap_missions (cycle_id)
  WHERE type_mission = 'full_scope' AND statut <> 'annulee';

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_missions_code_oaci
  ON usoap_missions (code_oaci)
  WHERE code_oaci IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_usoap_missions_cycle
  ON usoap_missions (cycle_id, ordre_sequence);

CREATE OR REPLACE FUNCTION fn_usoap_mission_coherence()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_edition_cycle uuid;
BEGIN
  SELECT edition_id INTO v_edition_cycle FROM usoap_cycles WHERE id = NEW.cycle_id;
  IF v_edition_cycle IS NULL THEN
    RAISE EXCEPTION 'Cycle USOAP introuvable';
  END IF;
  IF NEW.edition_id IS DISTINCT FROM v_edition_cycle THEN
    RAISE EXCEPTION 'L''édition de la mission doit être celle du cycle (un référentiel modifié ouvre un nouveau cycle)';
  END IF;
  IF NEW.statut = 'realisee' AND NEW.date_fin IS NULL THEN
    RAISE EXCEPTION 'Une mission réalisée exige une date de fin';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_missions_coherence ON usoap_missions;
CREATE TRIGGER trg_usoap_missions_coherence
  BEFORE INSERT OR UPDATE ON usoap_missions
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_mission_coherence();

DROP TRIGGER IF EXISTS trg_usoap_missions_touch ON usoap_missions;
CREATE TRIGGER trg_usoap_missions_touch
  BEFORE UPDATE ON usoap_missions
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Périmètre détaillé par mission (PQ incluses).
CREATE TABLE IF NOT EXISTS usoap_mission_pq (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id    uuid NOT NULL REFERENCES usoap_missions(id) ON DELETE CASCADE,
  pq_id         uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id uuid NOT NULL REFERENCES usoap_pq_versions(id) ON DELETE RESTRICT,
  incluse       boolean NOT NULL DEFAULT true,
  commentaire   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mission_id, pq_id)
);

CREATE INDEX IF NOT EXISTS idx_usoap_mission_pq_mission ON usoap_mission_pq (mission_id, incluse);

-- ============================================================
-- SECTION 48.3 — RÉSULTATS OFFICIELS OACI PAR MISSION ET PQ
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_resultats_officiels (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id             uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  mission_id           uuid NOT NULL REFERENCES usoap_missions(id) ON DELETE CASCADE,
  pq_id                uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id        uuid NOT NULL REFERENCES usoap_pq_versions(id) ON DELETE RESTRICT,
  statut_officiel      text NOT NULL CHECK (statut_officiel IN (
                         'satisfaisant', 'non_satisfaisant', 'non_applicable', 'non_evalue')),
  date_resultat        date,
  reference_oaci       text,
  source_document_id   uuid,
  observation          text,
  actif                boolean NOT NULL DEFAULT true,
  remplace_id          uuid REFERENCES usoap_resultats_officiels(id) ON DELETE SET NULL,
  statut_enregistrement text NOT NULL DEFAULT 'saisi'
                        CHECK (statut_enregistrement IN ('saisi', 'valide', 'corrige')),
  saisi_par            uuid,
  saisi_le             timestamptz NOT NULL DEFAULT now(),
  valide_par           uuid,
  valide_le            timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_resultats_actif_unique
  ON usoap_resultats_officiels (mission_id, pq_id)
  WHERE actif = true;

CREATE INDEX IF NOT EXISTS idx_usoap_resultats_cycle_pq
  ON usoap_resultats_officiels (cycle_id, pq_id, actif, statut_enregistrement);

CREATE OR REPLACE FUNCTION fn_usoap_resultat_officiel_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cycle_mission uuid;
  v_edition_mission uuid;
  v_edition_version uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Les résultats officiels OACI ne peuvent pas être supprimés (correction par remplacement tracée)';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT cycle_id INTO v_cycle_mission FROM usoap_missions WHERE id = NEW.mission_id;
    IF NEW.cycle_id IS DISTINCT FROM v_cycle_mission THEN
      RAISE EXCEPTION 'Le cycle du résultat doit être celui de la mission';
    END IF;
    SELECT edition_id INTO v_edition_version FROM usoap_pq_versions WHERE id = NEW.pq_version_id;
    SELECT edition_id INTO v_edition_mission FROM usoap_missions WHERE id = NEW.mission_id;
    IF v_edition_version IS DISTINCT FROM v_edition_mission THEN
      RAISE EXCEPTION 'La version de PQ doit appartenir à l''édition du référentiel de la mission';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.statut_enregistrement = 'valide'
       AND (NEW.statut_officiel IS DISTINCT FROM OLD.statut_officiel
            OR NEW.pq_id IS DISTINCT FROM OLD.pq_id
            OR NEW.pq_version_id IS DISTINCT FROM OLD.pq_version_id
            OR NEW.reference_oaci IS DISTINCT FROM OLD.reference_oaci)
       AND NOT (OLD.actif = true AND NEW.actif = false AND NEW.statut_enregistrement = 'corrige') THEN
      RAISE EXCEPTION 'Un résultat officiel validé ne se modifie que par correction par remplacement';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_resultats_guard ON usoap_resultats_officiels;
CREATE TRIGGER trg_usoap_resultats_guard
  BEFORE INSERT OR UPDATE OR DELETE ON usoap_resultats_officiels
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_resultat_officiel_guard();

-- Vue du dernier résultat officiel actif validé par cycle et PQ.
CREATE OR REPLACE VIEW v_usoap_dernier_resultat_officiel AS
SELECT DISTINCT ON (r.cycle_id, r.pq_id)
  r.id,
  r.cycle_id,
  r.mission_id,
  r.pq_id,
  r.pq_version_id,
  r.statut_officiel,
  r.date_resultat,
  r.reference_oaci,
  r.source_document_id,
  r.observation,
  r.valide_par,
  r.valide_le,
  v.edition_id,
  v.ec_code,
  v.ppq,
  v.numero_affiche
FROM usoap_resultats_officiels r
JOIN usoap_pq_versions v ON v.id = r.pq_version_id
WHERE r.actif = true AND r.statut_enregistrement = 'valide'
ORDER BY r.cycle_id, r.pq_id, COALESCE(r.date_resultat, r.valide_le::date) DESC,
         r.valide_le DESC NULLS LAST, r.created_at DESC;

-- ============================================================
-- SECTION 48.4 — DÉFICIENCES OACI
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_deficiences (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id               uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  mission_origine_id     uuid REFERENCES usoap_missions(id) ON DELETE SET NULL,
  pq_id                  uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id          uuid NOT NULL REFERENCES usoap_pq_versions(id) ON DELETE RESTRICT,
  ec_code                text NOT NULL REFERENCES usoap_ec(code),
  code_officiel          text,
  libelle                text NOT NULL,
  description            text,
  reference_oaci         text,
  source_document_id     uuid,
  date_identification    date,
  statut_interne         text NOT NULL DEFAULT 'ouverte'
                         CHECK (statut_interne IN ('ouverte', 'en_traitement',
                           'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'resolue_interne')),
  statut_officiel        text NOT NULL DEFAULT 'ouverte'
                         CHECK (statut_officiel IN ('ouverte', 'resolue_oaci')),
  date_resolution_interne date,
  date_resolution_officielle date,
  pac_principal_id       uuid,
  saisi_par              uuid,
  valide_par             uuid,
  valide_le              timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_deficiences_cycle ON usoap_deficiences (cycle_id, statut_interne);
CREATE INDEX IF NOT EXISTS idx_usoap_deficiences_ec ON usoap_deficiences (cycle_id, ec_code);
CREATE INDEX IF NOT EXISTS idx_usoap_deficiences_pq ON usoap_deficiences (pq_id);

DROP TRIGGER IF EXISTS trg_usoap_deficiences_touch ON usoap_deficiences;
CREATE TRIGGER trg_usoap_deficiences_touch
  BEFORE UPDATE ON usoap_deficiences
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Lien optionnel résultat officiel <-> déficience (confirmation/résolution).
CREATE TABLE IF NOT EXISTS usoap_resultats_officiels_liens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resultat_id  uuid NOT NULL REFERENCES usoap_resultats_officiels(id) ON DELETE CASCADE,
  deficience_id uuid NOT NULL REFERENCES usoap_deficiences(id) ON DELETE CASCADE,
  effet        text NOT NULL CHECK (effet IN ('confirme', 'resout')),
  commentaire  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resultat_id, deficience_id, effet)
);

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/32_usoap_documents_preuves.sql
-- ============================================================

-- SGDA V5 — Partie 32 : USOAP CMA AGA — Bibliothèque documentaire,
-- versions immuables, extraction/index et preuves par PQ (section 49)
--
-- Un document est stocké une seule fois ; ses versions sont immuables et
-- archivées dans un bucket privé dédié. Les preuves sont des sélections
-- localisées (page/section/extrait) réutilisables sur plusieurs PQ via la
-- table de liaison usoap_pq_preuves (10 rubriques). Aucune copie physique
-- d'un document par PQ.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 49.1 — BUCKET PRIVÉ DÉDIÉ
-- ============================================================

INSERT INTO storage.buckets (id, name, public)
SELECT 'usoap-evidence', 'usoap-evidence', false
WHERE NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'usoap-evidence');

-- ============================================================
-- SECTION 49.2 — DOCUMENTS ET VERSIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_documents (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titre                text NOT NULL,
  type_document        text NOT NULL DEFAULT 'autre',
  emetteur             text,
  reference            text,
  version_libelle      text,
  date_document        date,
  langue               text NOT NULL DEFAULT 'fr',
  statut_cycle_vie     text NOT NULL DEFAULT 'actif'
                       CHECK (statut_cycle_vie IN ('brouillon', 'actif', 'remplace', 'obsolete', 'archive')),
  origine              text NOT NULL DEFAULT 'televerse'
                       CHECK (origine IN ('televerse', 'lien_externe', 'interne_aerorisq')),
  origine_table        text,
  origine_id           text,
  url_source           text,
  fichier_nom          text,
  fichier_mime         text,
  fichier_taille       integer,
  version_courante_id  uuid,
  empreinte_sha256     text,
  description          text,
  metadata             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by           uuid,
  deleted_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_documents_statut ON usoap_documents (statut_cycle_vie, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usoap_documents_origine ON usoap_documents (origine, origine_table, origine_id);

DROP TRIGGER IF EXISTS trg_usoap_documents_touch ON usoap_documents;
CREATE TRIGGER trg_usoap_documents_touch
  BEFORE UPDATE ON usoap_documents
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE TABLE IF NOT EXISTS usoap_document_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL REFERENCES usoap_documents(id) ON DELETE CASCADE,
  numero_version integer NOT NULL,
  fichier_path   text,
  fichier_nom    text,
  fichier_mime   text,
  fichier_taille integer,
  sha256         text,
  date_document  date,
  motif          text,
  depose_par     uuid,
  depose_le      timestamptz NOT NULL DEFAULT now(),
  statut         text NOT NULL DEFAULT 'active'
                 CHECK (statut IN ('active', 'remplacee', 'obsolete', 'archivee')),
  UNIQUE (document_id, numero_version)
);

CREATE INDEX IF NOT EXISTS idx_usoap_document_versions_doc ON usoap_document_versions (document_id, numero_version DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_usoap_documents_version_courante'
  ) THEN
    ALTER TABLE usoap_documents
      ADD CONSTRAINT fk_usoap_documents_version_courante
      FOREIGN KEY (version_courante_id) REFERENCES usoap_document_versions(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- ============================================================
-- SECTION 49.3 — EXTRACTIONS, CHUNKS ET INDEX
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_document_extractions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id       uuid NOT NULL REFERENCES usoap_documents(id) ON DELETE CASCADE,
  version_id        uuid NOT NULL REFERENCES usoap_document_versions(id) ON DELETE CASCADE,
  methode           text NOT NULL CHECK (methode IN (
                      'docx_natif', 'xlsx_natif', 'pdf_texte', 'ocr_vision', 'saisie_manuel')),
  statut            text NOT NULL DEFAULT 'en_attente'
                    CHECK (statut IN ('en_attente', 'en_cours', 'terminee', 'echec')),
  texte_integral    text,
  structure         jsonb NOT NULL DEFAULT '{}'::jsonb,
  nb_pages          integer,
  empreinte_texte   text,
  modele_ia         text,
  job_id            uuid,
  erreur            text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  termine_le        timestamptz
);

CREATE INDEX IF NOT EXISTS idx_usoap_extractions_version
  ON usoap_document_extractions (version_id, statut);

CREATE TABLE IF NOT EXISTS usoap_document_chunks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL REFERENCES usoap_documents(id) ON DELETE CASCADE,
  version_id     uuid NOT NULL REFERENCES usoap_document_versions(id) ON DELETE CASCADE,
  extraction_id  uuid REFERENCES usoap_document_extractions(id) ON DELETE SET NULL,
  chunk_id       text NOT NULL,
  page           integer,
  section        text,
  paragraphe     text,
  offset_debut   integer,
  offset_fin     integer,
  texte          text NOT NULL,
  empreinte      text,
  ordre          integer NOT NULL DEFAULT 0,
  tsv            tsvector GENERATED ALWAYS AS (
                   to_tsvector('french', coalesce(section, '') || ' ' || coalesce(texte, ''))
                 ) STORED,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version_id, chunk_id)
);

CREATE INDEX IF NOT EXISTS idx_usoap_chunks_version ON usoap_document_chunks (document_id, version_id, ordre);
CREATE INDEX IF NOT EXISTS idx_usoap_chunks_tsv ON usoap_document_chunks USING GIN (tsv);

CREATE TABLE IF NOT EXISTS usoap_chunk_embeddings (
  chunk_pk   uuid NOT NULL REFERENCES usoap_document_chunks(id) ON DELETE CASCADE,
  modele     text NOT NULL,
  embedding  jsonb NOT NULL,
  dims       integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chunk_pk, modele)
);

-- ============================================================
-- SECTION 49.4 — 10 RUBRIQUES DU DOSSIER DE PREUVES
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_rubriques (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  libelle     text NOT NULL,
  description text,
  ordre       integer NOT NULL,
  actif       boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO usoap_rubriques (code, libelle, ordre) VALUES
  ('R1', 'Cadre légal et réglementaire', 1),
  ('R2', 'Politiques, manuels et procédures', 2),
  ('R3', 'Organisation, rôles et responsabilités', 3),
  ('R4', 'Programmes, plans et objectifs', 4),
  ('R5', 'Ressources humaines, formation et compétences', 5),
  ('R6', 'Ressources techniques, infrastructures et outils', 6),
  ('R7', 'Enregistrements de mise en œuvre et données d''exploitation', 7),
  ('R8', 'Activités de surveillance, contrôle et inspections', 8),
  ('R9', 'Traitement des écarts, actions correctives et amélioration continue', 9),
  ('R10', 'Preuves d''efficacité et résultats mesurés', 10)
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- SECTION 49.5 — PREUVES LOCALISÉES ET LIAISON MULTI-PQ
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_preuves (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id      uuid REFERENCES usoap_documents(id) ON DELETE SET NULL,
  version_id       uuid REFERENCES usoap_document_versions(id) ON DELETE SET NULL,
  extraction_id    uuid REFERENCES usoap_document_extractions(id) ON DELETE SET NULL,
  chunk_pk         uuid REFERENCES usoap_document_chunks(id) ON DELETE SET NULL,
  localisation_texte text,
  localisation_jsonb jsonb NOT NULL DEFAULT '{}'::jsonb,
  extrait_texte    text,
  date_preuve      date,
  nature           text NOT NULL CHECK (nature IN (
                     'documentaire', 'operationnelle', 'conception', 'mise_en_oeuvre', 'efficacite')),
  pertinence       text NOT NULL CHECK (pertinence IN (
                     'directe', 'indirecte', 'complementaire', 'faible', 'non_pertinente')),
  etat_validation  text NOT NULL DEFAULT 'brouillon'
                   CHECK (etat_validation IN (
                     'brouillon', 'proposee_ia', 'en_attente', 'validee', 'rejetee', 'obsolete')),
  source_creation  text NOT NULL DEFAULT 'humain'
                   CHECK (source_creation IN ('humain', 'import', 'ia_suggestion')),
  valide_par       uuid,
  valide_le        timestamptz,
  motif_validation text,
  obsolete_le      timestamptz,
  metadata         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);

CREATE INDEX IF NOT EXISTS idx_usoap_preuves_document ON usoap_preuves (document_id, version_id);
CREATE INDEX IF NOT EXISTS idx_usoap_preuves_validation ON usoap_preuves (etat_validation);

DROP TRIGGER IF EXISTS trg_usoap_preuves_touch ON usoap_preuves;
CREATE TRIGGER trg_usoap_preuves_touch
  BEFORE UPDATE ON usoap_preuves
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE TABLE IF NOT EXISTS usoap_pq_preuves (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pq_id         uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE CASCADE,
  preuve_id     uuid NOT NULL REFERENCES usoap_preuves(id) ON DELETE CASCADE,
  rubrique_id   uuid NOT NULL REFERENCES usoap_rubriques(id) ON DELETE RESTRICT,
  role          text NOT NULL DEFAULT 'preuve_principale'
                CHECK (role IN ('preuve_principale', 'preuve_complementaire')),
  commentaire   text,
  statut_lien   text NOT NULL DEFAULT 'actif' CHECK (statut_lien IN ('actif', 'retire')),
  ajoute_par    uuid,
  ajoute_le     timestamptz NOT NULL DEFAULT now(),
  retire_par    uuid,
  retire_le     timestamptz,
  UNIQUE (pq_id, preuve_id, rubrique_id)
);

CREATE INDEX IF NOT EXISTS idx_usoap_pq_preuves_pq ON usoap_pq_preuves (pq_id, statut_lien);
CREATE INDEX IF NOT EXISTS idx_usoap_pq_preuves_preuve ON usoap_pq_preuves (preuve_id);

-- ============================================================
-- SOURCE: ancienne partie supabase/sql/33_usoap_evaluations_ei.sql
-- ============================================================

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

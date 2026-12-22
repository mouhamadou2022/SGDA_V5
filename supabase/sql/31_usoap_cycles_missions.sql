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

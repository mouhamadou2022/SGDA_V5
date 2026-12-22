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

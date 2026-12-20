-- ============================================================
-- SGDA V5 ? Partie 18/18 : AI Gateway souverain et Knowledge Layer (sections 34, 35)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 34 — AI GATEWAY SOUVERAIN : JOURNAL DE TRAÇABILITÉ (LOT 1)
-- Une ligne par appel LLM (jamais le contenu du prompt : seulement une
-- empreinte SHA-256, le provider, le modèle, le mode local/cloud, la
-- confidentialité, la durée, les tokens, le statut et le code d'erreur).
-- Écriture : exclusivement service_role (AI Gateway côté serveur).
-- Lecture : admin / dg_anacim via la route protégée /api/ia/gateway/logs.
-- ============================================================

CREATE TABLE IF NOT EXISTS ia_gateway_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  tache             text NOT NULL,
  agent_id          text,
  user_id           uuid,
  user_role         text,
  aerodrome_id      uuid,
  fournisseur       text,
  modele            text,
  mode              text CHECK (mode IN ('local', 'cloud')),
  confidentialite   text NOT NULL DEFAULT 'interne'
                    CHECK (confidentialite IN ('public', 'interne', 'confidentiel')),
  statut            text NOT NULL CHECK (statut IN ('succes', 'echec')),
  duree_ms          integer,
  tokens_prompt     integer,
  tokens_completion integer,
  tokens_total      integer,
  empreinte_requete text,
  code_erreur       text,
  message_erreur    text,
  metadata          jsonb
);

CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_created ON ia_gateway_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_tache ON ia_gateway_logs (tache, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_statut ON ia_gateway_logs (statut, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_user ON ia_gateway_logs (user_id, created_at DESC);

ALTER TABLE ia_gateway_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_gateway_logs_lecture_admin" ON ia_gateway_logs;
CREATE POLICY "ia_gateway_logs_lecture_admin" ON ia_gateway_logs
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'dg_anacim'));

-- ============================================================
-- FIN SECTION 34 — AI GATEWAY SOUVERAIN
-- ============================================================

-- ============================================================
-- SECTION 35 — KNOWLEDGE LAYER : EMBEDDINGS RAG + VERSIONS (LOT 2)
-- Cache d'embeddings locaux (Ollama) pour le RAG hybride et historique
-- des états documentaires du Kit Inspecteur. Aucun embedding cloud.
-- Écritures : service_role (indexation/recherche serveur) + snapshot
-- documentaire par les rôles autorisés à modifier le Kit.
-- ============================================================

CREATE TABLE IF NOT EXISTS ia_rag_embeddings (
  chunk_id    text NOT NULL,
  modele      text NOT NULL,
  document_id uuid NOT NULL REFERENCES kit_documents(id) ON DELETE CASCADE,
  chunk_hash  text NOT NULL,
  embedding   jsonb NOT NULL,
  dims        integer,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chunk_id, modele)
);

CREATE INDEX IF NOT EXISTS idx_ia_rag_embeddings_doc ON ia_rag_embeddings (document_id, modele);
CREATE INDEX IF NOT EXISTS idx_ia_rag_embeddings_modele ON ia_rag_embeddings (modele);

ALTER TABLE ia_rag_embeddings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_rag_embeddings_lecture" ON ia_rag_embeddings;
CREATE POLICY "ia_rag_embeddings_lecture" ON ia_rag_embeddings
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector', 'dg_anacim'));

CREATE TABLE IF NOT EXISTS kit_document_versions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL REFERENCES kit_documents(id) ON DELETE CASCADE,
  version        text,
  date_revision  text,
  reference_base text,
  nom            text,
  etat           text,
  empreinte      text NOT NULL,
  contenu_taille integer,
  extraits_count integer,
  snapshot       jsonb,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, empreinte)
);

CREATE INDEX IF NOT EXISTS idx_kit_document_versions_doc ON kit_document_versions (document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kit_document_versions_empreinte ON kit_document_versions (document_id, empreinte);

ALTER TABLE kit_document_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kit_document_versions_lecture" ON kit_document_versions;
CREATE POLICY "kit_document_versions_lecture" ON kit_document_versions
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector', 'dg_anacim'));

DROP POLICY IF EXISTS "kit_document_versions_insert" ON kit_document_versions;
CREATE POLICY "kit_document_versions_insert" ON kit_document_versions
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

-- ============================================================
-- FIN SECTION 35 — KNOWLEDGE LAYER
-- ============================================================



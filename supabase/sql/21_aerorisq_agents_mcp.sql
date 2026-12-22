-- ============================================================
-- SGDA V5 — Partie 21 : AERORISQ Agents & MCP (L2)
-- Fichier idempotent — exécuter après 20_aerorisq_skills_evaluation.sql.
-- ============================================================
-- SECTION 38 — AERORISQ AGENTS (COMPOSITION) ET MCP (OUTILS)
--
-- Séparation stricte des couches :
--   - Skill  = méthode de travail (couche 19) ;
--   - RAG    = connaissances (Knowledge Layer / Kit Inspecteur) ;
--   - MCP    = outils exposés par le serveur (lecture seule en L2) ;
--   - Agent  = composition déclarative (instructions + Skills + RAG optionnel
--              + allowlist d'outils MCP), exécutée via l'AI Gateway ;
--   - Gateway = confidentialité, routage des modèles, journalisation.
--
-- Un Agent n'élargit jamais les permissions : les outils MCP restent soumis à
-- leur propre allowlist, au flag IA_MCP_ENABLED et au contrôle de rôle. Aucune
-- écriture SGDA n'est effectuée par un outil MCP (lecture seule en L2, les
-- propositions d'écriture restent dans les modules métier avec validation
-- humaine). Les journaux d'audit ne contiennent ni contenu ni résultat d'outil.
-- ============================================================

-- Catalogue des Agents (identité + état courant).
CREATE TABLE IF NOT EXISTS ia_agents (
  id                  text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]{3,64}$'),
  nom                 text NOT NULL CHECK (char_length(nom) BETWEEN 3 AND 120),
  description         text NOT NULL DEFAULT '',
  domaine             text NOT NULL DEFAULT '',
  tache_gateway       text NOT NULL,
  confidentialite_min text NOT NULL DEFAULT 'interne'
                      CHECK (confidentialite_min IN ('public', 'interne', 'confidentiel')),
  statut              text NOT NULL DEFAULT 'brouillon'
                      CHECK (statut IN ('brouillon', 'valide', 'actif', 'desactive')),
  version_active      integer,
  priorite            integer NOT NULL DEFAULT 0,
  cree_par            uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Versions immuables dès validation technique. Une version d'Agent compose :
-- instructions, format de restitution, liste de Skills (identifiants), RAG
-- optionnel et allowlist d'outils MCP (noms du catalogue).
CREATE TABLE IF NOT EXISTS ia_agent_versions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id          text NOT NULL REFERENCES ia_agents(id) ON DELETE CASCADE,
  version           integer NOT NULL CHECK (version >= 1),
  instructions      text NOT NULL DEFAULT '',
  format_restitution text NOT NULL DEFAULT '',
  skills            jsonb NOT NULL DEFAULT '[]'::jsonb,
  rag_actif         boolean NOT NULL DEFAULT false,
  outils_mcp        jsonb NOT NULL DEFAULT '[]'::jsonb,
  statut            text NOT NULL DEFAULT 'brouillon'
                    CHECK (statut IN ('brouillon', 'valide', 'actif', 'desactive')),
  empreinte         text NOT NULL,
  cree_par          uuid,
  valide_par        uuid,
  valide_le         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, version)
);

-- Un seul Agent actif par identifiant à un instant donné.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ia_agent_versions_une_active
  ON ia_agent_versions (agent_id) WHERE statut = 'actif';

CREATE INDEX IF NOT EXISTS idx_ia_agents_statut ON ia_agents (statut);
CREATE INDEX IF NOT EXISTS idx_ia_agent_versions_agent
  ON ia_agent_versions (agent_id, version DESC);

-- Journal d'audit des Agents (métadonnées uniquement : jamais le prompt,
-- la réponse ni les instructions).
CREATE TABLE IF NOT EXISTS ia_agent_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id   text NOT NULL,
  version    integer,
  action     text NOT NULL CHECK (action IN (
               'creation', 'edition_identite', 'edition_brouillon', 'creation_version',
               'validation_technique', 'activation', 'desactivation', 'restauration',
               'test_execute', 'execution'
             )),
  acteur     uuid,
  role       text,
  metadata   jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_agent_audit_agent
  ON ia_agent_audit (agent_id, created_at DESC);

-- Catalogue d'activation des outils MCP. Les définitions (description, schéma
-- d'entrée) restent dans le code (`lib/ia/mcp/catalogue.ts`) ; cette table ne
-- porte que l'état d'activation et l'allowlist de rôles. Fail-safe : aucun
-- outil n'est actif par défaut.
CREATE TABLE IF NOT EXISTS ia_mcp_tools (
  nom             text PRIMARY KEY CHECK (nom ~ '^[a-z0-9_]{3,64}$'),
  actif           boolean NOT NULL DEFAULT false,
  roles_autorises jsonb NOT NULL DEFAULT '["admin"]'::jsonb
                  CHECK (jsonb_typeof(roles_autorises) = 'array'),
  modifie_par     uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Audit des appels et bascules d'outils MCP (métadonnées uniquement : jamais
-- les arguments ni le résultat d'un outil).
CREATE TABLE IF NOT EXISTS ia_mcp_audit (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action      text NOT NULL CHECK (action IN (
                'activation_outil', 'desactivation_outil', 'appel_outil'
              )),
  outil       text NOT NULL,
  acteur      uuid,
  role        text,
  statut      text CHECK (statut IS NULL OR statut IN ('succes', 'echec', 'refuse')),
  code_erreur text,
  duree_ms    integer,
  metadata    jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_mcp_audit_outil
  ON ia_mcp_audit (outil, created_at DESC);

-- Seed : catalogue d'outils MCP en lecture seule, INACTIFS par défaut.
INSERT INTO ia_mcp_tools (nom, actif) VALUES
  ('sgda_lister_aerodromes', false),
  ('sgda_profil_risque', false),
  ('sgda_lister_ecarts', false),
  ('sgda_etat_surveillances', false),
  ('sgda_lister_dossiers', false),
  ('sgda_detail_dossier', false),
  ('sgda_lister_evenements', false),
  ('sgda_certifications_homologations', false),
  ('sgda_detail_certification_homologation', false),
  ('sgda_etat_planning', false),
  ('sgda_lister_formations', false)
ON CONFLICT (nom) DO NOTHING;

-- Mise à jour automatique de updated_at.
CREATE OR REPLACE FUNCTION ia_l2_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ia_agents_updated_at ON ia_agents;
CREATE TRIGGER trg_ia_agents_updated_at
  BEFORE UPDATE ON ia_agents
  FOR EACH ROW EXECUTE FUNCTION ia_l2_touch_updated_at();

DROP TRIGGER IF EXISTS trg_ia_mcp_tools_updated_at ON ia_mcp_tools;
CREATE TRIGGER trg_ia_mcp_tools_updated_at
  BEFORE UPDATE ON ia_mcp_tools
  FOR EACH ROW EXECUTE FUNCTION ia_l2_touch_updated_at();

-- Immuabilité des versions d'Agent hors brouillon.
CREATE OR REPLACE FUNCTION ia_agent_versions_immuable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.statut <> 'brouillon' THEN
      RAISE EXCEPTION 'Version d''Agent non supprimable : seule une version brouillon peut être supprimée';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.statut <> 'brouillon' THEN
    IF NEW.agent_id IS DISTINCT FROM OLD.agent_id
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.instructions IS DISTINCT FROM OLD.instructions
       OR NEW.format_restitution IS DISTINCT FROM OLD.format_restitution
       OR NEW.skills IS DISTINCT FROM OLD.skills
       OR NEW.rag_actif IS DISTINCT FROM OLD.rag_actif
       OR NEW.outils_mcp IS DISTINCT FROM OLD.outils_mcp
       OR NEW.empreinte IS DISTINCT FROM OLD.empreinte
    THEN
      RAISE EXCEPTION 'Version d''Agent validée : contenu immuable, créez une nouvelle version';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ia_agent_versions_immuable ON ia_agent_versions;
CREATE TRIGGER trg_ia_agent_versions_immuable
  BEFORE UPDATE OR DELETE ON ia_agent_versions
  FOR EACH ROW EXECUTE FUNCTION ia_agent_versions_immuable();

-- RLS : administration réservée au rôle admin (le runtime serveur passe par
-- service_role, qui contourne la RLS par conception Supabase).
ALTER TABLE ia_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_agent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_agent_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_mcp_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_mcp_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_agents_admin" ON ia_agents;
CREATE POLICY "ia_agents_admin" ON ia_agents
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_agent_versions_admin" ON ia_agent_versions;
CREATE POLICY "ia_agent_versions_admin" ON ia_agent_versions
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_agent_audit_admin" ON ia_agent_audit;
CREATE POLICY "ia_agent_audit_admin" ON ia_agent_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_mcp_tools_admin" ON ia_mcp_tools;
CREATE POLICY "ia_mcp_tools_admin" ON ia_mcp_tools
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_mcp_audit_admin" ON ia_mcp_audit;
CREATE POLICY "ia_mcp_audit_admin" ON ia_mcp_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- ============================================================
-- FIN SECTION 38 — AERORISQ AGENTS & MCP
-- ============================================================

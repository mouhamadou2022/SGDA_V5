-- ============================================================
-- SGDA V5 — Partie 19 : AERORISQ Skills (socle L0 / administration L1)
-- Fichier idempotent — exécuter les parties dans l'ordre numérique.
-- ============================================================
-- SECTION 36 — AERORISQ SKILLS : CATALOGUE, VERSIONS, AUDIT
--
-- Un Skill fournit une MÉTHODE de travail (instructions, méthodologie,
-- références réglementaires, règles de décision, format de restitution).
-- Il ne remplace ni le RAG (connaissances) ni le AI Gateway (confidentialité
-- et routage des modèles) et n'élargit jamais les permissions.
--
-- Cycle de vie d'une version : brouillon → valide (validation technique) →
-- actif → desactive. La validation technique n'est PAS une certification de
-- conformité réglementaire : la revue méthodologique et la vérification des
-- références sont tracées séparément.
--
-- Lecture/écriture directe : admin uniquement (RLS). Le runtime serveur lit
-- les Skills actifs via service_role (AI Orchestrator).
-- ============================================================

-- Confidentialité des documents du Kit Inspecteur : permet de vérifier
-- qu'une référence documentaire attachée à un Skill respecte la politique
-- de confidentialité de la tâche AI Gateway (aucun contournement possible).
ALTER TABLE kit_documents
  ADD COLUMN IF NOT EXISTS confidentialite text NOT NULL DEFAULT 'interne';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'kit_documents_confidentialite_check'
  ) THEN
    ALTER TABLE kit_documents
      ADD CONSTRAINT kit_documents_confidentialite_check
      CHECK (confidentialite IN ('public', 'interne', 'confidentiel'));
  END IF;
END $$;

-- Catalogue des Skills (identité + état courant).
CREATE TABLE IF NOT EXISTS ia_skills (
  id                  text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]{3,64}$'),
  nom                 text NOT NULL CHECK (char_length(nom) BETWEEN 3 AND 120),
  description         text NOT NULL DEFAULT '',
  domaine             text NOT NULL,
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

-- Versions immuables dès validation technique.
CREATE TABLE IF NOT EXISTS ia_skill_versions (
  id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id                     text NOT NULL REFERENCES ia_skills(id) ON DELETE CASCADE,
  version                      integer NOT NULL CHECK (version >= 1),
  instructions                 text NOT NULL DEFAULT '',
  methodologie                 jsonb NOT NULL DEFAULT '[]'::jsonb,
  references_reglementaires    jsonb NOT NULL DEFAULT '[]'::jsonb,
  regles_decision              jsonb NOT NULL DEFAULT '[]'::jsonb,
  format_restitution           text NOT NULL DEFAULT '',
  declencheurs                 jsonb NOT NULL DEFAULT '[]'::jsonb,
  documents_methodologiques    jsonb NOT NULL DEFAULT '[]'::jsonb,
  statut                       text NOT NULL DEFAULT 'brouillon'
                               CHECK (statut IN ('brouillon', 'valide', 'actif', 'desactive')),
  empreinte                    text NOT NULL,
  cree_par                     uuid,
  valide_par                   uuid,
  valide_le                    timestamptz,
  methodologie_validee_par     uuid,
  methodologie_validee_le      timestamptz,
  methodologie_revue_statut    text NOT NULL DEFAULT 'non_revue'
                               CHECK (methodologie_revue_statut IN ('non_revue', 'validee', 'rejetee')),
  methodologie_revue_commentaire text,
  references_verifiees_par     uuid,
  references_verifiees_le      timestamptz,
  references_revue_statut      text NOT NULL DEFAULT 'non_revue'
                               CHECK (references_revue_statut IN ('non_revue', 'validee', 'rejetee')),
  references_revue_commentaire text,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (skill_id, version)
);

-- Un seul Skill actif par identifiant à un instant donné.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ia_skill_versions_une_active
  ON ia_skill_versions (skill_id) WHERE statut = 'actif';

CREATE INDEX IF NOT EXISTS idx_ia_skills_statut ON ia_skills (statut);
CREATE INDEX IF NOT EXISTS idx_ia_skill_versions_skill
  ON ia_skill_versions (skill_id, version DESC);

-- Journal d'audit des actions d'administration (métadonnées uniquement,
-- jamais le contenu des instructions ni le prompt).
CREATE TABLE IF NOT EXISTS ia_skill_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id   text NOT NULL,
  version    integer,
  action     text NOT NULL CHECK (action IN (
               'creation', 'edition_identite', 'edition_brouillon', 'creation_version',
               'validation_technique', 'revue_methodologie', 'revue_references',
               'activation', 'desactivation', 'restauration', 'test_execute'
             )),
  acteur     uuid,
  role       text,
  metadata   jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_skill_audit_skill
  ON ia_skill_audit (skill_id, created_at DESC);

-- Agrégation d'utilisation depuis le journal AI Gateway (métadonnées skills).
CREATE INDEX IF NOT EXISTS idx_ia_gateway_logs_skills
  ON ia_gateway_logs USING gin ((metadata -> 'skills') jsonb_path_ops);

-- Mise à jour automatique de updated_at sur ia_skills.
CREATE OR REPLACE FUNCTION ia_skills_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ia_skills_updated_at ON ia_skills;
CREATE TRIGGER trg_ia_skills_updated_at
  BEFORE UPDATE ON ia_skills
  FOR EACH ROW EXECUTE FUNCTION ia_skills_touch_updated_at();

-- Immuabilité : dès qu'une version n'est plus brouillon, son contenu ne peut
-- plus être modifié (créer une nouvelle version) et elle ne peut être supprimée.
CREATE OR REPLACE FUNCTION ia_skill_versions_immuable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.statut <> 'brouillon' THEN
      RAISE EXCEPTION 'Version de Skill non supprimable : seule une version brouillon peut être supprimée';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.statut <> 'brouillon' THEN
    IF NEW.skill_id IS DISTINCT FROM OLD.skill_id
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.instructions IS DISTINCT FROM OLD.instructions
       OR NEW.methodologie IS DISTINCT FROM OLD.methodologie
       OR NEW.references_reglementaires IS DISTINCT FROM OLD.references_reglementaires
       OR NEW.regles_decision IS DISTINCT FROM OLD.regles_decision
       OR NEW.format_restitution IS DISTINCT FROM OLD.format_restitution
       OR NEW.declencheurs IS DISTINCT FROM OLD.declencheurs
       OR NEW.documents_methodologiques IS DISTINCT FROM OLD.documents_methodologiques
       OR NEW.empreinte IS DISTINCT FROM OLD.empreinte
    THEN
      RAISE EXCEPTION 'Version de Skill validée : contenu immuable, créez une nouvelle version';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ia_skill_versions_immuable ON ia_skill_versions;
CREATE TRIGGER trg_ia_skill_versions_immuable
  BEFORE UPDATE OR DELETE ON ia_skill_versions
  FOR EACH ROW EXECUTE FUNCTION ia_skill_versions_immuable();

-- RLS : administration réservée au rôle admin (le runtime serveur passe par
-- service_role, qui contourne la RLS par conception Supabase).
ALTER TABLE ia_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_skill_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_skill_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_skills_admin" ON ia_skills;
CREATE POLICY "ia_skills_admin" ON ia_skills
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_skill_versions_admin" ON ia_skill_versions;
CREATE POLICY "ia_skill_versions_admin" ON ia_skill_versions
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_skill_audit_admin" ON ia_skill_audit;
CREATE POLICY "ia_skill_audit_admin" ON ia_skill_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- ============================================================
-- FIN SECTION 36 — AERORISQ SKILLS
-- ============================================================

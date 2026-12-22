-- ============================================================
-- SGDA V5 — Partie 22 : AERORISQ — mémoire des corrections validées
-- Fichier idempotent — exécuter après 21_aerorisq_agents_mcp.sql.
-- ============================================================
-- SECTION 39 — CORRECTIONS UTILISATEURS & APPRENTISSAGE CONTRÔLÉ
--
-- Chaque correction d'une réponse IA est enregistrée avec la question,
-- la réponse initiale et la réponse corrigée. Les corrections validées
-- (administrateur/inspecteur, puis revue admin possible) sont réinjectées
-- en few-shot ciblé dans les prompts du Copilote et de l'orchestrateur.
-- Aucune correction n'est injectée tant qu'elle n'est pas au statut
-- « validee ». Aucune donnée n'est exposée publiquement (RLS admin).
-- ============================================================

CREATE TABLE IF NOT EXISTS ia_corrections (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module             text NOT NULL DEFAULT 'agent-copilote',
  agent_id           text NOT NULL DEFAULT 'copilote',
  intention          text,
  aerodrome_id       text,
  question           text NOT NULL,
  reponse_ia         text NOT NULL,
  correction         text NOT NULL,
  contexte           jsonb NOT NULL DEFAULT '{}'::jsonb,
  statut             text NOT NULL DEFAULT 'en_attente'
                     CHECK (statut IN ('en_attente', 'validee', 'rejetee')),
  texte_hash         text NOT NULL,
  cree_par           uuid,
  role_createur      text,
  valide_par         uuid,
  valide_le          timestamptz,
  motif_rejet        text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, texte_hash)
);

CREATE INDEX IF NOT EXISTS idx_ia_corrections_statut
  ON ia_corrections (statut, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_corrections_module_agent
  ON ia_corrections (module, agent_id, statut);
CREATE INDEX IF NOT EXISTS idx_ia_corrections_aerodrome
  ON ia_corrections (aerodrome_id) WHERE aerodrome_id IS NOT NULL;

ALTER TABLE ia_corrections ENABLE ROW LEVEL SECURITY;

-- Lecture et administration réservées au rôle admin (le runtime serveur
-- passe par service_role, qui contourne la RLS par conception Supabase).
DROP POLICY IF EXISTS "ia_corrections_admin" ON ia_corrections;
CREATE POLICY "ia_corrections_admin" ON ia_corrections
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- Journalisation best-effort des décisions admin (métadonnées uniquement).
CREATE TABLE IF NOT EXISTS ia_corrections_audit (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correction_id uuid,
  action      text NOT NULL CHECK (action IN ('creation', 'validation', 'rejet', 'suppression', 'reouverture')),
  acteur      uuid,
  role        text,
  metadata    jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_corrections_audit_created
  ON ia_corrections_audit (created_at DESC);

ALTER TABLE ia_corrections_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ia_corrections_audit_admin" ON ia_corrections_audit;
CREATE POLICY "ia_corrections_audit_admin" ON ia_corrections_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- ============================================================
-- FIN SECTION 39 — CORRECTIONS UTILISATEURS & APPRENTISSAGE CONTRÔLÉ
-- ============================================================

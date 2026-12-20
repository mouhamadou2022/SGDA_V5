-- ============================================================
-- SGDA V5 ? Partie 15/18 : Persistance serveur exemptions, enqu?tes, templates et m?moire checklist (sections 25 ? 28)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 25 — PERSISTANCE SERVEUR DES EXEMPTIONS (2026-09-20)
-- La table existait (RLS + politiques 7.10) mais n'était ni lue ni écrite
-- (données 100 % locales). Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
-- Colonnes métier du slice (mesures imbriquées en JSONB, comme
-- checklist_hierarchy sur surveillances).
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS reference            text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS parent_id            uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS parent_type          text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS certification_id     uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS homologation_id      uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS aerodrome_id         uuid;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_demande         timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS domaines_concerne    jsonb DEFAULT '[]'::jsonb;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS description          text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS etude_securite_url   text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS formulaire_dg_url    text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS decision             text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS numero_arrete        text;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_arrete          timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_debut           timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_fin             timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_fin_prevue      timestamptz;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS duree_mois           integer;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS statut               text DEFAULT 'active';
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS mesures              jsonb DEFAULT '[]'::jsonb;
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS created_at           timestamptz DEFAULT now();
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS updated_at           timestamptz DEFAULT now();
ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS created_by           uuid;

-- updated_at automatique (même trigger que les autres tables si présent).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_exemptions_updated_at') THEN
    CREATE TRIGGER trg_exemptions_updated_at
      BEFORE UPDATE ON exemptions
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Fonction utilitaire absente sur certaines bases : non bloquant.
  NULL;
END $$;

-- ============================================================
-- SECTION 26 — PERSISTANCE SERVEUR DES ENQUÊTES + RÉPONSES (2026-09-20)
-- Les enquêtes et leurs réponses étaient 100 % locales (perdues au
-- rechargement — les réponses alimentent le score C1 via profilsSlice).
-- La table delegations existait déjà (ligne 1275) mais n'était ni lue
-- ni écrite : aucun changement SQL requis pour elle.
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
CREATE TABLE IF NOT EXISTS enquetes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  reference       TEXT,
  titre           TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  type_enquete    TEXT NOT NULL DEFAULT '',
  aerodrome_ids   JSONB NOT NULL DEFAULT '[]'::jsonb,
  questions       JSONB NOT NULL DEFAULT '[]'::jsonb,
  deadline        TIMESTAMPTZ,
  statut          TEXT NOT NULL DEFAULT 'brouillon',
  created_by      UUID
);

CREATE TABLE IF NOT EXISTS reponses_enquetes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  enquete_id      UUID NOT NULL REFERENCES enquetes(id) ON DELETE CASCADE,
  aerodrome_id    UUID,
  repondant_id    UUID,
  repondant_nom   TEXT NOT NULL DEFAULT '',
  repondant_role  TEXT NOT NULL DEFAULT '',
  reponses        JSONB NOT NULL DEFAULT '{}'::jsonb,
  score_c1        NUMERIC,
  submitted_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Robustesse (erreur 42703 constatée) : si les tables pré-existaient avec
-- un autre schéma, CREATE IF NOT EXISTS est sauté mais les politiques
-- ci-dessous exigent ces colonnes → on les complète (modèle SECTION 25).
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS titre TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS type_enquete TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS aerodrome_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS questions JSONB DEFAULT '[]'::jsonb;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS deadline TIMESTAMPTZ;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS statut TEXT DEFAULT 'brouillon';
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS created_by UUID;
-- Équipe pilote (chef pilote + membres) — même principe que les autres processus.
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS responsable_id UUID;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS equipe_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS chef_id UUID;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS assigne_le TIMESTAMPTZ;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS assigne_par TEXT;
ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS cloture_par UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS enquete_id UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS aerodrome_id UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS repondant_id UUID;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS repondant_nom TEXT;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS repondant_role TEXT;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS reponses JSONB DEFAULT '{}'::jsonb;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS score_c1 NUMERIC;
ALTER TABLE reponses_enquetes ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_enquetes_statut ON enquetes(statut);
CREATE INDEX IF NOT EXISTS idx_reponses_enquete ON reponses_enquetes(enquete_id);
CREATE INDEX IF NOT EXISTS idx_reponses_aerodrome ON reponses_enquetes(aerodrome_id);

-- updated_at automatique (même garde-fou que la SECTION 25).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_enquetes_updated_at') THEN
    CREATE TRIGGER trg_enquetes_updated_at
      BEFORE UPDATE ON enquetes
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_reponses_enquetes_updated_at') THEN
    CREATE TRIGGER trg_reponses_enquetes_updated_at
      BEFORE UPDATE ON reponses_enquetes
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE enquetes ENABLE ROW LEVEL SECURITY;
ALTER TABLE reponses_enquetes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON enquetes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON reponses_enquetes TO authenticated;

-- Lecture : ANACIM + exploitants des aérodromes ciblés (ou sans filtre).
DROP POLICY IF EXISTS "enquetes_select" ON enquetes;
CREATE POLICY "enquetes_select" ON enquetes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_ids = '[]'::jsonb
      OR aerodrome_ids @> to_jsonb(get_user_aerodrome_id()::text)
    )
  );

DROP POLICY IF EXISTS "enquetes_write" ON enquetes;
CREATE POLICY "enquetes_write" ON enquetes
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "reponses_select" ON reponses_enquetes;
CREATE POLICY "reponses_select" ON reponses_enquetes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
      OR repondant_id = get_user_internal_id()
    )
  );

-- Écriture : ANACIM + tout utilisateur authentifié répondant (insert),
-- modification/suppression réservées ANACIM.
DROP POLICY IF EXISTS "reponses_insert" ON reponses_enquetes;
CREATE POLICY "reponses_insert" ON reponses_enquetes
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "reponses_update" ON reponses_enquetes;
CREATE POLICY "reponses_update" ON reponses_enquetes
  FOR UPDATE USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "reponses_delete" ON reponses_enquetes;
CREATE POLICY "reponses_delete" ON reponses_enquetes
  FOR DELETE USING (get_user_role() IN ('admin','inspector'));

-- ============================================================
-- SECTION 27 — NATURE DES TEMPLATES (2026-09-20)
-- Les templates ne sont plus que des checklists : fiches, formulaires,
-- guides cohabitent dans la même table. La sélection pour les
-- surveillances ne retient QUE les checklists (voir loadTemplates...).
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS nature text DEFAULT 'checklist';
UPDATE checklist_templates SET nature = 'checklist' WHERE nature IS NULL;

-- ============================================================
-- SECTION 28 — MÉMOIRE CHECKLIST PARTAGÉE (2026-09-20)
-- L'apprentissage (historique par item) vivait en IndexedDB par poste :
-- perdu au changement de poste, jamais mutualisé. Cette table le
-- partage entre inspecteurs (last-write-wins à l'upsert, comme exemptions).
-- id = clé composite texte (aerodrome_type_domaine_..._item), PAS un uuid.
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================
CREATE TABLE IF NOT EXISTS checklist_memory (
  id                      TEXT PRIMARY KEY,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id            TEXT,
  type_inspection         TEXT,
  domaine                 TEXT,
  sous_domaine            TEXT,
  sous_sous_domaine       TEXT,
  item_id                 TEXT,
  item_numero             TEXT,
  item_description        TEXT,
  historique_resultats    JSONB NOT NULL DEFAULT '[]'::jsonb,
  taux_conformite         NUMERIC,
  nb_occurrences          INTEGER NOT NULL DEFAULT 0,
  dernier_resultat        TEXT,
  derniere_observation    TEXT,
  fichiers_types          JSONB DEFAULT '[]'::jsonb,
  confiance               NUMERIC,
  feedback_ajustement     NUMERIC,
  dernier_feedback        TIMESTAMPTZ,
  feedback_correction     TEXT,
  nb_corrections          INTEGER NOT NULL DEFAULT 0,
  nb_erreurs_correction   INTEGER NOT NULL DEFAULT 0,
  alerte_ecart_recurrent  BOOLEAN NOT NULL DEFAULT false,
  text_modifications      JSONB DEFAULT '[]'::jsonb
);

-- Robustesse (modèle SECTION 26) : complète si la table pré-existait autrement.
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS aerodrome_id TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS type_inspection TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS domaine TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS sous_domaine TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS sous_sous_domaine TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS item_id TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS item_numero TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS item_description TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS historique_resultats JSONB DEFAULT '[]'::jsonb;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS taux_conformite NUMERIC;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS nb_occurrences INTEGER DEFAULT 0;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS dernier_resultat TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS derniere_observation TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS fichiers_types JSONB DEFAULT '[]'::jsonb;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS confiance NUMERIC;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS feedback_ajustement NUMERIC;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS dernier_feedback TIMESTAMPTZ;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS feedback_correction TEXT;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS nb_corrections INTEGER DEFAULT 0;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS nb_erreurs_correction INTEGER DEFAULT 0;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS alerte_ecart_recurrent BOOLEAN DEFAULT false;
ALTER TABLE checklist_memory ADD COLUMN IF NOT EXISTS text_modifications JSONB DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_checklist_memory_aerodrome ON checklist_memory(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_checklist_memory_item ON checklist_memory(item_id);
CREATE INDEX IF NOT EXISTS idx_checklist_memory_domaine ON checklist_memory(domaine);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_checklist_memory_updated_at') THEN
    CREATE TRIGGER trg_checklist_memory_updated_at
      BEFORE UPDATE ON checklist_memory
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE checklist_memory ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON checklist_memory TO authenticated;

-- Lecture : apprentissage mutualisé — tout ANACIM + exploitants.
DROP POLICY IF EXISTS "checklist_memory_select" ON checklist_memory;
CREATE POLICY "checklist_memory_select" ON checklist_memory
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()::text
    )
  );

-- Écriture : ANACIM (upsert last-write-wins).
DROP POLICY IF EXISTS "checklist_memory_write" ON checklist_memory;
CREATE POLICY "checklist_memory_write" ON checklist_memory
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ============================================================

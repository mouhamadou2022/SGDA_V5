-- ============================================================
-- SGDA V5 ? Partie 05/18 : Policies RLS 2/3 (sections 7.14 ? 7.16)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- ║  7.14 ENQUÊTES                                           ║
-- ╚══════════════════════════════════════════════════════════╝
--
-- Les policies enquetes_select / enquetes_write sont définies dans la
-- SECTION 26 (après l’ajout de la colonne aerodrome_ids). Ne pas les
-- dupliquer ici : la dernière définition doit rester la seule.

-- Enquête-Aérodromes (jonction)
DROP POLICY IF EXISTS "enquete_aerodromes_select" ON enquete_aerodromes;
CREATE POLICY "enquete_aerodromes_select" ON enquete_aerodromes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "enquete_aerodromes_write" ON enquete_aerodromes;
CREATE POLICY "enquete_aerodromes_write" ON enquete_aerodromes
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Réponses enquête
DROP POLICY IF EXISTS "reponses_enquete_select" ON reponses_enquete;
CREATE POLICY "reponses_enquete_select" ON reponses_enquete
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "reponses_enquete_insert" ON reponses_enquete;
CREATE POLICY "reponses_enquete_insert" ON reponses_enquete
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "reponses_enquete_write_admin" ON reponses_enquete;
CREATE POLICY "reponses_enquete_write_admin" ON reponses_enquete
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.15 MESSAGERIE (CORRIGÉE — to_id null pour groupe)    ║
-- ╚══════════════════════════════════════════════════════════╝

-- Conversations
DROP POLICY IF EXISTS "conversations_select" ON conversations;
CREATE POLICY "conversations_select" ON conversations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR get_user_internal_id() = ANY(participants)
    )
  );

DROP POLICY IF EXISTS "conversations_write" ON conversations;
CREATE POLICY "conversations_write" ON conversations
  FOR ALL USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR get_user_internal_id() = ANY(participants)
    )
  );

-- Conversation participants (jonction)
DROP POLICY IF EXISTS "conv_participants_select" ON conversation_participants;
CREATE POLICY "conv_participants_select" ON conversation_participants
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "conv_participants_write" ON conversation_participants;
CREATE POLICY "conv_participants_write" ON conversation_participants
  FOR ALL USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR utilisateur_id = get_user_internal_id()
    )
  );

-- Messages (FIX : couvre les messages directs, de groupe, CC et archivés)
DROP POLICY IF EXISTS "messages_select" ON messages;
CREATE POLICY "messages_select" ON messages
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() = 'admin'
      OR from_id = get_user_internal_id()
      OR to_id = get_user_internal_id()
      OR (cc_id IS NOT NULL AND cc_id::jsonb ? get_user_internal_id()::text)
      -- Message de conversation (participant au canal)
      OR (
        conversation_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM conversation_participants cp
          WHERE cp.conversation_id = messages.conversation_id
            AND cp.utilisateur_id  = get_user_internal_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "messages_insert" ON messages;
CREATE POLICY "messages_insert" ON messages
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND from_id = get_user_internal_id()
  );

DROP POLICY IF EXISTS "messages_update" ON messages;
CREATE POLICY "messages_update" ON messages
  FOR UPDATE USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() = 'admin'
      OR from_id = get_user_internal_id()
      OR to_id = get_user_internal_id()
      OR (cc_id IS NOT NULL AND cc_id::jsonb ? get_user_internal_id()::text)
      OR (
        conversation_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM conversation_participants cp
          WHERE cp.conversation_id = messages.conversation_id
            AND cp.utilisateur_id  = get_user_internal_id()
        )
      )
    )
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.16 REGISTRES                                          ║
-- ╚══════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS registre_entries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type          TEXT NOT NULL CHECK (type IN ('certification','homologation','surveillance','evenement','ecart','dossier','document','formation')),
  reference     TEXT NOT NULL DEFAULT '',
  titre         TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  date_entree   TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE SET NULL,
  fichiers      JSONB NOT NULL DEFAULT '[]'::jsonb,
  timeline      JSONB NOT NULL DEFAULT '[]'::jsonb,
  statut        TEXT NOT NULL DEFAULT 'valide' CHECK (statut IN ('valide','archive')),
  auto_generated BOOLEAN NOT NULL DEFAULT false,
  source_id     TEXT,
  source_type   TEXT,
  metadata      JSONB,
  ia_analysis   JSONB,
  created_by    TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reg_entries_type ON registre_entries(type);
CREATE INDEX IF NOT EXISTS idx_reg_entries_aerodrome ON registre_entries(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_reg_entries_date ON registre_entries(date_entree DESC);
-- 2026-10-06 — Références uniques (registre réglementaire) : l'ancien compteur
-- length+1 dupliquait après suppression/accès concurrents. Table vide vérifiée.
CREATE UNIQUE INDEX IF NOT EXISTS idx_reg_entries_reference_unique ON registre_entries(reference);
-- 2026-10-07 — Références uniques (écarts, formations, dossiers) : même cause,
-- même remède côté client (max+1). Garde-fou base : ne s'applique que si la
-- colonne existe. IMPORTANT : dédupliquer d'abord en prod, sinon la création
-- échoue :
--   SELECT reference, COUNT(*) FROM ecarts GROUP BY reference HAVING COUNT(*) > 1;
--   (idem formations, dossiers). evenements_securite est déjà couvert en prod
--   par evenements_securite_reference_key.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ecarts' AND column_name = 'reference') THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ecarts_reference_unique ON ecarts(reference);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'formations' AND column_name = 'reference') THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_formations_reference_unique ON formations(reference);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'dossiers' AND column_name = 'reference') THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_dossiers_reference_unique ON dossiers(reference);
  END IF;
END $$;

-- Migrations idempotentes : colonnes ajoutées APRÈS la création de la table
-- (sinon CREATE TABLE IF NOT EXISTS ne les applique pas aux bases existantes)
DO $$ BEGIN
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS type          TEXT NOT NULL DEFAULT '' CHECK (type IN ('certification','homologation','surveillance','evenement','ecart','dossier','document','formation'));
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS reference     TEXT NOT NULL DEFAULT '';
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS titre         TEXT NOT NULL DEFAULT '';
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS description   TEXT NOT NULL DEFAULT '';
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS date_entree   TIMESTAMPTZ NOT NULL DEFAULT now();
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE SET NULL;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS fichiers      JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS timeline      JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS statut        TEXT NOT NULL DEFAULT 'valide' CHECK (statut IN ('valide','archive'));
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS auto_generated BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS source_id     TEXT;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS source_type   TEXT;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS metadata      JSONB;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS ia_analysis   JSONB;
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS created_by    TEXT NOT NULL DEFAULT '';
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS created_at    TIMESTAMPTZ NOT NULL DEFAULT now();
  ALTER TABLE registre_entries ADD COLUMN IF NOT EXISTS updated_at    TIMESTAMPTZ NOT NULL DEFAULT now();
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DROP POLICY IF EXISTS "reg_entries_select" ON registre_entries;
CREATE POLICY "reg_entries_select" ON registre_entries
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "reg_entries_write" ON registre_entries;
CREATE POLICY "reg_entries_write" ON registre_entries
  FOR ALL USING (get_user_role() IN ('admin','inspector'));


-- ╔══════════════════════════════════════════════════════════╗

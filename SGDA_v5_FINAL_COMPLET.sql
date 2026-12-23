-- ============================================================
-- SGDA V5 — Schéma & politiques RLS (source MODULAIRE)
-- Source de vérité : supabase/sql/*.sql (18 parties ordonnées, < 30 Ko)
-- Agrégat généré : SGDA_v5_FINAL_COMPLET.sql (npm run sql:build)
--
-- Historique conservé :
-- Généré le 2026-05-17 | Réorganisé le 2026-10-23
-- Consolidé le 2026-12-02 : réparation ciblée 2026-12-01 intégrée
-- Corrigé le 2026-12-03 : GRANT ON TABLE au lieu de ON VIEW
-- Corrigé le 2026-12-14 : policies ia_decisions / score_history alignées
-- Décomposé le 2026-12-20 : exécution Supabase en parties < 30 Ko.
--
-- USAGE (Supabase SQL Editor)
--   1. Base existante (prod) : ouvrir supabase/sql/ et exécuter les fichiers
--      dans l’ordre numérique (01, 02, …, 18). Chaque fichier est autonome et
--      idempotent (IF NOT EXISTS, DROP IF EXISTS, ON CONFLICT, WHERE NOT
--      EXISTS) : réexécutable sans risque ni perte de données.
--   2. Base neuve : le socle métier existant est requis. Clonez d’abord le
--      schéma de prod (supabase db dump --schema public), puis exécutez les
--      parties 01 → 18. La partie 01 (SECTION 0) bloque avec un message
--      clair si le socle manque.
--   3. Mise à jour : ajouter un nouveau fichier numéroté à la suite dans
--      supabase/sql/ (ex. 19_xxx.sql) ou modifier la partie concernée, puis
--      lancer `npm run sql:build` pour régénérer l’agrégat et `npm run
--      sql:check` pour vérifier la cohérence. Ne pas éditer directement
--      SGDA_v5_FINAL_COMPLET.sql (fichier généré).
--   4. Ligne de commande : psql "$DATABASE_URL" -f supabase/sql/<fichier>.
--
-- STRUCTURE (voir supabase/sql/README.md pour le détail)
--   01 socle & préambule          10 colonnes cohérence 2/2
--   02 fonctions/triggers/tables  11 évolutions métier
--   03 activation RLS             12 checklist/AMDEC/FTA
--   04-06 policies RLS 1/2/3      13 AERORISQ langage/suivi
--   07 permissions & seed admin   14 boucle apprentissage
--   08 SGS PAOE                   15 persistance serveur
--   09 colonnes cohérence 1/2     16 calibration/paramètres/carrière
--                                  17 vérifications & annexes
--                                  18 AI Gateway & Knowledge Layer
--
-- CONVENTIONS
--   - Pas de DROP TABLE, pas de DELETE massif (sauf backfills ciblés).
--   - Chaque CREATE POLICY est précédé de son DROP IF EXISTS.
--   - Les ALTER fragiles sont enveloppés en DO ... EXCEPTION WHEN OTHERS.
--   - gen_random_uuid() partout (pgcrypto natif Supabase).
--   - Les numéros de section sont conservés (références croisées dans
--     les commentaires et le code) ; seule leur place change.
--
-- SOMMAIRE DÉTAILLÉ
--   PARTIE A — SOCLE & SÉCURITÉ
--     Section 0   Pré-requis (garde bloquante)
--     Section 2   Colonnes codes_acces (auth par code)
--     Section 3   Colonnes checklist préparée (plannings)
--     Section 4   Index RLS + fonctions helper (get_user_*)
--     Section 5   Trigger auth + tables IA + colonnes
--     Section 6   Activation RLS (tables manquantes)
--     Section 7   Policies RLS complètes
--     Section 8   Permissions
--     Section 9   Seed admin
--   PARTIE B — ÉVOLUTIONS MÉTIER
--     Section 12  Évaluation SGS PAOE (Annexe 19 OACI)
--     Section 13  Colonnes de cohérence code ↔ SQL
--     Section 14  Améliorations session 2026-05-21
--     Section 15  Correctif portail exploitant
--     Section 16  Workflow instructeur (exemptions)
--     Section 17  Nettoyage fichiers orphelins
--     Section 18  Checklist templates
--     Section 19  AMDEC
--     Section 20  FTA
--     Section 21  IA langage clair & entraînement
--     Section 22  Inspecteur virtuel (suivi ML)
--     Section 23  Demandes d’accès (portail public)
--     Section 24  Boucle d’apprentissage AERORISQ
--     Section 25  Persistance serveur des exemptions
--     Section 26  Persistance enquêtes + réponses
--     Section 27  Nature des templates
--     Section 28  Mémoire checklist partagée
--     Section 29  Feedback inspecteur & calibration des modèles
--     Section 30  Paramètres système & préférences d'affichage
--     Section 31  Modules par utilisateur
--     Section 32  Parcours de carrière des inspecteurs (nomination)
--     Section 33  Domaines d'inspection des inspecteurs (normalisation)
--     Section 34  AI Gateway souverain (journal de traçabilité)
--     Section 35  Knowledge Layer : embeddings RAG + versions documentaires
--   PARTIE C — VÉRIFICATIONS
--     Section 10  Vérifications post-exécution
--   ANNEXES — OPÉRATIONS MANUELLES
--     Section 1   Réparation auth_id / doublons ghost
--     Section 11  Note auth.ts (loginWithCode)
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE A — SOCLE & SÉCURITÉ                             ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================
-- SECTION 0 — PRÉREQUIS (vérification bloquante, message clair)
-- Ce fichier complète un socle existant : il suppose les tables métier de base
-- (créées à l'origine via le dashboard). Sur une base neuve, clonez
-- d'abord le schéma de prod (supabase db dump --schema public),
-- puis exécutez ce fichier. Sans les tables, on s'arrête ici avec
-- une erreur explicite au lieu d'un obscur « relation does not exist ».
-- ============================================================

DO $$ DECLARE
  t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'utilisateurs','aerodromes','inspecteurs','competences','formations',
    'plannings','surveillances','ecarts','evenements_securite','checklist_items',
    'certifications','homologations','profils_risque','notifications','codes_acces',
    'messages','dossiers','api_keys','registre_entries','exemptions'
  ]) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      RAISE EXCEPTION 'SGDA - table socle manquante : % (clonez le schéma de prod avant ce fichier)', t;
    END IF;
  END LOOP;
END $$;

-- ============================================================
-- SECTION 2 — COLONNES MANQUANTES (auth.ts les utilise)
-- codes_acces : ajout des colonnes personnalisation noms
-- ============================================================

DO $$ BEGIN
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS dg_prenom      text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS dg_nom         text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS focal_prenom   text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS focal_nom      text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS staff_prenom   text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS staff_nom      text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS telephone      text;
  ALTER TABLE codes_acces ADD COLUMN IF NOT EXISTS email          text;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================
-- SECTION 3 — COLONNES CHECKLIST PRÉPARÉE SUR PLANNINGS
-- Permet de sauvegarder les 3 types de checklists AVANT exécution
-- Transférées à la surveillance lors du passage en 'en_cours'
-- ============================================================

DO $$ BEGIN
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS checklist_hierarchy    JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS checklist_pac          JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS checklist_suivi_ecarts JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS delegations            JSONB DEFAULT '{}'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS briefing_fiche         JSONB;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

COMMENT ON COLUMN plannings.checklist_hierarchy    IS 'Checklist hiérarchique pré-remplie (Standard). Transférée à la surveillance lors de l''exécution.';
COMMENT ON COLUMN plannings.checklist_pac          IS 'Checklist PAC pré-remplie. Transférée à la surveillance lors de l''exécution.';
COMMENT ON COLUMN plannings.checklist_suivi_ecarts IS 'Checklist suivi écarts pré-remplie. Transférée à la surveillance lors de l''exécution.';
COMMENT ON COLUMN plannings.delegations            IS 'Délégations préparatoires { domaine_code → inspecteur_id }. Définies lors de la préparation, utilisées par la checklist.';
COMMENT ON COLUMN plannings.briefing_fiche         IS 'Fiche de briefing pré-mission générée par IA (module Planning / preparation-checklist).';

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/02_fonctions_triggers_tables_ia.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 02/18 : Fonctions, triggers et tables IA (sections 4, 5)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 4.A — INDEX DE PERFORMANCE RLS
-- Les fonctions helper interrogent utilisateurs à chaque ligne
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_utilisateurs_auth_role
  ON utilisateurs(auth_id, role, aerodrome_id, id)
  WHERE deleted_at IS NULL;

-- ============================================================
-- SECTION 4.B — FONCTIONS HELPER RLS (inchangées, rappel)
-- SECURITY DEFINER → bypass RLS → pas de récursion infinie
-- ============================================================

CREATE OR REPLACE FUNCTION get_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT "role"
  FROM utilisateurs
  WHERE auth_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION get_user_aerodrome_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT aerodrome_id
  FROM utilisateurs
  WHERE auth_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION get_user_internal_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT id
  FROM utilisateurs
  WHERE auth_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;
$$;

-- ============================================================
-- SECTION 5 — TRIGGER CORRIGÉ (cause racine #1)
-- Comportement : upsert par EMAIL (ON CONFLICT email) pour lier
-- le auth_id. Le pattern UPDATE + INSERT IF NOT FOUND échouait
-- quand l'email existait déjà AVEC un auth_id (l'UPDATE ne
-- matchait rien → INSERT → violation UNIQUE(email) → l'exception
-- annulait l'INSERT dans auth.users → "Database error creating
-- new user").
-- ============================================================

DROP FUNCTION IF EXISTS handle_new_user() CASCADE;

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(new.raw_user_meta_data->>'role', 'guest');

  INSERT INTO public.utilisateurs (
    auth_id, email, identifiant, nom, prenom, "role", "statut", force_pwd_change
  )
  VALUES (
    new.id, new.email, split_part(new.email, '@', 1),
    COALESCE(new.raw_user_meta_data->>'nom', ''),
    COALESCE(new.raw_user_meta_data->>'prenom', ''),
    v_role, 'actif', true
  )
  ON CONFLICT (email) DO UPDATE SET
    auth_id         = EXCLUDED.auth_id,
    identifiant     = EXCLUDED.identifiant,
    nom             = EXCLUDED.nom,
    prenom          = EXCLUDED.prenom,
    "role"          = EXCLUDED."role",
    force_pwd_change = EXCLUDED.force_pwd_change;

  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ============================================================
-- SECTION 5.B — TABLE SUGGESTION FEEDBACKS (APPRENTISSAGE IA)
-- Trace les feedbacks sur les suggestions IA pour améliorer
-- les seuils et prédictions par aérodrome
-- ============================================================

CREATE TABLE IF NOT EXISTS suggestion_feedbacks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  suggestion_type TEXT NOT NULL,
  mission_type_suggeree TEXT NOT NULL,
  mission_type_effectif TEXT,
  etait_pertinent BOOLEAN NOT NULL DEFAULT true,
  raison_inexactitude TEXT,
  contexte_json   JSONB,
  ecart_ids       UUID[],
  date_suggestion TIMESTAMPTZ NOT NULL DEFAULT now(),
  date_feedback   TIMESTAMPTZ DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suggestion_fb_aerodrome ON suggestion_feedbacks(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_suggestion_fb_type ON suggestion_feedbacks(suggestion_type);
CREATE INDEX IF NOT EXISTS idx_suggestion_fb_pertinent ON suggestion_feedbacks(aerodrome_id, etait_pertinent);

-- ============================================================
-- SECTION 5.C.1 — TABLE ML MODEL WEIGHTS (PERSISTANCE CÔTÉ SERVEUR)
-- Stocke les poids du modèle ML pour synchronisation multi-postes
-- Le localStorage reste la source principale, cette table permet
-- la persistance cloud et le partage entre inspecteurs
-- ============================================================

CREATE TABLE IF NOT EXISTS ml_model_weights (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL DEFAULT 1,
  weights         JSONB NOT NULL DEFAULT '{}'::jsonb,
  biases          JSONB NOT NULL DEFAULT '{}'::jsonb,
  learning_rate   FLOAT NOT NULL DEFAULT 0.05,
  total_feedbacks INTEGER NOT NULL DEFAULT 0,
  accuracy_history FLOAT[] DEFAULT ARRAY[]::float[],
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_ml_weights_aerodrome ON ml_model_weights(aerodrome_id);

-- ============================================================
-- SECTION 5.C.2 — API KEYS (gestion dynamique des clés via UI admin)
-- ============================================================

CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service TEXT NOT NULL,
  key_value TEXT NOT NULL,
  label TEXT,
  is_active BOOLEAN DEFAULT true,
  fallback_order INTEGER DEFAULT 0,
  last_tested_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_service ON api_keys (service, fallback_order);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "api_keys_admin" ON api_keys;
CREATE POLICY "api_keys_admin" ON api_keys
  FOR ALL USING (get_user_role() = 'admin');

-- ============================================================
-- TABLE self_assessments — auto-évaluation exploitants
-- ============================================================
CREATE TABLE IF NOT EXISTS self_assessments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES utilisateurs(id) ON DELETE CASCADE,
  aerodrome_id UUID REFERENCES aerodromes(id) ON DELETE SET NULL,
  reponses JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE self_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "self_assessments_owner" ON self_assessments;
-- 2026-10-08 — l'id applicatif (utilisateurs.id) n'est JAMAIS égal à auth.uid()
-- (mapping via utilisateurs.auth_id) : l'ancienne condition ne matchait donc
-- jamais et rendait la table illisible/inscriptible. Aligné sur notifications.
-- (À appliquer dans Supabase.)
CREATE POLICY "self_assessments_owner" ON self_assessments
  FOR ALL USING (user_id = get_user_internal_id());

-- ============================================================
-- SECTION 5.D — COLONNES HIÉRARCHIE ANACIM
-- poste : fonction hiérarchique (inspecteur, chef_ssa, chef_sna, chef_dnsa)
-- superieur_id : lien vers le supérieur direct
-- ============================================================

DO $$ BEGIN
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS poste             text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS superieur_id      text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS type_inspecteur   text;
  ALTER TABLE inspecteurs  ADD COLUMN IF NOT EXISTS poste             text;
  ALTER TABLE inspecteurs  ADD COLUMN IF NOT EXISTS superieur_id      text;
  ALTER TABLE dossiers     ADD COLUMN IF NOT EXISTS extensions        jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers     ADD COLUMN IF NOT EXISTS date_limite_initiale timestamptz;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================
-- SECTION 5.E — COLONNES MESSAGES MANQUANTES
-- cc_id : destinataires en copie (JSONB pour compatibilité multi)
-- archived_by : utilisateurs ayant archivé le message
-- ============================================================

DO $$ BEGIN
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS cc_id        JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE messages ADD COLUMN IF NOT EXISTS archived_by  JSONB DEFAULT '[]'::jsonb;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/03_rls_activation.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 03/18 : Activation RLS des tables (section 6)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 6 — ACTIVATION RLS (tables manquantes)
-- ============================================================

ALTER TABLE conversations                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_participants     ENABLE ROW LEVEL SECURITY;
ALTER TABLE planning_equipe               ENABLE ROW LEVEL SECURITY;
ALTER TABLE surveillance_equipe           ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspecteur_formations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_domaines            ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_sous_domaines       ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_sous_sous_domaines  ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquete_aerodromes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE reponses_enquete              ENABLE ROW LEVEL SECURITY;
ALTER TABLE alertes_securite              ENABLE ROW LEVEL SECURITY;
ALTER TABLE alertes_proactives            ENABLE ROW LEVEL SECURITY;
ALTER TABLE scores_historique             ENABLE ROW LEVEL SECURITY;
ALTER TABLE presence_entries              ENABLE ROW LEVEL SECURITY;
ALTER TABLE change_points                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_outcomes               ENABLE ROW LEVEL SECURITY;
ALTER TABLE prediction_history            ENABLE ROW LEVEL SECURITY;
ALTER TABLE risk_index_feedbacks          ENABLE ROW LEVEL SECURITY;
ALTER TABLE mesures_attenuation           ENABLE ROW LEVEL SECURITY;
ALTER TABLE homologation_exemptions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE certification_exemptions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE kit_documents                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulation_analyses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE formation_suggestions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE historique_ecarts             ENABLE ROW LEVEL SECURITY;
ALTER TABLE evenement_ecarts              ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecarts_redaction              ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_performance             ENABLE ROW LEVEL SECURITY;
ALTER TABLE pac_learning_feedbacks        ENABLE ROW LEVEL SECURITY;
ALTER TABLE preuve_learning_feedbacks     ENABLE ROW LEVEL SECURITY;

-- Tables déjà activées dans le schéma original (rappel idempotent)
ALTER TABLE utilisateurs                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE aerodromes                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspecteurs                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE competences                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE formations                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE formation_participants        ENABLE ROW LEVEL SECURITY;
ALTER TABLE plannings                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE surveillances                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecarts                        ENABLE ROW LEVEL SECURITY;
ALTER TABLE evenements_securite           ENABLE ROW LEVEL SECURITY;
ALTER TABLE checklist_items               ENABLE ROW LEVEL SECURITY;
ALTER TABLE certifications                ENABLE ROW LEVEL SECURITY;
ALTER TABLE homologations                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE exemptions                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquetes                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE dossiers                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE codes_acces                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE registre_entries              ENABLE ROW LEVEL SECURITY;
ALTER TABLE profils_risque                ENABLE ROW LEVEL SECURITY;
ALTER TABLE signatures                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE prefill_aerodrome_feedbacks   ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecarts_oaci_feedbacks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE suggestion_feedbacks          ENABLE ROW LEVEL SECURITY;
ALTER TABLE ml_model_weights              ENABLE ROW LEVEL SECURITY;

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/04_rls_policies_1.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 04/18 : Policies RLS 1/3 (sections 7.1 ? 7.13)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 7 — POLICIES RLS COMPLÈTES
-- Convention : DROP + CREATE (idempotent)
-- Rôles : admin | inspector | dg_anacim | dg_operator
--         focal_operator | staff_operator | guest
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.1  UTILISATEURS                                       ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "utilisateurs_select" ON utilisateurs;
CREATE POLICY "utilisateurs_select" ON utilisateurs
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
  );
-- Tout utilisateur authentifié voit tous les users actifs
-- (nécessaire pour messagerie, affichage des équipes)

DROP POLICY IF EXISTS "utilisateurs_insert" ON utilisateurs;
CREATE POLICY "utilisateurs_insert" ON utilisateurs
  FOR INSERT WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "utilisateurs_update" ON utilisateurs;
CREATE POLICY "utilisateurs_update" ON utilisateurs
  FOR UPDATE USING (
    get_user_role() = 'admin'
    OR auth_id = auth.uid()   -- chacun peut modifier son propre profil
  );

DROP POLICY IF EXISTS "utilisateurs_delete" ON utilisateurs;
CREATE POLICY "utilisateurs_delete" ON utilisateurs
  FOR DELETE USING (get_user_role() = 'admin');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.2  AÉRODROMES                                         ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "aerodromes_select"  ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_write"   ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_insert"  ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_update"  ON aerodromes;
DROP POLICY IF EXISTS "aerodromes_delete"  ON aerodromes;

CREATE POLICY "aerodromes_select" ON aerodromes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','guest')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND id = get_user_aerodrome_id())
    )
  );

CREATE POLICY "aerodromes_insert" ON aerodromes
  FOR INSERT WITH CHECK (
    get_user_role() IN ('admin','inspector')
  );

CREATE POLICY "aerodromes_update" ON aerodromes
  FOR UPDATE USING (
    get_user_role() IN ('admin','inspector')
  );

CREATE POLICY "aerodromes_delete" ON aerodromes
  FOR DELETE USING (
    get_user_role() = 'admin'
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.3  INSPECTEURS                                        ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "inspecteurs_select" ON inspecteurs;
CREATE POLICY "inspecteurs_select" ON inspecteurs
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS "inspecteurs_write" ON inspecteurs;
CREATE POLICY "inspecteurs_write" ON inspecteurs
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.4  COMPÉTENCES                                        ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "competences_select" ON competences;
CREATE POLICY "competences_select" ON competences
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "competences_write" ON competences;
CREATE POLICY "competences_write" ON competences
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.5  FORMATIONS                                         ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "formations_select" ON formations;
CREATE POLICY "formations_select" ON formations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS "formations_write" ON formations;
CREATE POLICY "formations_write" ON formations
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Formation participants
DROP POLICY IF EXISTS "formation_participants_select" ON formation_participants;
CREATE POLICY "formation_participants_select" ON formation_participants
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "formation_participants_write" ON formation_participants;
CREATE POLICY "formation_participants_write" ON formation_participants
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Inspecteur formations (table jonction)
DROP POLICY IF EXISTS "inspecteur_formations_select" ON inspecteur_formations;
CREATE POLICY "inspecteur_formations_select" ON inspecteur_formations
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "inspecteur_formations_write" ON inspecteur_formations;
CREATE POLICY "inspecteur_formations_write" ON inspecteur_formations
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.6  KIT DOCUMENTS                                      ║
-- ╚══════════════════════════════════════════════════════════╝

-- Colonnes manquantes (idempotent)
ALTER TABLE kit_documents
  ADD COLUMN IF NOT EXISTS format                  text,
  ADD COLUMN IF NOT EXISTS domaines                jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS fichier_nom             text,
  ADD COLUMN IF NOT EXISTS fichier_taille          bigint default 0,
  ADD COLUMN IF NOT EXISTS mots_cles               jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS resume                  text,
  ADD COLUMN IF NOT EXISTS accessible_exploitant   boolean default false,
  ADD COLUMN IF NOT EXISTS telechargements         integer default 0,
  ADD COLUMN IF NOT EXISTS reference_base          text,
  ADD COLUMN IF NOT EXISTS extraits                jsonb,
  ADD COLUMN IF NOT EXISTS ia_analyse_at           timestamptz,
  ADD COLUMN IF NOT EXISTS ia_impact               text,
  ADD COLUMN IF NOT EXISTS shared_aerodrome_ids    jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS partage_exploitant      jsonb default '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS contenu_complet          text,
  ADD COLUMN IF NOT EXISTS texte_extrait_le         timestamptz,
  ADD COLUMN IF NOT EXISTS items_generes            jsonb,
  ADD COLUMN IF NOT EXISTS items_generes_le         timestamptz,
  ADD COLUMN IF NOT EXISTS items_generes_version    text,
  ADD COLUMN IF NOT EXISTS texte_extrait_version    text,
  ADD COLUMN IF NOT EXISTS created_by               uuid;

DROP POLICY IF EXISTS "kit_docs_select" ON kit_documents;
CREATE POLICY "kit_docs_select" ON kit_documents
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (
        accessible_exploitant = true
        AND get_user_role() IN ('focal_operator','staff_operator','guest','dg_operator')
        AND (
          shared_aerodrome_ids IS NULL
          OR jsonb_array_length(COALESCE(shared_aerodrome_ids, '[]'::jsonb)) = 0
          OR shared_aerodrome_ids ? get_user_aerodrome_id()::text
        )
      )
    )
  );

DROP POLICY IF EXISTS "kit_docs_write" ON kit_documents;
CREATE POLICY "kit_docs_write" ON kit_documents
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Analyses réglementaires
DROP POLICY IF EXISTS "regulation_analyses_select" ON regulation_analyses;
CREATE POLICY "regulation_analyses_select" ON regulation_analyses
  FOR SELECT USING (
    get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
  );

DROP POLICY IF EXISTS "regulation_analyses_write" ON regulation_analyses;
CREATE POLICY "regulation_analyses_write" ON regulation_analyses
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Suggestions de formations
DROP POLICY IF EXISTS "formation_suggestions_select" ON formation_suggestions;
CREATE POLICY "formation_suggestions_select" ON formation_suggestions
  FOR SELECT USING (
    get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
  );

DROP POLICY IF EXISTS "formation_suggestions_write" ON formation_suggestions;
CREATE POLICY "formation_suggestions_write" ON formation_suggestions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.7  PLANNINGS (était VIDE → lock-out total)            ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "plannings_select" ON plannings;
CREATE POLICY "plannings_select" ON plannings
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "plannings_write" ON plannings;
CREATE POLICY "plannings_write" ON plannings
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Planning équipe (table jonction)
DROP POLICY IF EXISTS "planning_equipe_select" ON planning_equipe;
CREATE POLICY "planning_equipe_select" ON planning_equipe
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "planning_equipe_write" ON planning_equipe;
CREATE POLICY "planning_equipe_write" ON planning_equipe
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.8  SURVEILLANCES                                      ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "surveillances_select" ON surveillances;
CREATE POLICY "surveillances_select" ON surveillances
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "surveillances_write" ON surveillances;
CREATE POLICY "surveillances_write" ON surveillances
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Surveillance équipe (table jonction)
DROP POLICY IF EXISTS "surv_equipe_select" ON surveillance_equipe;
CREATE POLICY "surv_equipe_select" ON surveillance_equipe
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR utilisateur_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "surv_equipe_write" ON surveillance_equipe;
CREATE POLICY "surv_equipe_write" ON surveillance_equipe
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.9  CERTIFICATIONS & HOMOLOGATIONS                     ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "certs_select" ON certifications;
CREATE POLICY "certs_select" ON certifications
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','guest')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "certs_write" ON certifications;
CREATE POLICY "certs_write" ON certifications
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "homolo_select" ON homologations;
CREATE POLICY "homolo_select" ON homologations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "homolo_write" ON homologations;
CREATE POLICY "homolo_write" ON homologations
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.10 EXEMPTIONS (était VIDE → lock-out total)           ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "exemptions_select" ON exemptions;
CREATE POLICY "exemptions_select" ON exemptions
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "exemptions_write" ON exemptions;
CREATE POLICY "exemptions_write" ON exemptions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Certification exemptions (jonction)
DROP POLICY IF EXISTS "cert_exemptions_select" ON certification_exemptions;
CREATE POLICY "cert_exemptions_select" ON certification_exemptions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "cert_exemptions_write" ON certification_exemptions;
CREATE POLICY "cert_exemptions_write" ON certification_exemptions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Homologation exemptions (jonction)
DROP POLICY IF EXISTS "homolo_exemptions_select" ON homologation_exemptions;
CREATE POLICY "homolo_exemptions_select" ON homologation_exemptions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "homolo_exemptions_write" ON homologation_exemptions;
CREATE POLICY "homolo_exemptions_write" ON homologation_exemptions
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Mesures d'atténuation
DROP POLICY IF EXISTS "mesures_select" ON mesures_attenuation;
CREATE POLICY "mesures_select" ON mesures_attenuation
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "mesures_write" ON mesures_attenuation;
CREATE POLICY "mesures_write" ON mesures_attenuation
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.11 ÉVÉNEMENTS SÉCURITÉ                                ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "evts_select" ON evenements_securite;
CREATE POLICY "evts_select" ON evenements_securite
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (get_user_role() IN ('focal_operator','staff_operator')
          AND aerodrome_id = get_user_aerodrome_id())
    )
  );

DROP POLICY IF EXISTS "evts_write" ON evenements_securite;
CREATE POLICY "evts_write" ON evenements_securite
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.12 ÉCARTS                                             ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "ecarts_select" ON ecarts;
CREATE POLICY "ecarts_select" ON ecarts
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR (
        get_user_role() IN ('focal_operator','staff_operator')
        AND (
          -- Correspondance directe sur aerodrome_id (cas normal)
          aerodrome_id = get_user_aerodrome_id()
          -- Fallback : l'écart est lié à une surveillance de cet aérodrome
          -- (couvre les cas où aerodrome_id n'est pas renseigné directement)
          OR surveillance_id IN (
            SELECT id FROM surveillances
            WHERE aerodrome_id = get_user_aerodrome_id()
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "ecarts_write" ON ecarts;
CREATE POLICY "ecarts_write" ON ecarts
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND (
        aerodrome_id = get_user_aerodrome_id()
        OR surveillance_id IN (
          SELECT id FROM surveillances
          WHERE aerodrome_id = get_user_aerodrome_id()
        )
      )
    )
  );

-- 2026-10-08 — Contraintes CHECK statut alignées sur les unions du code
-- (type Ecart.statut / EvenementSecurite.statut) : la prod rejetait
-- 'en_attente_validation_chef' (évaluation PAC) et rejettera les autres
-- statuts du cycle (preuves_*, attente_operateur, ...). À appliquer dans
-- Supabase. Vérification préalable (doit retourner 0 ligne) :
--   SELECT statut, COUNT(*) FROM ecarts GROUP BY statut;
--   SELECT statut, COUNT(*) FROM evenements_securite GROUP BY statut;
ALTER TABLE ecarts DROP CONSTRAINT IF EXISTS ecarts_statut_check;
ALTER TABLE ecarts ADD CONSTRAINT ecarts_statut_check CHECK (statut IN (
  'ouvert','pac_attendu','pac_soumis','pac_refuse','pac_accepte',
  'preuves_soumises','preuves_evaluees','en_retard','cloture',
  'en_attente_validation_chef'
));
ALTER TABLE evenements_securite DROP CONSTRAINT IF EXISTS evenements_securite_statut_check;
ALTER TABLE evenements_securite ADD CONSTRAINT evenements_securite_statut_check CHECK (statut IN (
  'recu','assigne','accepte','refuse','attente_operateur','en_cours',
  'analyse','ecart_cree','rapport_redige','soumis_validation','retourne','cloture'
));

-- Événement-Écart (jonction)
DROP POLICY IF EXISTS "evenement_ecarts_select" ON evenement_ecarts;
CREATE POLICY "evenement_ecarts_select" ON evenement_ecarts
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "evenement_ecarts_write" ON evenement_ecarts;
CREATE POLICY "evenement_ecarts_write" ON evenement_ecarts
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Historique écarts
-- Table longtemps absente du schéma de référence (drift : elle existait en base
-- sans être documentée), d'où un CHECK `type` désaligné du code : les valeurs
-- 'validation_chef', 'ajustement_delais' et 'reconciliation' étaient rejetées
-- (400) et TOUT le lot d'historique d'un écart était perdu silencieusement.
CREATE TABLE IF NOT EXISTS historique_ecarts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ecart_id     uuid REFERENCES ecarts(id) ON DELETE CASCADE,
  type         text NOT NULL,
  date         timestamptz NOT NULL DEFAULT now(),
  acteur       text NOT NULL DEFAULT '',
  role_acteur  text NOT NULL DEFAULT '',
  description  text NOT NULL DEFAULT '',
  details      jsonb,
  fichiers     jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- Aligne le CHECK sur l'union TypeScript (HistoriqueEcart.type) — 12 valeurs.
ALTER TABLE historique_ecarts DROP CONSTRAINT IF EXISTS historique_ecarts_type_check;
ALTER TABLE historique_ecarts ADD CONSTRAINT historique_ecarts_type_check CHECK (type IN (
  'creation','notification','soumission_pac','evaluation_pac','validation_chef',
  'soumission_preuves','validation_preuves','cloture','reconciliation','rappel',
  'retard','ajustement_delais'
));

CREATE INDEX IF NOT EXISTS idx_hist_ecarts_ecart ON historique_ecarts(ecart_id, date);

DROP POLICY IF EXISTS "historique_ecarts_select" ON historique_ecarts;
CREATE POLICY "historique_ecarts_select" ON historique_ecarts
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "historique_ecarts_insert" ON historique_ecarts;
CREATE POLICY "historique_ecarts_insert" ON historique_ecarts
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "historique_ecarts_delete" ON historique_ecarts;
CREATE POLICY "historique_ecarts_delete" ON historique_ecarts
  FOR DELETE USING (get_user_role() = 'admin');

-- Écarts rédaction
DROP POLICY IF EXISTS "ecarts_redaction_select" ON ecarts_redaction;
CREATE POLICY "ecarts_redaction_select" ON ecarts_redaction
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "ecarts_redaction_write" ON ecarts_redaction;
CREATE POLICY "ecarts_redaction_write" ON ecarts_redaction
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.13 CHECKLIST                                          ║
-- ╚══════════════════════════════════════════════════════════╝

-- Items (déjà dans schéma, réécrit complet)
DROP POLICY IF EXISTS "checklist_items_select" ON checklist_items;
CREATE POLICY "checklist_items_select" ON checklist_items
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_items_write" ON checklist_items;
CREATE POLICY "checklist_items_write" ON checklist_items
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Hiérarchie (domaines / sous / sous-sous)
DROP POLICY IF EXISTS "checklist_domaines_select" ON checklist_domaines;
CREATE POLICY "checklist_domaines_select" ON checklist_domaines
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_domaines_write" ON checklist_domaines;
CREATE POLICY "checklist_domaines_write" ON checklist_domaines
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "checklist_sd_select" ON checklist_sous_domaines;
CREATE POLICY "checklist_sd_select" ON checklist_sous_domaines
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_sd_write" ON checklist_sous_domaines;
CREATE POLICY "checklist_sd_write" ON checklist_sous_domaines
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "checklist_ssd_select" ON checklist_sous_sous_domaines;
CREATE POLICY "checklist_ssd_select" ON checklist_sous_sous_domaines
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "checklist_ssd_write" ON checklist_sous_sous_domaines;
CREATE POLICY "checklist_ssd_write" ON checklist_sous_sous_domaines
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗

-- ============================================================
-- SOURCE: supabase/sql/05_rls_policies_2.sql
-- ============================================================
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

-- ============================================================
-- SOURCE: supabase/sql/06_rls_policies_3.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 06/18 : Policies RLS 3/3 (sections 7.17 ? 7.27)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- ║  7.17 DOSSIERS                                           ║
-- ╚══════════════════════════════════════════════════════════╝

-- Dossiers = internes ANACIM. Les inspecteurs lisent tout (même niveau
-- d'information) mais n'agissent que sur leurs dossiers ; l'admin gère
-- la création, les métadonnées et la suppression. Aucun accès exploitant.
DROP POLICY IF EXISTS "dossiers_write" ON dossiers;
DROP POLICY IF EXISTS "dossiers_select" ON dossiers;
CREATE POLICY "dossiers_select" ON dossiers
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND get_user_role() IN ('admin','inspector')
  );

DROP POLICY IF EXISTS "dossiers_insert" ON dossiers;
CREATE POLICY "dossiers_insert" ON dossiers
  FOR INSERT WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "dossiers_update" ON dossiers;
CREATE POLICY "dossiers_update" ON dossiers
  FOR UPDATE
  USING (
    get_user_role() = 'admin'
    OR (
      get_user_role() = 'inspector'
      AND (
        inspecteur_id = get_user_internal_id()
        OR COALESCE(assignments, '[]'::jsonb) @> jsonb_build_array(
          jsonb_build_object('inspecteur_id', get_user_internal_id()::text)
        )
      )
    )
  )
  WITH CHECK (
    get_user_role() = 'admin'
    OR (
      get_user_role() = 'inspector'
      AND (
        inspecteur_id = get_user_internal_id()
        OR COALESCE(assignments, '[]'::jsonb) @> jsonb_build_array(
          jsonb_build_object('inspecteur_id', get_user_internal_id()::text)
        )
      )
    )
  );

DROP POLICY IF EXISTS "dossiers_delete" ON dossiers;
CREATE POLICY "dossiers_delete" ON dossiers
  FOR DELETE USING (get_user_role() = 'admin');

-- Un inspecteur assigné ne peut modifier que sa propre ligne d'assignation
-- et les artefacts de traitement (progression, checklist, analyses, historique,
-- extensions). Les métadonnées restent réservées à l'admin.
CREATE OR REPLACE FUNCTION protect_dossier_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id text := get_user_internal_id()::text;
  v_old_assignment jsonb;
  v_new_assignment jsonb;
BEGIN
  IF auth.uid() IS NULL OR get_user_role() = 'admin' THEN
    RETURN NEW;
  END IF;

  IF NEW.titre             IS DISTINCT FROM OLD.titre
     OR NEW.reference         IS DISTINCT FROM OLD.reference
     OR NEW.categorie         IS DISTINCT FROM OLD.categorie
     OR NEW.aerodrome_id      IS DISTINCT FROM OLD.aerodrome_id
     OR NEW.demandeur         IS DISTINCT FROM OLD.demandeur
     OR NEW.service_assigne   IS DISTINCT FROM OLD.service_assigne
     OR NEW.inspecteur_id     IS DISTINCT FROM OLD.inspecteur_id
     OR NEW.instructions      IS DISTINCT FROM OLD.instructions
     OR NEW.date_instruction  IS DISTINCT FROM OLD.date_instruction
     OR NEW.date_limite       IS DISTINCT FROM OLD.date_limite
     OR NEW.urgence           IS DISTINCT FROM OLD.urgence
     OR NEW.fichiers          IS DISTINCT FROM OLD.fichiers
     OR NEW.preuve_traitement IS DISTINCT FROM OLD.preuve_traitement
     OR NEW.archived_at       IS DISTINCT FROM OLD.archived_at
     OR NEW.created_by        IS DISTINCT FROM OLD.created_by
     OR NEW.created_at        IS DISTINCT FROM OLD.created_at
     OR NEW.formulaires       IS DISTINCT FROM OLD.formulaires
  THEN
    RAISE EXCEPTION 'Seul un administrateur peut modifier les métadonnées d''un dossier';
  END IF;

  -- Le statut peut évoluer côté inspecteur uniquement vers « en_cours »
  -- (accusé de réception / démarrage du traitement). Les autres transitions
  -- (terminé, archivé, retour) restent réservées à l'administrateur.
  IF NEW.statut IS DISTINCT FROM OLD.statut
     AND NOT (NEW.statut = 'en_cours' AND OLD.statut IN ('en_attente', 'en_cours'))
  THEN
    RAISE EXCEPTION 'Seul un administrateur peut modifier le statut d''un dossier';
  END IF;

  IF COALESCE(NEW.assignments, '[]'::jsonb) IS DISTINCT FROM COALESCE(OLD.assignments, '[]'::jsonb) THEN
    IF jsonb_array_length(COALESCE(NEW.assignments, '[]'::jsonb)) <> jsonb_array_length(COALESCE(OLD.assignments, '[]'::jsonb)) THEN
      RAISE EXCEPTION 'Seul un administrateur peut ajouter ou retirer une assignation';
    END IF;

    FOR v_old_assignment IN
      SELECT value FROM jsonb_array_elements(COALESCE(OLD.assignments, '[]'::jsonb))
    LOOP
      SELECT value INTO v_new_assignment
      FROM jsonb_array_elements(COALESCE(NEW.assignments, '[]'::jsonb))
      WHERE COALESCE(value->>'id', '') = COALESCE(v_old_assignment->>'id', '')
        AND COALESCE(value->>'inspecteur_id', '') = COALESCE(v_old_assignment->>'inspecteur_id', '')
      LIMIT 1;

      IF (v_new_assignment IS NULL OR v_new_assignment IS DISTINCT FROM v_old_assignment)
         AND COALESCE(v_old_assignment->>'inspecteur_id', '') <> COALESCE(v_user_id, '')
      THEN
        RAISE EXCEPTION 'Un inspecteur ne peut modifier que sa propre assignation';
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_dossier_metadata ON dossiers;
CREATE TRIGGER trg_protect_dossier_metadata
  BEFORE UPDATE ON dossiers
  FOR EACH ROW EXECUTE FUNCTION protect_dossier_metadata();

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.18 PROFILS RISQUE & SCORES                            ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "profils_select" ON profils_risque;
CREATE POLICY "profils_select" ON profils_risque
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "profils_write" ON profils_risque;
CREATE POLICY "profils_write" ON profils_risque
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Scores historiques
DROP POLICY IF EXISTS "scores_hist_select" ON scores_historique;
CREATE POLICY "scores_hist_select" ON scores_historique
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "scores_hist_write" ON scores_historique;
CREATE POLICY "scores_hist_write" ON scores_historique
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Risk index feedbacks
DROP POLICY IF EXISTS "risk_feedbacks_select" ON risk_index_feedbacks;
CREATE POLICY "risk_feedbacks_select" ON risk_index_feedbacks
  FOR SELECT USING (
    get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
  );

DROP POLICY IF EXISTS "risk_feedbacks_insert" ON risk_index_feedbacks;
CREATE POLICY "risk_feedbacks_insert" ON risk_index_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

-- Prédictions
DROP POLICY IF EXISTS "prediction_hist_select" ON prediction_history;
CREATE POLICY "prediction_hist_select" ON prediction_history
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "prediction_hist_write" ON prediction_history;
CREATE POLICY "prediction_hist_write" ON prediction_history
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Action outcomes
DROP POLICY IF EXISTS "action_outcomes_select" ON action_outcomes;
CREATE POLICY "action_outcomes_select" ON action_outcomes
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "action_outcomes_write" ON action_outcomes;
CREATE POLICY "action_outcomes_write" ON action_outcomes
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Change points
DROP POLICY IF EXISTS "change_points_select" ON change_points;
CREATE POLICY "change_points_select" ON change_points
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "change_points_write" ON change_points;
CREATE POLICY "change_points_write" ON change_points
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Alertes proactives
DROP POLICY IF EXISTS "alertes_pro_select" ON alertes_proactives;
CREATE POLICY "alertes_pro_select" ON alertes_proactives
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "alertes_pro_write" ON alertes_proactives;
CREATE POLICY "alertes_pro_write" ON alertes_proactives
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.19 DÉLÉGATIONS & ALERTES SÉCURITÉ                     ║
-- ╚══════════════════════════════════════════════════════════╝

-- Table delegations : était référencée par les policies RLS et la
-- synchro offline (/api/sync) mais n'était créée nulle part.
-- Idempotente : safe à ré-exécuter.
CREATE TABLE IF NOT EXISTS delegations (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Références métier
  surveillance_id       UUID REFERENCES surveillances(id) ON DELETE CASCADE,
  aerodrome_id          UUID REFERENCES aerodromes(id)   ON DELETE CASCADE,
  chef_id               UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  assigne_a             UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  assigne_par           UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,

  -- Domaine réglementaire délégué (SGS, PHY, OLS, RA…)
  domaine               TEXT NOT NULL,
  domaine_nom           TEXT,
  type_surveillance     TEXT,

  -- Suivi
  items_ids             JSONB NOT NULL DEFAULT '[]'::jsonb,
  items_count           INTEGER,
  progression           INTEGER NOT NULL DEFAULT 0,
  statut                TEXT NOT NULL DEFAULT 'assigne' CHECK (statut IN (
    'assigne','checklist_en_cours','checklist_signee',
    'ecarts_en_cours','ecarts_signes','transmis_chef',
    'en_cours','termine','bloque'
  )),

  -- Signatures
  checklist_signature_url TEXT,
  checklist_signe_le      TIMESTAMPTZ,
  ecarts_signature_url    TEXT,
  ecarts_signes_le        TIMESTAMPTZ,
  transmis_le             TIMESTAMPTZ,

  -- Horodatages d'activité
  assigne_le              TIMESTAMPTZ,
  derniere_activite       TIMESTAMPTZ,
  derniere_sync           TIMESTAMPTZ
);

-- Index pour les requêtes courantes (getDelegationsBySurveillance, par inspecteur, par domaine)
CREATE INDEX IF NOT EXISTS idx_delegations_surveillance ON delegations(surveillance_id);
CREATE INDEX IF NOT EXISTS idx_delegations_assigne_a     ON delegations(assigne_a);
CREATE INDEX IF NOT EXISTS idx_delegations_domaine       ON delegations(domaine);

-- Robustesse (erreurs 42703 / PGRST204 constatées en phase de test) :
-- sur les bases créées avant la version complète, `delegations` n'a que
-- id/surveillance_id/aerodrome_id/chef_id/domaine/assigne_a/assigne_par/
-- items_ids/progression/statut/assigne_le/derniere_activite/derniere_sync.
-- CREATE TABLE IF NOT EXISTS ne complète pas une table préexistante : on
-- ajoute les colonnes manquantes (idempotent) puis on aligne la contrainte
-- statut sur les valeurs réellement écrites par l'application.
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS created_at            TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS updated_at            TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS domaine_nom           TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS type_surveillance     TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS items_count           INTEGER;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS checklist_signature_url TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS checklist_signe_le    TIMESTAMPTZ;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS ecarts_signature_url  TEXT;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS ecarts_signes_le      TIMESTAMPTZ;
ALTER TABLE delegations ADD COLUMN IF NOT EXISTS transmis_le           TIMESTAMPTZ;

-- Aligner la contrainte statut AVANT de normaliser les valeurs : sur les
-- bases anciennes la contrainte n'autorisait pas 'assigne', donc l'UPDATE
-- ci-dessous échouait et bloquait tout le script. On supprime donc toute
-- contrainte CHECK portant sur `statut`, on normalise, puis on recrée.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.delegations'::regclass
       AND contype  = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%statut%'
  LOOP
    EXECUTE format('ALTER TABLE public.delegations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

-- Normaliser les anciennes valeurs (plus aucune contrainte ne bloque).
UPDATE delegations SET statut = 'assigne'
 WHERE statut IS NULL OR statut NOT IN (
   'assigne','checklist_en_cours','checklist_signee',
   'ecarts_en_cours','ecarts_signes','transmis_chef',
   'en_cours','termine','bloque'
 );
ALTER TABLE delegations ADD CONSTRAINT delegations_statut_check CHECK (statut IN (
  'assigne','checklist_en_cours','checklist_signee',
  'ecarts_en_cours','ecarts_signes','transmis_chef',
  'en_cours','termine','bloque'
));
ALTER TABLE delegations ALTER COLUMN statut SET DEFAULT 'assigne';

-- Trigger updated_at
CREATE OR REPLACE FUNCTION trigger_delegations_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_delegations_updated_at ON delegations;
CREATE TRIGGER trg_delegations_updated_at
  BEFORE UPDATE ON delegations
  FOR EACH ROW EXECUTE FUNCTION trigger_delegations_updated_at();

ALTER TABLE delegations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON delegations TO authenticated;

DROP POLICY IF EXISTS "delegations_select" ON delegations;
CREATE POLICY "delegations_select" ON delegations
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR chef_id   = get_user_internal_id()
      OR assigne_a = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "delegations_write" ON delegations;
CREATE POLICY "delegations_write" ON delegations
  FOR ALL USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR chef_id = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "alertes_sec_select" ON alertes_securite;
CREATE POLICY "alertes_sec_select" ON alertes_securite
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR declenchee_par = get_user_internal_id()
    )
  );

DROP POLICY IF EXISTS "alertes_sec_write" ON alertes_securite;
CREATE POLICY "alertes_sec_write" ON alertes_securite
  FOR ALL USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector')
      OR declenchee_par = get_user_internal_id()
    )
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.20 SIGNATURES, PRÉSENCES, NOTIFICATIONS               ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "signatures_select" ON signatures;
CREATE POLICY "signatures_select" ON signatures
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "signatures_insert" ON signatures;
CREATE POLICY "signatures_insert" ON signatures
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "signatures_delete" ON signatures;
CREATE POLICY "signatures_delete" ON signatures
  FOR DELETE USING (get_user_role() = 'admin');

DROP POLICY IF EXISTS "presence_select" ON presence_entries;
CREATE POLICY "presence_select" ON presence_entries
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "presence_write" ON presence_entries;
-- 2026-10-08 — les points focaux remplissent aussi les fiches de présence :
-- INSERT ouvert aux opérateurs, UPDATE/DELETE réservés admin/inspecteur.
-- (À appliquer dans Supabase. DROP préalables : CREATE POLICY n'a pas
-- d'IF NOT EXISTS, le bloc doit rester réexécutable sans erreur 42710.)
DROP POLICY IF EXISTS "presence_insert_tous" ON presence_entries;
DROP POLICY IF EXISTS "presence_update_admin" ON presence_entries;
DROP POLICY IF EXISTS "presence_delete_admin" ON presence_entries;
CREATE POLICY "presence_insert_tous" ON presence_entries
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','focal_operator','staff_operator')
  );
CREATE POLICY "presence_update_admin" ON presence_entries
  FOR UPDATE USING (get_user_role() IN ('admin','inspector'));
CREATE POLICY "presence_delete_admin" ON presence_entries
  FOR DELETE USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "notifications_select" ON notifications;
CREATE POLICY "notifications_select" ON notifications
  FOR SELECT USING (
    user_id = get_user_internal_id()
    OR get_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "notifications_update" ON notifications;
CREATE POLICY "notifications_update" ON notifications
  FOR UPDATE USING (user_id = get_user_internal_id());

DROP POLICY IF EXISTS "notifications_insert" ON notifications;
CREATE POLICY "notifications_insert" ON notifications
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND get_user_role() IN ('admin','inspector','dg_anacim','dg_operator','focal_operator','staff_operator')
  );

-- Chaque utilisateur peut supprimer ses propres notifications.
DROP POLICY IF EXISTS "notifications_delete" ON notifications;
CREATE POLICY "notifications_delete" ON notifications
  FOR DELETE USING (user_id = get_user_internal_id());

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.21 STORAGE — BUCKET DOCUMENTS                          ║
-- ╚══════════════════════════════════════════════════════════╝
-- Création idempotente du bucket (ignorée s'il existe déjà)
INSERT INTO storage.buckets (id, name, public)
SELECT 'documents', 'documents', true
WHERE NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'documents');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.22 STORAGE — POLITIQUES BUCKET DOCUMENTS               ║
-- ╚══════════════════════════════════════════════════════════╝
-- FIX : l'upload du dossier PAC (PDF) par focal_operator
--       utilise supabase.storage avec la clé anon → RLS bloquait.
--       Ces politiques sur storage.objects autorisent le upload/download.

DROP POLICY IF EXISTS "documents_select" ON storage.objects;
CREATE POLICY "documents_select" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "documents_insert" ON storage.objects;
CREATE POLICY "documents_insert" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "documents_update" ON storage.objects;
CREATE POLICY "documents_update" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

DROP POLICY IF EXISTS "documents_delete" ON storage.objects;
CREATE POLICY "documents_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'documents'
    AND auth.role() = 'authenticated'
  );

-- 2026-10-05 — Upload Kit sans session Supabase : l'app travaille le plus
-- souvent en anon (pas de session Auth ouverte) → l'INSERT échouait en
-- « row-level security policy » et les docs étaient sauvés SANS fichier
-- (illisibles pour l'IA, avec un faux « Document ajouté »).
-- Le bucket 'documents' est déjà public en lecture et la clé anon est déjà
-- dans le client : on autorise l'INSERT anonyme sur ce seul bucket.
-- (UPDATE/DELETE restent réservés aux authentifiés.)
DROP POLICY IF EXISTS "documents_insert_anon" ON storage.objects;
CREATE POLICY "documents_insert_anon" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'documents'
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.23 CODES D'ACCÈS                                      ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "codes_select" ON codes_acces;
CREATE POLICY "codes_select" ON codes_acces
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "codes_write" ON codes_acces;
CREATE POLICY "codes_write" ON codes_acces
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Policy spéciale pour la lecture du code au moment du login
-- (la requête loginWithCode tourne sans session Auth → anon)
DROP POLICY IF EXISTS "codes_anon_read" ON codes_acces;
CREATE POLICY "codes_anon_read" ON codes_acces
  FOR SELECT
  TO anon
  USING ("statut" = 'actif');
-- Seuls les codes actifs sont visibles sans session, et seulement
-- les colonnes nécessaires à la validation (code, aerodrome_id,
-- code_type, expires_at). L'appli ne peut pas filtrer les colonnes
-- ici — c'est à gérer dans votre logique applicative.

-- ── Fix: laisser les admins/inspecteurs créer/révoquer des codes ──
ALTER TABLE codes_acces DROP CONSTRAINT IF EXISTS codes_acces_statut_check;
ALTER TABLE codes_acces ADD CONSTRAINT codes_acces_statut_check
  CHECK (statut IN ('actif', 'expire', 'revogue'));

DROP POLICY IF EXISTS "codes_acces_insert" ON codes_acces;
CREATE POLICY "codes_acces_insert" ON codes_acces
  FOR INSERT WITH CHECK (
    -- Rôles réels en base : 'inspector' (jamais 'inspecteur').
    get_user_role() IN ('admin', 'inspector', 'super_admin')
  );

DROP POLICY IF EXISTS "codes_acces_update" ON codes_acces;
CREATE POLICY "codes_acces_update" ON codes_acces
  FOR UPDATE USING (
    get_user_role() IN ('admin', 'inspector', 'super_admin')
  );

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.24 AUDIT LOGS                                         ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "audit_select" ON audit_logs;
CREATE POLICY "audit_select" ON audit_logs
  FOR SELECT USING (get_user_role() = 'admin');

DROP POLICY IF EXISTS "audit_insert" ON audit_logs;
CREATE POLICY "audit_insert" ON audit_logs
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.25 FEEDBACKS IA                                       ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "prefill_feedbacks_select" ON prefill_aerodrome_feedbacks;
CREATE POLICY "prefill_feedbacks_select" ON prefill_aerodrome_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "prefill_feedbacks_insert" ON prefill_aerodrome_feedbacks;
CREATE POLICY "prefill_feedbacks_insert" ON prefill_aerodrome_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "ecarts_oaci_feedbacks_select" ON ecarts_oaci_feedbacks;
CREATE POLICY "ecarts_oaci_feedbacks_select" ON ecarts_oaci_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "ecarts_oaci_feedbacks_insert" ON ecarts_oaci_feedbacks;
CREATE POLICY "ecarts_oaci_feedbacks_insert" ON ecarts_oaci_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "pac_feedbacks_select" ON pac_learning_feedbacks;
CREATE POLICY "pac_feedbacks_select" ON pac_learning_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "pac_feedbacks_insert" ON pac_learning_feedbacks;
CREATE POLICY "pac_feedbacks_insert" ON pac_learning_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "preuve_feedbacks_select" ON preuve_learning_feedbacks;
CREATE POLICY "preuve_feedbacks_select" ON preuve_learning_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "preuve_feedbacks_insert" ON preuve_learning_feedbacks;
CREATE POLICY "preuve_feedbacks_insert" ON preuve_learning_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

-- Performances modèles IA
DROP POLICY IF EXISTS "model_perf_select" ON model_performance;
CREATE POLICY "model_perf_select" ON model_performance
  FOR SELECT USING (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "model_perf_write" ON model_performance;
CREATE POLICY "model_perf_write" ON model_performance
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.26 SUGGESTION FEEDBACKS (APPRENTISSAGE IA)           ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "suggestion_fb_select" ON suggestion_feedbacks;
CREATE POLICY "suggestion_fb_select" ON suggestion_feedbacks
  FOR SELECT USING (get_user_role() IN ('admin','inspector','dg_anacim','dg_operator'));

DROP POLICY IF EXISTS "suggestion_fb_insert" ON suggestion_feedbacks;
CREATE POLICY "suggestion_fb_insert" ON suggestion_feedbacks
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS "suggestion_fb_update" ON suggestion_feedbacks;
CREATE POLICY "suggestion_fb_update" ON suggestion_feedbacks
  FOR UPDATE USING (get_user_role() = 'admin');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  7.27 ML MODEL WEIGHTS (PERSISTANCE MODÈLE)             ║
-- ╚══════════════════════════════════════════════════════════╝

DROP POLICY IF EXISTS "ml_weights_select" ON ml_model_weights;
CREATE POLICY "ml_weights_select" ON ml_model_weights
  FOR SELECT USING (get_user_role() IN ('admin','inspector','dg_anacim','dg_operator'));

DROP POLICY IF EXISTS "ml_weights_upsert" ON ml_model_weights;
CREATE POLICY "ml_weights_upsert" ON ml_model_weights
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/07_permissions_seed.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 07/18 : Permissions et seed admin (sections 8, 9)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 8 — PERMISSIONS (inchangées, rappel idempotent)
-- ============================================================

GRANT USAGE              ON SCHEMA public              TO anon, authenticated;
GRANT ALL                ON ALL TABLES    IN SCHEMA public TO authenticated;
GRANT ALL                ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL                ON ALL ROUTINES  IN SCHEMA public TO authenticated;
GRANT SELECT             ON ALL TABLES    IN SCHEMA public TO anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES    TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON TABLES TO anon;

-- ============================================================
-- SECTION 9 — SEED ADMIN (mise à jour idempotente)
-- ============================================================

INSERT INTO utilisateurs (
  id,
  auth_id,
  email,
  identifiant,
  nom,
  prenom,
  "role",
  "statut",
  force_pwd_change,
  notifications_email
)
VALUES (
  gen_random_uuid(),
  null,
  'admin@anacim.sn',
  'admin',
  'ANACIM',
  'Administrateur',
  'admin',
  'actif',
  false,
  true
)
ON CONFLICT (email) DO UPDATE SET
  "role"           = 'admin',
  "statut"         = 'actif',
  force_pwd_change = false;
-- Note : auth_id reste null jusqu'à la première connexion Supabase Auth
-- Le trigger corrigé (section 5) le liera automatiquement.


-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE B — ÉVOLUTIONS MÉTIER                            ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/08_sgs_paoe.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 08/18 : ?valuation SGS PAOE (section 12)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 12 — ÉVALUATION SGS PAOE (OACI Annexe 19)
-- Migration de maturite_sgs de 1-5 vers 0-100
-- Ajout de maturite_sgs_detaille (JSONB) et statut_sgs
-- ============================================================

-- 12.0 HELPER — changement de type d'une colonne en présence de vues.
-- PostgreSQL refuse ALTER COLUMN ... TYPE lorsqu'une vue (ou vue matérialisée)
-- dépend de la colonne :
--   ERROR 0A000: cannot alter type of a column used by a view or rule
--   DETAIL: rule _RETURN on view v5_surveillances depends on column "date_debut"
-- Ce helper sauvegarde les définitions des vues dépendantes (directes et
-- indirectes), les supprime, convertit la colonne, puis les recrée à
-- l'identique (liste de colonnes et options type security_invoker comprises).
-- Idempotent : ne fait rien si la colonne n'est plus du type source.
-- La fonction est supprimée en fin de script (PARTIE C) pour ne pas laisser
-- de RPC exécutable inutile.
CREATE OR REPLACE FUNCTION public.sgda_alter_column_type(
  p_table       text,
  p_colonne     text,
  p_type_source text,   -- udt_name attendu : date, int2, _uuid, timestamptz…
  p_type_cible  text,   -- type SQL cible : timestamptz, integer, text[]…
  p_using       text    -- expression USING : date_debut::timestamptz…
) RETURNS void
LANGUAGE plpgsql
AS $fn$
DECLARE
  vue  record;
  gr   record;
  vues jsonb := '[]'::jsonb;
  i    int;
  n    int;
  v    jsonb;
  opts text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name   = p_table
       AND column_name  = p_colonne
       AND udt_name     = p_type_source
  ) THEN
    RETURN;
  END IF;

  -- 1) Vues dépendantes, de la plus profonde (dépendant d'une autre vue) à la
  --    plus directe (dépendant de la table).
  FOR vue IN
    WITH RECURSIVE deps AS (
      SELECT DISTINCT c.oid AS oid, 1 AS depth
        FROM pg_depend d
        JOIN pg_rewrite rw  ON rw.oid = d.objid
        JOIN pg_class c     ON c.oid = rw.ev_class
        JOIN pg_class t     ON t.oid = d.refobjid
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
       WHERE t.relnamespace = 'public'::regnamespace
         AND t.relname       = p_table
         AND a.attname       = p_colonne
         AND c.relkind IN ('v','m')
         AND c.oid <> t.oid
      UNION ALL
      SELECT DISTINCT c2.oid, deps.depth + 1
        FROM deps
        JOIN pg_depend d2   ON d2.refobjid = deps.oid
        JOIN pg_rewrite rw2 ON rw2.oid = d2.objid
        JOIN pg_class c2    ON c2.oid = rw2.ev_class
       WHERE c2.relkind IN ('v','m') AND c2.oid <> deps.oid
    ), uniq AS (
      SELECT oid, max(depth) AS depth FROM deps GROUP BY oid
    )
    SELECT n.nspname AS schema_name,
           c.relname AS view_name,
           c.relkind AS kind,
           -- pg_get_viewdef termine parfois par un « ; » : on le retire, sinon
           -- « CREATE VIEW … AS <def> » produirait un point-virgule en trop.
           regexp_replace(pg_get_viewdef(c.oid, true), ';\s*$', '') AS definition,
           (SELECT string_agg(quote_ident(a2.attname), ', ' ORDER BY a2.attnum)
              FROM pg_attribute a2
             WHERE a2.attrelid = c.oid AND a2.attnum > 0 AND NOT a2.attisdropped) AS cols,
           c.reloptions AS options,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
                      'grantee', CASE WHEN g.grantee = 0 THEN 'PUBLIC'
                                      ELSE quote_ident(pg_get_userbyid(g.grantee)) END,
                      'priv',    g.privilege_type,
                      'grantable', g.is_grantable))
               FROM aclexplode(c.relacl) g
           ), '[]'::jsonb) AS grants
      FROM uniq
      JOIN pg_class c     ON c.oid = uniq.oid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     ORDER BY uniq.depth DESC
  LOOP
    vues := vues || jsonb_build_object(
      'schema', vue.schema_name,
      'name',   vue.view_name,
      'kind',   vue.kind,
      'def',    vue.definition,
      'cols',   vue.cols,
      'opts',   to_jsonb(vue.options),
      'grants', vue.grants
    );
    IF vue.kind = 'm' THEN
      EXECUTE format('DROP MATERIALIZED VIEW IF EXISTS %I.%I', vue.schema_name, vue.view_name);
    ELSE
      EXECUTE format('DROP VIEW IF EXISTS %I.%I', vue.schema_name, vue.view_name);
    END IF;
  END LOOP;

  -- 2) Conversion de la colonne.
  EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I TYPE %s USING %s',
                 p_table, p_colonne, p_type_cible, p_using);

  -- 3) Recréation dans l'ordre des dépendances (vues directes d'abord).
  n := jsonb_array_length(vues);
  IF n > 0 THEN
    n := n - 1;
    FOR i IN REVERSE n..0 LOOP
      v := vues -> i;
      IF v->>'kind' = 'm' THEN
        EXECUTE format('CREATE MATERIALIZED VIEW %I.%I (%s) AS %s WITH DATA',
                       v->>'schema', v->>'name', v->>'cols', v->>'def');
      ELSE
        EXECUTE format('CREATE OR REPLACE VIEW %I.%I (%s) AS %s',
                       v->>'schema', v->>'name', v->>'cols', v->>'def');
      END IF;
      IF jsonb_typeof(v->'opts') = 'array' THEN
        SELECT string_agg(o.opt, ', ') INTO opts
          FROM jsonb_array_elements_text(v->'opts') AS o(opt);
        IF opts IS NOT NULL THEN
          EXECUTE format('ALTER %s %I.%I SET (%s)',
                         CASE WHEN v->>'kind' = 'm' THEN 'MATERIALIZED VIEW' ELSE 'VIEW' END,
                         v->>'schema', v->>'name', opts);
        END IF;
      END IF;
      -- Restaure les GRANT explicites (anon / authenticated / service_role…).
      -- Un DROP VIEW perd les privilèges : sans cela, PostgREST renverrait 401.
      IF jsonb_typeof(v->'grants') = 'array' THEN
        FOR gr IN SELECT value FROM jsonb_array_elements(v->'grants') LOOP
          -- PostgreSQL n'accepte pas « GRANT … ON VIEW » : les vues et vues
          -- matérialisées se voient accorder leurs privilèges via « ON TABLE ».
          EXECUTE format('GRANT %s ON TABLE %I.%I TO %s%s',
                         gr.value->>'priv',
                         v->>'schema', v->>'name',
                         gr.value->>'grantee',
                         CASE WHEN (gr.value->>'grantable')::boolean
                              THEN ' WITH GRANT OPTION' ELSE '' END);
        END LOOP;
      END IF;
    END LOOP;
  END IF;
END;
$fn$;

-- La fonction ne doit jamais être exposée en RPC (PostgREST expose les
-- fonctions du schéma public aux rôles anon/authenticated par défaut).
DO $$ BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM PUBLIC';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.sgda_alter_column_type(text,text,text,text,text) FROM service_role';
  END IF;
END $$;

-- 12.A Ajouter / migrer les colonnes SGS
-- ⚡ FIX 2026-05-21 : L'ancienne contrainte CHECK (maturite_sgs BETWEEN 1 AND 5)
--    bloquait l'UPDATE de migration car les nouvelles valeurs (25, 50, 75, 100)
--    violent la plage 1-5.  On la supprime EN PREMIER, avant tout UPDATE.
DO $$
BEGIN
  -- ── Étape 1 : Supprimer l'ancienne contrainte CHECK ──────────
  -- Safe que la contrainte soit sur l'échelle 1-5 ou 0-100.
  ALTER TABLE aerodromes DROP CONSTRAINT IF EXISTS aerodromes_maturite_sgs_check;

  -- ── Étape 2 : Créer la colonne si elle n'existe pas ──────────
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'maturite_sgs'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN maturite_sgs integer DEFAULT 50;
  END IF;

  -- ── Étape 3 : Changer le type smallint → integer si besoin ───
  -- La vue v5_aerodromes (schéma hérité) dépend de la colonne : le helper
  -- sauvegarde les vues dépendantes, change le type, puis les recrée.
  PERFORM public.sgda_alter_column_type(
    'aerodromes', 'maturite_sgs', 'int2', 'integer', 'maturite_sgs::integer'
  );

  -- ── Étape 4 : Migrer les données encore sur l'échelle 1-5 ────
  -- Couvre : migration initiale + ré-exécution partielle.
  -- Les valeurs déjà sur 0-100 (> 5) ne sont pas touchées.
  UPDATE aerodromes
  SET maturite_sgs = (maturite_sgs - 1) * 25
  WHERE maturite_sgs BETWEEN 1 AND 5;

  -- ── Étape 5 : Corriger les valeurs hors plage (sécurité) ─────
  UPDATE aerodromes
  SET maturite_sgs = 50
  WHERE maturite_sgs IS NULL OR maturite_sgs < 0 OR maturite_sgs > 100;

  -- ── Étape 6 : Remettre la contrainte sur la bonne plage ──────
  ALTER TABLE aerodromes
    ADD CONSTRAINT aerodromes_maturite_sgs_check
    CHECK (maturite_sgs >= 0 AND maturite_sgs <= 100);

  -- ── Étape 7 : Colonnes complémentaires SGS ───────────────────
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'maturite_sgs_detaille'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN maturite_sgs_detaille jsonb;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'statut_sgs'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN statut_sgs varchar(20) DEFAULT 'complet';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'aerodromes' AND column_name = 'sgs_checklist_template'
  ) THEN
    ALTER TABLE aerodromes ADD COLUMN sgs_checklist_template jsonb;
  END IF;
END $$;

-- 12.A.1 Valeur par défaut pour les nouveaux aérodromes
ALTER TABLE aerodromes ALTER COLUMN maturite_sgs SET DEFAULT 50;
ALTER TABLE aerodromes ALTER COLUMN statut_sgs SET DEFAULT 'complet';

-- 12.B Index pour les requêtes de filtrage par statut SGS
CREATE INDEX IF NOT EXISTS idx_aerodromes_statut_sgs ON aerodromes(statut_sgs);
CREATE INDEX IF NOT EXISTS idx_aerodromes_maturite_sgs ON aerodromes(maturite_sgs);

-- 12.C Commentaire sur les colonnes
COMMENT ON COLUMN aerodromes.maturite_sgs IS 'Score de maturité SGS 0-100 (modèle PAOE: P=25, A=50, O=75, E=100)';
COMMENT ON COLUMN aerodromes.maturite_sgs_detaille IS 'Détail de l''évaluation SGS: 5 composantes × éléments PAOE (JSONB)';
COMMENT ON COLUMN aerodromes.statut_sgs IS 'Type de SGS: complet, simplifie (hélistation), non_applicable (piste sans personnel)';

-- ============================================================
-- FIN DU FICHIER — SGDA v5 RLS FINAL CORRIGÉ + SGS PAOE
-- ============================================================

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/09_colonnes_coherence_1.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 09/18 : Colonnes de coh?rence code/SQL 1/2 (section 13.A ? 13.I)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 13 — COLONNES MANQUANTES (cohérence code ↔ SQL)
-- Généré le : 2026-05-21
-- ✅ Idempotent : safe à ré-exécuter
-- ✅ Couvre toutes les colonnes utilisées dans datastore.ts et store.ts
-- ============================================================

-- 13.A SURVEILLANCES — colonnes core
DO $$ BEGIN
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS planning_id            uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS type                   varchar(30) DEFAULT 'programmee';
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS portee                 jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS equipe_ids             jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS chef_id                uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS date_debut             timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS date_fin               timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS statut                 varchar(30) DEFAULT 'planifiee';
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS score_global           integer DEFAULT 0;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS observations           text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS justification_declenchement text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS suggestions_maintien   jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_html           text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_type           varchar(20);
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_fichier_url    text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_fichier_nom    text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_signe_par      text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_signe_le       timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_sig_url        text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_pdf_url        text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_pdf_url      text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS lettre_html            text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS lettre_signee_url      text;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS signatures_checklist   jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS signatures_ecarts      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS signatures_rapport     jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS transmitted_at         timestamptz;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS created_at             timestamptz DEFAULT now();
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS updated_at             timestamptz DEFAULT now();
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS created_by             uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS updated_by             uuid;
  ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS progression            integer DEFAULT 0;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_hierarchy    jsonb DEFAULT '[]'::jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS sgs_evaluation_prepa     jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS sgs_evaluation_signee_le timestamptz;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS sgs_ecarts_signes_le     timestamptz;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_suivi_ecarts   jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS checklist_pac            jsonb;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_sections         text;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS rapport_versions         text;
ALTER TABLE surveillances ADD COLUMN IF NOT EXISTS deleted_by             uuid;
END $$;

-- 13.A.0 DRIFT DE TYPE — date_debut/date_fin doivent être timestamptz.
-- Sur les bases existantes ces colonnes ont été créées en `date` : un
-- ADD COLUMN IF NOT EXISTS ne change pas un type existant, donc l'heure de
-- début/fin était tronquée à la journée. Les vues de compatibilité
-- (v5_surveillances…) dépendent de ces colonnes : le helper les sauvegarde,
-- les recrée à l'identique autour de la conversion.
DO $$ BEGIN
  PERFORM public.sgda_alter_column_type(
    'surveillances', 'date_debut', 'date', 'timestamptz', 'date_debut::timestamptz'
  );
  PERFORM public.sgda_alter_column_type(
    'surveillances', 'date_fin', 'date', 'timestamptz', 'date_fin::timestamptz'
  );
END $$;

-- 13.A.b RAPPORT_TYPE — contrainte d'intégrité
-- Le rapport peut être soit rédigé (redige/importe) soit chargé tel quel (charge).
-- 'importe' = document externe (.docx) importé et modifiable (éditeur TipTap/Word libre).
DO $$
BEGIN
  -- Répare d'abord les valeurs obsolètes pour que l'ajout de la contrainte
  -- ne bloque pas sur des lignes existantes (ex: 'importe' d'anciennes versions).
  UPDATE surveillances
     SET rapport_type = CASE
           WHEN rapport_fichier_url IS NOT NULL THEN 'charge'
           WHEN rapport_sections IS NOT NULL OR rapport_html IS NOT NULL OR rapport_pdf_url IS NOT NULL THEN 'redige'
           ELSE 'redige'
         END
   WHERE rapport_type IS NOT NULL AND rapport_type NOT IN ('redige','importe','charge');

  ALTER TABLE surveillances DROP CONSTRAINT IF EXISTS surveillances_rapport_type_check;
  ALTER TABLE surveillances ADD CONSTRAINT surveillances_rapport_type_check
    CHECK (rapport_type IN ('redige','importe','charge'));
END $$;


-- 13.B ECARTS — colonnes core
DO $$ BEGIN
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS surveillance_id             uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS evenement_id                uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS domaine                     varchar(50);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS reference                   varchar(50);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS ref_reglementaire           text;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS libelle                     text;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS niveau_risque               varchar(20);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS niveau_maturite             varchar(20);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cellule_risque_oaci         varchar(10);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS probabilite_risque          integer;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS gravite_risque              varchar(5);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS justification_risque_ia     text;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cellule_ia_suggeree         varchar(10);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS statut                      varchar(30) DEFAULT 'ouvert';
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS delai_pac                   timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS delai_regularisation        timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS inspecteur_ref_id           uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS responsable_id              uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS date_detection              timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cout_estime                 numeric(10,2);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS pac                         jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS evaluation_pac              jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS preuves                     jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS validation_preuves          jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS validation_chef             jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS retard_inspecteur           boolean DEFAULT false;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS evaluation_niveau_risque    jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS cloture_le                  timestamptz;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS motif_cloture               varchar(30);
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS fusionne_vers_id            uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS fusion_depuis_id            uuid;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS rappels_envoyes             jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS created_at                  timestamptz DEFAULT now();
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS updated_at                  timestamptz DEFAULT now();
  ALTER TABLE ecarts ADD COLUMN IF NOT EXISTS deleted_by                  uuid;
END $$;

-- 13.B-bis ECARTS_REDACTION — colonnes manquantes (miroir d'ecarts)
DO $$ BEGIN
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS domaine                    varchar(50);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS reference                  varchar(50);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS ref_reglementaire          text;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS libelle                    text;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS niveau_risque              varchar(20);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS cellule_risque_oaci        varchar(10);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS probabilite_risque         integer;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS gravite_risque             varchar(5);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS justification_risque_ia    text;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS cellule_ia_suggeree        varchar(10);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS created_at                 timestamptz DEFAULT now();
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS updated_at                 timestamptz DEFAULT now();
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS item_ids                   text[];
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS surveillance_id            uuid;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS aerodrome_id               varchar(10);
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS created_by                 uuid;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS updated_by                 uuid;
  ALTER TABLE ecarts_redaction ADD COLUMN IF NOT EXISTS niveau                     varchar(20);
  -- Convertir item_ids de uuid[] vers text[] si nécessaire (les IDs checklist ne sont pas des UUID)
  -- Le helper recrée les vues dépendantes autour de la conversion.
  PERFORM public.sgda_alter_column_type(
    'ecarts_redaction', 'item_ids', '_uuid', 'text[]', 'item_ids::text[]'
  );
END $$;

-- 13.C PLANNINGS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS type                     varchar(30) DEFAULT 'programmee';
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS date_debut               timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS date_fin                 timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS portee                   jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS equipe_ids               jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS chef_id                  uuid;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS statut                   varchar(30) DEFAULT 'planifiee';
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS priorite                 varchar(20);
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS objectifs                text;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS observations             text;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS est_proposition          boolean DEFAULT false;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS annee_cible              integer;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS surveillance_id          uuid;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS sgs_evaluation_prepa     jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS created_at               timestamptz DEFAULT now();
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS updated_at               timestamptz DEFAULT now();
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS deleted_by               uuid;
  -- Colonnes ajoutées par planningGenerator (2026-05-29)
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS rappels_envoyes         jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS confirme_le             timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS confirme_par            text;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS date_confirmee          timestamptz;
  ALTER TABLE plannings ADD COLUMN IF NOT EXISTS motif_report            text;
  -- Permettre chef_id NULL pour les surveillances auto-créées
  ALTER TABLE plannings ALTER COLUMN chef_id DROP NOT NULL;
END $$;

-- 13.C.0 DRIFT DE TYPE — mêmes colonnes que surveillances (voir 13.A.0).
DO $$ BEGIN
  PERFORM public.sgda_alter_column_type(
    'plannings', 'date_debut', 'date', 'timestamptz', 'date_debut::timestamptz'
  );
  PERFORM public.sgda_alter_column_type(
    'plannings', 'date_fin', 'date', 'timestamptz', 'date_fin::timestamptz'
  );
END $$;

-- 13.D AERODROMES — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS type                    varchar(30);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS type_entite             varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS categorie_sslia         varchar(20);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS region                  varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_id           uuid;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_nom          text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_adresse      text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS exploitant_telephone    text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS statut                  varchar(20) DEFAULT 'actif';
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS lat                     numeric(10,7);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS lon                     numeric(10,7);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS altitude                integer;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS piste_principale        jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS infrastructure_complexite jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS helistation             jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS horaires                text;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS aides_visuelles         jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS contacts                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS homologue_le            date;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS numero_homologation     varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS statut_certification    varchar(30) DEFAULT 'non_certifie';
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS certifie_le             date;
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS numero_certificat       varchar(50);
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS created_at              timestamptz DEFAULT now();
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS updated_at              timestamptz DEFAULT now();
  ALTER TABLE aerodromes ADD COLUMN IF NOT EXISTS deleted_by              uuid;
END $$;

COMMENT ON COLUMN aerodromes.homologue_le         IS 'Date d''homologation de l''aérodrome (délivrée par l''autorité compétente)';
COMMENT ON COLUMN aerodromes.numero_homologation  IS 'Numéro de décision d''homologation (ex: HOM/ANACIM/2024/001)';
COMMENT ON COLUMN aerodromes.statut_certification IS 'Statut : certifie | homologue | non_certifie | non_homologue';
COMMENT ON COLUMN aerodromes.certifie_le          IS 'Date de délivrance du certificat (aérodromes internationaux)';
COMMENT ON COLUMN aerodromes.numero_certificat    IS 'Numéro du certificat ANACIM (ex: ANACIM/CERT/2024/001)';

-- 13.E UTILISATEURS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS telephone             text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS password_temporaire   boolean DEFAULT false;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS notifications_sms     boolean DEFAULT false;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS matricule             varchar(30);
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS service               varchar(50);
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS last_login            timestamptz;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS competences           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS specialites           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS notification_email    text;
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS deleted_by            uuid;
  -- updated_at : le Dashboard Supabase a créé un trigger "handle_updated_at"
  -- qui référence NEW.updated_at ; sans cette colonne, chaque INSERT/UPDATE
  -- échoue avec `record "new" has no field "updated_at"`.
  ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS updated_at            timestamptz DEFAULT now();
END $$;

-- 13.E.b — Contrainte FK utilisateurs.aerodrome_id → aerodromes(id) ON DELETE SET NULL
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_utilisateurs_aerodrome'
  ) THEN
    ALTER TABLE utilisateurs
      ADD CONSTRAINT fk_utilisateurs_aerodrome
      FOREIGN KEY (aerodrome_id) REFERENCES aerodromes(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- 13.E.c — FK dossiers.inspecteur_id → utilisateurs(id) : ON DELETE SET NULL
-- (contrainte créée via l'UI Supabase qui bloquait la suppression des
-- utilisateurs ayant des dossiers assignés)
DO $$
DECLARE
  v_fk text;
BEGIN
  SELECT conname INTO v_fk
  FROM pg_constraint
  WHERE conrelid = 'dossiers'::regclass
    AND contype = 'f'
    AND confrelid = 'utilisateurs'::regclass
    AND conname LIKE 'dossiers_inspecteur_id_fkey%'
  LIMIT 1;

  IF v_fk IS NOT NULL THEN
    EXECUTE format('ALTER TABLE dossiers DROP CONSTRAINT %I', v_fk);
  END IF;
END $$;
ALTER TABLE dossiers
  ADD CONSTRAINT dossiers_inspecteur_id_fkey
  FOREIGN KEY (inspecteur_id) REFERENCES utilisateurs(id)
  ON DELETE SET NULL;

-- 13.F CERTIFICATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS reference           varchar(50);
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS phase_active        integer DEFAULT 1;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS phases_data         jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS statut_global       varchar(30) DEFAULT 'en_cours';
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS numero_cert         varchar(50);
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS date_delivrance     timestamptz;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS date_expiration     timestamptz;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS lettre_signee_url   text;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS type_certification  varchar(30);
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS archived_at         timestamptz;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS exemptions_ids      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS created_at          timestamptz DEFAULT now();
  ALTER TABLE certifications ADD COLUMN IF NOT EXISTS updated_at          timestamptz DEFAULT now();
END $$;

-- 13.G HOMOLOGATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS reference            varchar(50);
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS phase_active         integer DEFAULT 1;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS phases_data          jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS statut_global        varchar(30) DEFAULT 'en_cours';
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS numero_decision      varchar(50);
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS date_delivrance      timestamptz;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS date_expiration      timestamptz;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS decision_signee_url  text;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS type_homologation    varchar(30);
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS archived_at          timestamptz;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS exemptions_ids       jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS created_at           timestamptz DEFAULT now();
  ALTER TABLE homologations ADD COLUMN IF NOT EXISTS updated_at           timestamptz DEFAULT now();
END $$;

-- 13.H DOSSIERS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS aerodrome_id              uuid;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS titre                     text;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS reference                 varchar(50);
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS categorie                 varchar(30);
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS demandeur                 jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS service_assigne           varchar(50);
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS inspecteur_id             uuid;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS instructions              text;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS date_instruction          timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS date_limite               timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS fichiers                  jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS progression               integer DEFAULT 0;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS preuve_traitement         jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS statut                    varchar(30) DEFAULT 'en_attente';
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS historique                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS archived_at               timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS created_at                timestamptz DEFAULT now();
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS updated_at                timestamptz DEFAULT now();
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS created_by                uuid;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS assignments               jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS urgence                   varchar(10) DEFAULT 'normale';
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS checklist_traitement      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS checklist_generee_le      timestamptz;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS analyses_ia               jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE dossiers ADD COLUMN IF NOT EXISTS formulaires               jsonb DEFAULT '[]'::jsonb;
END $$;

-- 13.H.2 DOSSIERS — index pour la recherche par inspecteur dans les assignments
DROP INDEX IF EXISTS idx_dossiers_assignments_gin;
CREATE INDEX IF NOT EXISTS idx_dossiers_assignments_gin ON dossiers USING GIN (assignments);

-- 13.I FORMATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS reference               varchar(50);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS titre                   text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS type                    varchar(30);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS domaines                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS date                    timestamptz;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS duree_heures            integer;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS lieu                    text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS formateur               text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS formateur_externe       text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS participants            jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS objectifs               text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS programme               text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS documents               jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS budget                  numeric(10,2);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS certificat              text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS certificat_nom          text;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS date_debut_reelle       timestamptz;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS statut                  varchar(30);
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS presence                jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS evaluation              jsonb;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS created_at              timestamptz DEFAULT now();
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS created_by              uuid;
  ALTER TABLE formations ADD COLUMN IF NOT EXISTS deleted_by              uuid;
END $$;

-- ============================================================
-- SOURCE: supabase/sql/10_colonnes_coherence_2.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 10/18 : Colonnes de coh?rence code/SQL 2/2 (section 13.J ? 13.Q)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- 13.J INSPECTEURS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS matricule              varchar(30);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS prenom                 text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS nom                    text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS email                  text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS telephone              text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS type                   varchar(30);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS service                varchar(50);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS domaine_principal      varchar(50);
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS photo                  text;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS statut                 varchar(20) DEFAULT 'actif';
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS competences            jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS formations             jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS user_id                uuid;
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS created_at             timestamptz DEFAULT now();
  ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS deleted_by             uuid;
END $$;

-- 13.K COMPETENCES — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS inspecteur_id          uuid;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS domaine                varchar(50);
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS niveau                 integer;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS date_obtention         timestamptz;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS source                 varchar(30);
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS source_id              uuid;
  ALTER TABLE competences ADD COLUMN IF NOT EXISTS expire_le              timestamptz;
END $$;

-- 13.L EVENEMENTS_SECURITE — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS reference      varchar(50);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS type           varchar(50);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS gravite        varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date           timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS heure          time;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS localisation   text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS description    text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS aeronef        jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS blesses        jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS dommages_desc  text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS dommages_estimation numeric(10,2);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS actions_immediates text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS services_alertes jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS statut         varchar(30) DEFAULT 'ouvert';
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS inspecteur_id  uuid;
  -- 2026-10-05 — CHECK gravite aligné sur le code (4 niveaux :
  -- critique/eleve/moyen/faible, cf. normaliserGravite — l'OACI 5 niveaux
  -- ORANGE/JAUNE/GRIS/BLEU est déjà purgé partout côté code). L'ancien CHECK
  -- rejetait 100 % des déclarations (table restée vide). Idempotent.
  -- (Bloc DO dédié plus bas : certains éditeurs coupent mal les ALTER multiples.)
  PERFORM 1;
  -- Étape événements : équipe d'instruction désignée une fois (chef pilote).
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS equipe_ids    jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS chef_id        uuid;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS externes       jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS assigne_le     timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS assigne_par    text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS valide_par     uuid;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_assignation timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_cloture   timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS ecart_ids      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS rapport_final_url text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS created_at     timestamptz DEFAULT now();
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS updated_at     timestamptz DEFAULT now();
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS created_by     uuid;
END $$;

-- 13.L2 CHECK gravite evenements_securite — bloc DO dédié (un seul ordre) :
-- certains éditeurs coupent mal les ALTER multiples envoyés séparément.
DO $$ BEGIN
  ALTER TABLE evenements_securite DROP CONSTRAINT IF EXISTS evenements_securite_gravite_check;
  ALTER TABLE evenements_securite ADD CONSTRAINT evenements_securite_gravite_check
    CHECK (gravite IN ('critique', 'eleve', 'moyen', 'faible'));
END $$;

-- 13.L3 Indice OACI déclaré par l'exploitant (ex. 2A) : la gravité en est
-- dérivée via la matrice, l'inspecteur valide/infirme dans son workflow.
-- Justification obligatoire si indice renseigné (qualité de la déclaration).
-- Risque résiduel après actions immédiates : strictement < initial.
DO $$ BEGIN
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_oaci varchar(5);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_justification text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_residuelle varchar(5);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS cellule_residuelle_justification text;
END $$;

-- 13.L4 WORKFLOW ÉVÉNEMENT — champs d'instruction / validation
-- L'UI écrit ces champs ; sans colonnes, les updates PostgREST échouaient
-- silencieusement (acceptation, analyse, rapport, validation admin).
DO $$ BEGIN
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS analyse_preliminaire text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS classification varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS impact_securite varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS recommandations text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS causes jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS facteurs_contributifs jsonb DEFAULT '{}'::jsonb;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS rapport_investigation text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS rapport_final_contenu text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_acceptation timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS validation_admin varchar(20);
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS validation_admin_commentaire text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS demande_complement text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS reponse_operateur text;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS date_reponse_operateur timestamptz;
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS motif_refus text;
  -- Traçabilité du déclarant (n'importe quel rôle peut notifier).
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS declarant_nom text;
END $$;

-- 13.L5 ENQUÊTES — évaluation de l'inspecteur & retour à l'admin
-- Flux : admin déclenche → exploitant répond → inspecteur responsable évalue
-- et retourne sa synthèse → admin clôture.
DO $$ BEGIN
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evaluation_inspecteur text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS avis_inspecteur text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evaluation_statut varchar(20) DEFAULT 'en_attente';
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evalue_le timestamptz;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evalue_par uuid;
  -- Champs saisis dans le formulaire de création (étaient perdus : colonnes absentes).
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS date_debut timestamptz;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS criticite varchar(20) DEFAULT 'moyenne';
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS contexte_securite text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS impact_securite text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS objectif_strategique text;
END $$;
UPDATE enquetes SET evaluation_statut = 'en_attente' WHERE evaluation_statut IS NULL;
ALTER TABLE enquetes DROP CONSTRAINT IF EXISTS enquetes_evaluation_statut_check;
ALTER TABLE enquetes ADD CONSTRAINT enquetes_evaluation_statut_check
  CHECK (evaluation_statut IN ('en_attente', 'retournee'));
ALTER TABLE enquetes DROP CONSTRAINT IF EXISTS enquetes_criticite_check;
ALTER TABLE enquetes ADD CONSTRAINT enquetes_criticite_check
  CHECK (criticite IN ('basse', 'moyenne', 'haute', 'critique'));

-- 13.M NOTIFICATIONS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type                 varchar(30);
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS title                text;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS message              text;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link                 text;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS canal                varchar(20);
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sent_at              timestamptz DEFAULT now();
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at              timestamptz;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS data                 jsonb;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS exige_accuse        boolean DEFAULT false;
  ALTER TABLE notifications ADD COLUMN IF NOT EXISTS accuse_reception    jsonb;
END $$;

-- 13.N CHECKLIST_ITEMS — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS surveillance_id    uuid;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS type_checklist     varchar(30);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS categorie          varchar(50);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS reference_ras14    text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS description        text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_preuve   text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS domaine            varchar(50);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS ordre              integer;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS resultat           varchar(10);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS observation        text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS fichiers           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS last_modified      timestamptz;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS modified_by        uuid;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS numero             varchar(20);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS reference_reglementaire text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS point_verification text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS prediction         varchar(10);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS confiance          numeric(5,2);
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS justification      text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS alerte             boolean DEFAULT false;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS prefilled          boolean DEFAULT false;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS observation_stylus_data text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_sa       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_ns       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_nv       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS directive_na       text;
  ALTER TABLE checklist_items ADD COLUMN IF NOT EXISTS mode_saisie_obs    varchar(20);
END $$;

-- 13.O PROFILS_RISQUE — colonnes manquantes
DO $$ BEGIN
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS score_global        integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS niveau              varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c1                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c2                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c3                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c4                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS c5                  integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_3m       numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_6m       numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_12m      numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_interval_3m jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS prediction_interval_6m jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS tendance            varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS computed_at         timestamptz;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS historical_scores   jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS velocity_metrics    jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS system_stress       jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS proactive_alert     jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS hawkes_intensity    numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS effectiveness_score numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS last_change_point   timestamptz;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS incident_prediction_3m  numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS incident_prediction_6m  numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS incident_prediction_12m numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS event_frequency     numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS event_severity_trend varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS days_since_last_event integer;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS event_trend_acceleration numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bayesian_posterior  numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bayesian_prior      numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bayesian_black_swan boolean DEFAULT false;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS scenarios           jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS ensemble_confidence numeric(10,4);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS infrastructure      jsonb;
  -- MODÈLES AVANCÉS Phase 3 (stockés dans le profil côté client)
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS hmm_state       jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS survival_metrics jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS extreme_risk     jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS negbin_metrics   jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS copula_metrics   jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS ts_metrics       jsonb;
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS quality_score    numeric(10,2);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS qualite          varchar(20);
  ALTER TABLE profils_risque ADD COLUMN IF NOT EXISTS bowtie_metrics   jsonb;
END $$;

-- 13.P INDEX pour les colonnes ajoutées
CREATE INDEX IF NOT EXISTS idx_surveillances_statut ON surveillances(statut);
CREATE INDEX IF NOT EXISTS idx_surveillances_type ON surveillances(type);
CREATE INDEX IF NOT EXISTS idx_surveillances_aerodrome ON surveillances(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_surveillances_date_debut ON surveillances(date_debut);
CREATE INDEX IF NOT EXISTS idx_ecarts_surveillance ON ecarts(surveillance_id);
CREATE INDEX IF NOT EXISTS idx_ecarts_statut ON ecarts(statut);
CREATE INDEX IF NOT EXISTS idx_ecarts_niveau ON ecarts(niveau_risque);
CREATE INDEX IF NOT EXISTS idx_ecarts_aerodrome ON ecarts(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_plannings_statut ON plannings(statut);
CREATE INDEX IF NOT EXISTS idx_plannings_date_debut ON plannings(date_debut);
CREATE INDEX IF NOT EXISTS idx_certifications_statut ON certifications(statut_global);
CREATE INDEX IF NOT EXISTS idx_certifications_aerodrome ON certifications(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_homologations_statut ON homologations(statut_global);
CREATE INDEX IF NOT EXISTS idx_homologations_aerodrome ON homologations(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_statut ON dossiers(statut);
CREATE INDEX IF NOT EXISTS idx_dossiers_aerodrome ON dossiers(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_dossiers_categorie ON dossiers(categorie);
CREATE INDEX IF NOT EXISTS idx_formations_date ON formations(date);
CREATE INDEX IF NOT EXISTS idx_formations_statut ON formations(statut);
CREATE INDEX IF NOT EXISTS idx_evenements_statut ON evenements_securite(statut);
CREATE INDEX IF NOT EXISTS idx_evenements_date ON evenements_securite(date);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read_at);
CREATE INDEX IF NOT EXISTS idx_checklist_surveillance ON checklist_items(surveillance_id);
CREATE INDEX IF NOT EXISTS idx_competences_inspecteur ON competences(inspecteur_id);
CREATE INDEX IF NOT EXISTS idx_profils_risque_aerodrome ON profils_risque(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_inspecteurs_statut ON inspecteurs(statut);
CREATE INDEX IF NOT EXISTS idx_inspecteurs_matricule ON inspecteurs(matricule);

-- 13.Q COMMENTAIRES sur les colonnes critiques
COMMENT ON COLUMN surveillances.portee IS 'Domaines couverts: ["SGS", "Standard", ...]';
COMMENT ON COLUMN surveillances.equipe_ids IS 'UUIDs des inspecteurs assignés';
COMMENT ON COLUMN surveillances.statut IS 'planifiee, en_cours, checklist_signee, ecarts_signes, rapport_signe, lettre_signee, transmise, archivee';
COMMENT ON COLUMN surveillances.signatures_checklist IS 'Array JSON de signatures: [{signataire_id, signataire_nom, date_signature, signature_url, checklist?: standard|suivi_ecarts|pac|sgs}]';
COMMENT ON COLUMN surveillances.signatures_ecarts IS 'Array JSON de signatures';
COMMENT ON COLUMN surveillances.signatures_rapport IS 'Array JSON de signatures';
COMMENT ON COLUMN ecarts.pac IS 'Plan d''actions correctives: {actions, observations, fichiers, soumis_par, soumis_le, version}';
COMMENT ON COLUMN ecarts.evaluation_pac IS 'Évaluation PAC: {note_pertinence, note_exhaustivite, decision, ...}';
COMMENT ON COLUMN ecarts.preuves IS 'Preuves soumises: {fichiers, commentaire, soumis_par, soumis_le}';
COMMENT ON COLUMN ecarts.validation_preuves IS 'Validation preuves: {decision, commentaire, valide_par, valide_le}';
COMMENT ON COLUMN ecarts.validation_chef IS 'Validation chef d''équipe: {type, statut, approuve_par, approuve_le, commentaire}';
COMMENT ON COLUMN certifications.phases_data IS 'Données des 5 phases: {phase1, phase2, phase3, phase4, phase5}';
COMMENT ON COLUMN homologations.phases_data IS 'Données des 3 phases: {phase1, phase2, phase3}';
COMMENT ON COLUMN dossiers.demandeur IS 'Info demandeur: {nom, organisation, contact}';
COMMENT ON COLUMN dossiers.fichiers IS 'Array JSON de fichiers: [{id, nom, url, taille, type, date_upload}]';
COMMENT ON COLUMN dossiers.historique IS 'Array JSON d''historique: [{date, action, utilisateur, commentaire}]';
COMMENT ON COLUMN aerodromes.piste_principale IS 'Info piste: {longueur, largeur, surface, orientation}';
COMMENT ON COLUMN aerodromes.infrastructure_complexite IS 'Complexité de l''infrastructure: {nombre_pistes, configuration_pistes, nombre_voies_circulation, nombre_acces_piste, nombre_postes_stationnement, points_chauds} — alimente la pénalité C3';
COMMENT ON COLUMN profils_risque.scenarios IS 'Scénarios de risque prédits par l''IA';

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/11_evolutions_metier.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 11/18 : ?volutions m?tier (sections 14 ? 17)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 14 — AMÉLIORATIONS SESSION 2026-05-21
-- Modifications TypeScript / UI — aucune nouvelle colonne DB
-- ✅ Idempotent : safe à ré-exécuter
-- ============================================================
--
-- 14.A CORRECTIFS APPLIQUÉS
-- ─────────────────────────────────────────────────────────
-- 14.A.1  Stepper surveillance : statuts "transmise" / "archivee"
--         affichent désormais "Complété" (badge vert) au lieu de
--         "En cours" sur la dernière étape.
--         → Fichier : components/modules/surveillance/SurveillanceStepper.tsx
--         → Aucune modification DB
--
-- 14.A.2  SGS checklist (SGSEvaluation.tsx) — UX badge unique PAOE :
--         - Remplacement des 5 boutons toujours visibles par un badge
--           cliquable qui ouvre un picker flottant.
--         - Suppression de la restriction séquentielle : l'inspecteur
--           peut sélectionner n'importe quel niveau PAOE librement.
--         - Seuls les niveaux — (absent), P (présent) et A (approprié)
--           alimentent la rédaction des écarts SGS (O et E n'impliquent
--           pas d'écart selon l'Annexe 19 OACI / Doc 9859).
--         → Fichier : components/modules/surveillance/SGSEvaluation.tsx
--         → Aucune modification DB (le niveau est stocké dans
--           aerodromes.maturite_sgs_detaille JSONB — Section 12)
--
-- 14.A.3  Rédaction des écarts SGS (SurveillanceEcartsRedaction.tsx) :
--         - Badge niveau affiché spécifiquement : —, P ou A
--           (au lieu du badge générique NS/NV).
--         - Champ "Niveau de risque" masqué pour les évaluations 100 %
--           SGS (non applicable selon Annexe 19).
--         - Suggestion IA réactivée pour le SGS avec prompt dédié
--           (lib/ia/prompts.ts : SGS_ECART_SYSTEM_PROMPT) référençant
--           l'Annexe 19 et le Doc 9859 — format PAOE-aware, sans
--           mention de la matrice OACI probabilité × gravité.
--         → Fichiers : SurveillanceEcartsRedaction.tsx,
--                      lib/ia/agents/ecartAgent.ts,
--                      lib/ia/prompts.ts,
--                      app/surveillance/[id]/ecarts/sgs/page.tsx
--         → Aucune modification DB
--
-- 14.A.4  Suppression des sous-onglets "Archives" dans :
--         - CertificationModule.tsx
--         - HomologationModule.tsx
--         - SurveillanceModule.tsx
--         - PlansActionsModule.tsx
--         Ces onglets sont remplacés par un lien "Archives → Registres"
--         qui redirige vers le module Registres (setActiveModule).
--         Le module Registres reste la source unique d'archivage.
--         → Aucune modification DB
--
-- 14.A.5  Correction UUID écarts rédaction :
--         Remplacement de l'identifiant non-UUID (ecart-TIMESTAMP-RAND)
--         par crypto.randomUUID() dans SurveillanceEcartsRedaction.tsx.
--         Validation regex UUID ajoutée dans lib/store.ts comme filet
--         de sécurité pour les données IndexedDB existantes.
--         → Aucune modification DB (la colonne ecarts.id est déjà uuid)
--
-- 14.A.6  Correction "Rendered fewer hooks than expected" (app/page.tsx) :
--         Utilisation du batching React 18 pour setSyncing(true) +
--         setHydrationDone(true) dans le même callback d'hydration
--         Zustand, garantissant que TakeoffSplash est affiché pendant
--         toute la phase de synchronisation Supabase.
--         → Aucune modification DB
--
-- 14.B RAPPEL ARCHITECTURE DONNÉES SGS
-- ─────────────────────────────────────────────────────────
-- Le flux complet SGS dans Supabase :
--
--   1. Préparation (planning) :
--      plannings.sgs_evaluation_prepa  JSONB  ← Section 13.C ✅
--      (structure : { composantes, items, datePrepa, preparePar })
--
--   2. Score de maturité (aérodrome) :
--      aerodromes.maturite_sgs          INTEGER ← Section 12 ✅
--      aerodromes.maturite_sgs_detaille JSONB   ← Section 12 ✅
--      aerodromes.statut_sgs            VARCHAR ← Section 12 ✅
--
--   3. Écarts SGS convertis depuis la rédaction :
--      ecarts.domaine                   VARCHAR(50) ← Section 13.B ✅
--      ecarts.cellule_risque_oaci       VARCHAR(10) ← Section 13.B ✅
--      ecarts.probabilite_risque        INTEGER     ← Section 13.B ✅
--      ecarts.gravite_risque            VARCHAR(5)  ← Section 13.B ✅
--      ecarts.justification_risque_ia   TEXT        ← Section 13.B ✅
--      ecarts.cellule_ia_suggeree       VARCHAR(10) ← Section 13.B ✅
--
--   Note (MAJ 2026-08-25) : surveillances.sgs_evaluation_prepa,
--   sgs_evaluation_signee_le et sgs_ecarts_signes_le sont PERSISTES.
--   L'evaluation SGS signee fait partie du dossier legal et doit
--   survivre au rechargement. Voir Section 13.A (colonnes SURVEILLANCES).
--
-- ============================================================
-- FIN SECTION 14 — SGDA v5 · Session 2026-05-21
-- ============================================================

-- ============================================================
-- SECTION 15 — CORRECTIF PORTAIL EXPLOITANT (2026-05-21)
-- Résout le problème "l'exploitant ne voit rien après transmission"
-- ✅ Idempotent : safe à ré-exécuter
-- ============================================================
--
-- PROBLÈME RACINE :
--   1. signInAnonymously() crée auth.uid() = Z (session anonyme)
--   2. La policy "utilisateurs_update" bloque le UPDATE auth_id
--      car : auth_id (null) ≠ auth.uid() (Z)  ET  get_user_role()
--      retourne NULL (aucun row lié dans utilisateurs)
--   3. get_user_role() / get_user_aerodrome_id() retournent NULL
--      → toutes les tables protégées par RLS retournent 0 lignes
--   4. kit_documents absent de loadInitialData → toujours vide
--
-- SOLUTION :
--   → Fonction SECURITY DEFINER qui bypasse RLS pour lier auth_id
--   → Appelée depuis auth.ts après signInAnonymously()
--   → kit_documents ajouté dans loadInitialData (datastore.ts)
-- ============================================================

-- 15.A Fonction upsert_operator_by_code
-- Crée ou met à jour un utilisateur opérateur en liant
-- l'auth_id de la session anonyme fraîchement créée.
-- SECURITY DEFINER = s'exécute comme le propriétaire de la
-- fonction (postgres) → bypasse les RLS de la table utilisateurs.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION upsert_operator_by_code(
  p_aerodrome_id  UUID,
  p_role          TEXT,
  p_email         TEXT,
  p_identifiant   TEXT,
  p_nom           TEXT,
  p_prenom        TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id  UUID;
  v_auth_id  UUID;
  v_result   JSONB;
BEGIN
  v_auth_id := auth.uid();

  -- Sécurité : auth.uid() doit être set (signInAnonymously appelé avant)
  IF v_auth_id IS NULL THEN
    RAISE EXCEPTION
      'upsert_operator_by_code: auth.uid() est NULL — '
      'appelez signInAnonymously() avant cette fonction';
  END IF;

  -- Chercher l'utilisateur opérateur existant pour cet aérodrome + rôle
  SELECT id INTO v_user_id
  FROM utilisateurs
  WHERE aerodrome_id = p_aerodrome_id
    AND "role"       = p_role
    AND statut       = 'actif'
  LIMIT 1;

  IF v_user_id IS NOT NULL THEN
    -- ── Utilisateur existant : lier le nouvel auth_id ────────
    UPDATE utilisateurs
    SET auth_id    = v_auth_id,
        last_login = NOW(),
        updated_at = NOW(),
        nom        = CASE WHEN p_nom    <> '' THEN p_nom    ELSE nom    END,
        prenom     = CASE WHEN p_prenom <> '' THEN p_prenom ELSE prenom END
    WHERE id = v_user_id;

  ELSE
    -- ── Pas d'utilisateur : en créer un ─────────────────────
    INSERT INTO utilisateurs(
      id,                auth_id,    email,       identifiant,
      nom,               prenom,     "role",      aerodrome_id,
      statut,            notifications_email,      notifications_sms,
      force_pwd_change,  created_at, updated_at
    )
    VALUES (
      gen_random_uuid(), v_auth_id,  p_email,     p_identifiant,
      p_nom,             p_prenom,   p_role,       p_aerodrome_id,
      'actif',           false,       false,
      false,             NOW(),       NOW()
    )
    RETURNING id INTO v_user_id;
  END IF;

  -- Retourner toutes les colonnes de l'utilisateur en JSONB
  SELECT to_jsonb(u) INTO v_result
  FROM utilisateurs u
  WHERE u.id = v_user_id;

  RETURN v_result;
END;
$$;

-- Autoriser les utilisateurs authentifiés (y compris anonymes) à appeler
GRANT EXECUTE ON FUNCTION upsert_operator_by_code TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 15.B Rappel : activer "Anonymous sign-ins" dans Supabase
-- Dashboard → Authentication → Providers → Anonymous → Enable
-- ─────────────────────────────────────────────────────────────

-- ============================================================
-- FIN SECTION 15 — Portail exploitant
-- ============================================================

-- ============================================================
-- SECTION 16 — WORKFLOW INSTRUCTEUR SUR EXEMPTIONS
-- Colonnes ajoutées pour le processus :
--   exploitant soumet → ANACIM accuse réception → instruction
--   → décision (favorable / à réviser / défavorable)
-- ============================================================

DO $$ BEGIN
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS workflow_statut          text;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS avis_final               text;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS inspecteur_commentaires  text;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS inspecteur_fichiers      jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_accuse_reception    timestamptz;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS date_decision            timestamptz;
  -- Équipe d'instruction désignée une fois (chef pilote + externes).
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS responsable_id          uuid;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS equipe_ids              jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS chef_id                 uuid;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS externes                jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS assigne_le              timestamptz;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS assigne_par             text;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS valide_par              uuid;
  ALTER TABLE exemptions ADD COLUMN IF NOT EXISTS transmis_exploitant_le  timestamptz;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

COMMENT ON COLUMN exemptions.workflow_statut         IS 'en_attente | accuse | en_cours — étape workflow instructeur';
COMMENT ON COLUMN exemptions.avis_final              IS 'favorable | a_reviser | defavorable — décision finale';
COMMENT ON COLUMN exemptions.inspecteur_commentaires IS 'Avis et observations de l''inspecteur';
COMMENT ON COLUMN exemptions.inspecteur_fichiers     IS 'Fichiers joints par l''inspecteur [{nom, url}]';
COMMENT ON COLUMN exemptions.date_accuse_reception   IS 'Date de l''accusé réception par l''inspecteur';
COMMENT ON COLUMN exemptions.date_decision           IS 'Date de la décision finale';

-- ============================================================
-- FIN SECTION 16 — Workflow instructeur exemptions
-- ============================================================

-- ============================================================
-- SECTION 17 — NETTOYAGE FICHIERS ORPHELINS (2026-06-22)
-- Fichiers supprimés (plus importés depuis la refonte UI) :
--   components/modules/certification/CertDashboard.tsx
--   components/modules/homologation/HomoDashboard.tsx
-- Les KPIs sont désormais intégrés directement dans
-- CertificationModule.tsx et HomologationModule.tsx.
-- ✅ Aucune modification DB — documentation uniquement
-- ============================================================

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/12_analyses_amdec_fta.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 12/18 : Checklist templates, AMDEC et FTA (sections 18 ? 20)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 18 — CHECKLIST TEMPLATES (2026-07-29)
-- Templates maîtres importés depuis les modèles Word ANACIM
-- (IT, SOP, QSC, SGS, validation de site).
-- L'IA n'est plus utilisée pour générer la baseline ;
-- les templates officiels sont la source de vérité.
-- ============================================================

CREATE TABLE IF NOT EXISTS checklist_templates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type              text        NOT NULL CHECK (type IN ('IT', 'SOP', 'QSC', 'SGS', 'VALIDATION_SITE', 'HMG', 'COP', 'AUT')),
  code              text        NOT NULL,
  nom               text        NOT NULL,
  version           text        NOT NULL DEFAULT '1.0',
  edition_date      text,
  source_fichier    text,
  fichier_url       text,
  description       text,
  portee            text[]      NOT NULL DEFAULT '{}',
  type_entite_cible text        NOT NULL DEFAULT 'aerodrome' CHECK (type_entite_cible IN ('aerodrome', 'helistation', 'mixte', 'tous')),
  sous_type_entite  text        CHECK (sous_type_entite IN ('helistation_surface', 'helistation_mer', 'heliplateforme')),
  etat              text        NOT NULL DEFAULT 'brouillon' CHECK (etat IN ('brouillon', 'publie', 'archive')),
  categorie         text        NOT NULL DEFAULT 'autres' CHECK (categorie IN ('homologation', 'certification', 'surveillance_continue', 'validation_site', 'autres')),
  regime            text        NOT NULL DEFAULT 'tous' CHECK (regime IN ('certifie', 'homologue', 'tous')),
  hierarchie        jsonb       NOT NULL DEFAULT '[]'::jsonb,
  metadonnees       jsonb       DEFAULT '{}'::jsonb,
  actif             boolean     NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

-- Rattrapage pour bases existantes créées par une version antérieure
-- (la table peut déjà exister SANS ces colonnes) : CREATE TABLE IF NOT
-- EXISTS ne modifie pas une table existante, il faut donc les ajouter.
-- Idempotent : sans effet si la colonne existe déjà.
ALTER TABLE checklist_templates DROP CONSTRAINT IF EXISTS checklist_templates_type_check;
ALTER TABLE checklist_templates ADD CONSTRAINT checklist_templates_type_check
  CHECK (type IN ('IT', 'SOP', 'QSC', 'SGS', 'VALIDATION_SITE', 'HMG', 'COP', 'AUT'));

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS categorie text
  NOT NULL DEFAULT 'autres'
  CHECK (categorie IN ('homologation', 'certification', 'surveillance_continue', 'validation_site', 'autres'));

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS regime text
  NOT NULL DEFAULT 'tous'
  CHECK (regime IN ('certifie', 'homologue', 'tous'));

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE checklist_templates ADD COLUMN IF NOT EXISTS sous_type_entite text
  CHECK (sous_type_entite IN ('helistation_surface', 'helistation_mer', 'heliplateforme'));

COMMENT ON COLUMN checklist_templates.sous_type_entite IS 'Sous-type hélistation quand type_entite_cible = helistation : helistation_surface | helistation_mer | heliplateforme';

-- Unicité : un seul template ACTIF par (type, code) — les versions
-- précédentes passent etat='archive' et conservent leur historique.
-- Remplace la contrainte UNIQUE(type, code, version) d'origine.
ALTER TABLE checklist_templates DROP CONSTRAINT IF EXISTS uq_checklist_template;
CREATE UNIQUE INDEX IF NOT EXISTS uq_checklist_template_active
  ON checklist_templates (type, code) WHERE actif = true;

COMMENT ON TABLE  checklist_templates              IS 'Templates maîtres de checklist importés des modèles Word ANACIM (IT, SOP, QSC, SGS, HMG, COP). Source de vérité pour la génération de checklist.';
COMMENT ON COLUMN checklist_templates.type          IS 'Préfixe de code : IT=Inspection Technique (regroupe les domaines PHY, ELEC, MFP, OLS), SOP=Procédures, QSC=Surveillance Continue, SGS=PAOE, VALIDATION_SITE=Validation site, HMG=Homologation, COP=COP, AUT=Autres';
COMMENT ON COLUMN checklist_templates.code          IS 'Identifiant unique du template (type+code = clé d''unicité active). Codes par famille :
IT : un code par domaine/entité — IT_CHKLIST_PHY, IT_CHKLIST_ELEC, IT_CHKLIST_MFP, IT_CHKLIST_OLS, IT_CHKLIST_SLI, IT_CHKLIST_RA, combinés (IT_CHKLIST_ELEC_MFP), suffixe _HELI_* pour hélistation.
QSC : QSC_CERT (aérodrome certifié), QSC_HMG (aérodrome homologué), QSC_HELI_SURFACE, QSC_HELI_MER, QSC_HELI_PLATEFORME.
HMG : HMG_CHKLIST_AERO, HMG_CHKLIST_HELI_SURFACE, HMG_CHKLIST_HELI_MER, HMG_CHKLIST_HELI_PLATEFORME.
VS : VS_CHKLIST_AERO, VS_CHKLIST_HELI_SURFACE, VS_CHKLIST_HELI_MER, VS_CHKLIST_HELI_PLATEFORME.
Autres : SOP_CHKLIST_GENERAL, SGS_PAOE, COP_CHKLIST_GENERAL, AUT_*';
COMMENT ON COLUMN checklist_templates.nom           IS 'Nom lisible (ex: Caractéristiques physiques et surfaces de limitation des obstacles)';
COMMENT ON COLUMN checklist_templates.version       IS 'Version du template (ex: NOV 2025)';
COMMENT ON COLUMN checklist_templates.edition_date  IS 'Date d''édition (ex: Novembre 2025)';
COMMENT ON COLUMN checklist_templates.source_fichier IS 'Nom du fichier Word d''origine importé';
COMMENT ON COLUMN checklist_templates.fichier_url   IS 'URL du fichier source stocké dans Supabase Storage';
COMMENT ON COLUMN checklist_templates.portee         IS 'Codes domaines couverts (PHY, ELEC, MFP, OLS, OPS, SLI, SGS, OBS…)';
COMMENT ON COLUMN checklist_templates.type_entite_cible IS 'aerodrome | helistation | mixte | tous';
COMMENT ON COLUMN checklist_templates.etat           IS 'brouillon | publie | archive';
COMMENT ON COLUMN checklist_templates.categorie      IS 'Famille métier guidée à l''import : homologation | certification | surveillance_continue | validation_site | autres';
COMMENT ON COLUMN checklist_templates.regime         IS 'Régime (surveillance continue) : certifie | homologue | tous';
COMMENT ON COLUMN checklist_templates.hierarchie     IS 'Arbre complet DomaineChecklist[] au format JSON : [{id, nom, description, items, sousDomaines, …}]';
COMMENT ON COLUMN checklist_templates.metadonnees    IS 'Métadonnées additionnelles : auteur, édition, références, nb_items, nb_sections, etc.';
COMMENT ON COLUMN checklist_templates.actif          IS 'Template actif (utilisable) ou désactivé';
COMMENT ON COLUMN checklist_templates.updated_by     IS 'Utilisateur ayant effectué la dernière modification';

-- Index pour recherche rapide par type + portee
CREATE INDEX IF NOT EXISTS idx_checklist_templates_type_portee ON checklist_templates USING GIN (portee);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_type_etat   ON checklist_templates (type, etat);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_actif       ON checklist_templates (actif) WHERE actif = true;
CREATE INDEX IF NOT EXISTS idx_checklist_templates_categorie   ON checklist_templates (categorie);
CREATE INDEX IF NOT EXISTS idx_checklist_templates_regime      ON checklist_templates (regime);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION update_checklist_templates_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_checklist_templates_updated_at ON checklist_templates;
CREATE TRIGGER trg_checklist_templates_updated_at
  BEFORE UPDATE ON checklist_templates
  FOR EACH ROW
  EXECUTE FUNCTION update_checklist_templates_updated_at();

-- ── RLS ──────────────────────────────────────────────────────
ALTER TABLE checklist_templates ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  -- Lecture : tous les utilisateurs authentifiés peuvent voir les templates publiés
  CREATE POLICY checklist_templates_select
    ON checklist_templates FOR SELECT
    USING (etat = 'publie' OR etat = 'archive' OR created_by = auth.uid());
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  -- Écriture : seuls admin et inspecteur peuvent créer/modifier
  CREATE POLICY checklist_templates_insert
    ON checklist_templates FOR INSERT
    WITH CHECK (get_user_role() IN ('admin', 'inspector'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY checklist_templates_update
    ON checklist_templates FOR UPDATE
    USING (get_user_role() IN ('admin', 'inspector'))
    WITH CHECK (get_user_role() IN ('admin', 'inspector'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY checklist_templates_delete
    ON checklist_templates FOR DELETE
    USING (get_user_role() = 'admin');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Grants
GRANT SELECT ON checklist_templates TO authenticated;
GRANT INSERT, UPDATE ON checklist_templates TO authenticated;

-- ============================================================
-- FIN SECTION 18 — Checklist templates

-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE B.2 — ANALYSES (AMDEC / FTA)                     ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  SECTION 19 — AMDEC (Analyse des Modes de Défaillance)    ║
-- ║  Criticité IPR = Gravité × Probabilité × Détection        ║
-- ║  Persistée par aérodrome, reliée aux écarts/PAC (ecart_id)║
-- ╚══════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS amdec_analyses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id     UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  mode_id          TEXT NOT NULL,
  domaine          TEXT NOT NULL,
  systeme          TEXT NOT NULL,
  equipement       TEXT NOT NULL DEFAULT '',
  mode_defaillance TEXT NOT NULL,
  effet            TEXT NOT NULL DEFAULT '',
  cause            TEXT NOT NULL DEFAULT '',
  detection        TEXT NOT NULL DEFAULT '',
  gravite          TEXT NOT NULL CHECK (gravite IN ('A','B','C','D','E')),
  probabilite      INTEGER NOT NULL DEFAULT 3 CHECK (probabilite BETWEEN 1 AND 5),
  detection_score  INTEGER NOT NULL DEFAULT 3 CHECK (detection_score BETWEEN 1 AND 5),
  ipr              INTEGER NOT NULL DEFAULT 0,
  niveau           TEXT NOT NULL DEFAULT 'faible' CHECK (niveau IN ('critique','eleve','moyen','faible')),
  statut           TEXT NOT NULL DEFAULT 'a_analyser' CHECK (statut IN ('a_analyser','analyse','surveille','corrige')),
  ecart_id         UUID REFERENCES ecarts(id) ON DELETE SET NULL,
  observations     TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_amdec_aerodrome ON amdec_analyses(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_amdec_domaine ON amdec_analyses(aerodrome_id, domaine);
CREATE INDEX IF NOT EXISTS idx_amdec_niveau ON amdec_analyses(statut, niveau);

ALTER TABLE amdec_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "amdec_select" ON amdec_analyses;
CREATE POLICY "amdec_select" ON amdec_analyses
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "amdec_write" ON amdec_analyses;
CREATE POLICY "amdec_write" ON amdec_analyses
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Grants
GRANT SELECT ON amdec_analyses TO authenticated;
GRANT INSERT, UPDATE, DELETE ON amdec_analyses TO authenticated;

-- ============================================================
-- FIN SECTION 19 — AMDEC
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗
-- ║  SECTION 20 — FTA (Fault Tree Analysis / Arbre de         ║
-- ║  Défaillance)                                             ║
-- ║  Analyse causale top-down des événements (portes ET/OU)   ║
-- ╚══════════════════════════════════════════════════════════╝

CREATE TABLE IF NOT EXISTS fta_analyses (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evenement_id        UUID NOT NULL REFERENCES evenements_securite(id) ON DELETE CASCADE,
  aerodrome_id        UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  domaine             TEXT NOT NULL DEFAULT '',
  evenement_label     TEXT NOT NULL DEFAULT '',
  template_id         TEXT NOT NULL DEFAULT 'generique',
  sommet_id           TEXT NOT NULL DEFAULT '',
  noeuds              JSONB NOT NULL DEFAULT '[]'::jsonb,
  statut              TEXT NOT NULL DEFAULT 'en_cours' CHECK (statut IN ('en_cours','termine')),
  probabilite_sommet  REAL NOT NULL DEFAULT 0,
  nb_coupes_minimales INTEGER NOT NULL DEFAULT 0,
  causes_identifiees  TEXT[] NOT NULL DEFAULT '{}'::text[],
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fta_evenement ON fta_analyses(evenement_id);
CREATE INDEX IF NOT EXISTS idx_fta_aerodrome ON fta_analyses(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_fta_domaine ON fta_analyses(aerodrome_id, domaine);

ALTER TABLE fta_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fta_select" ON fta_analyses;
CREATE POLICY "fta_select" ON fta_analyses
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "fta_write" ON fta_analyses;
CREATE POLICY "fta_write" ON fta_analyses
  FOR ALL USING (get_user_role() IN ('admin','inspector'));

-- Grants
GRANT SELECT ON fta_analyses TO authenticated;
GRANT INSERT, UPDATE, DELETE ON fta_analyses TO authenticated;

-- ============================================================
-- FIN SECTION 20 — FTA
-- ============================================================


-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE B.3 — IA & PERSISTANCE                           ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/13_aerorisq_langage_suivi.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 13/18 : AERORISQ langage clair, inspecteur virtuel et demandes d?acc?s (sections 21 ? 23)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 21 — AERORISQ : LANGAGE CLAIR & ENTRAÎNEMENT (2026-08-04)
-- Persiste les échanges « langage clair » IA affichés sur les vues
-- exploitant / DG (texte + contexte chiffré + fallback + vote) et
-- alimente le dataset d'entraînement quotidien de l'IA maison AERORISQ.
-- Table 1 : ia_langage_clair — chaque texte affiché (dédoublonné par
--           (module, texte_hash) ; un vote met à jour la ligne).
-- Table 2 : ia_training_dataset — exemples validés (vote up, non-fallback).
-- Table 3 : ia_training_logs — journal des runs du cron quotidien.
-- ============================================================

CREATE TABLE IF NOT EXISTS ia_langage_clair (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module      text NOT NULL,
  texte_hash  text NOT NULL,
  aerodrome_id text,
  contexte    jsonb,
  texte       text NOT NULL,
  fallback_ia boolean NOT NULL DEFAULT false,
  vote        text CHECK (vote IN ('up', 'down')),
  user_id     text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, texte_hash)
);

CREATE TABLE IF NOT EXISTS ia_training_dataset (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module      text NOT NULL,
  texte_hash  text NOT NULL,
  contexte    jsonb,
  texte       text NOT NULL,
  fallback_ia boolean NOT NULL DEFAULT false,
  vote        text CHECK (vote IN ('up', 'down')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, texte_hash)
);

CREATE TABLE IF NOT EXISTS ia_training_logs (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type     text NOT NULL,
  resume   jsonb,
  run_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_langage_clair_module  ON ia_langage_clair (module);
CREATE INDEX IF NOT EXISTS idx_ia_langage_clair_created ON ia_langage_clair (created_at);
CREATE INDEX IF NOT EXISTS idx_ia_training_logs_type    ON ia_training_logs (type, run_at);

-- 2026-10-06 — RLS sur les tables ia_*/ml_samples : sans RLS, la clé anon
-- (publique, dans le client) permettait LECTURE + ÉCRITURE + SUPPRESSION —
-- soit un empoisonnement du dataset d'entraînement (textes injectés dans les
-- futurs few-shot/Modelfile) et un effacement silencieux.
-- LOT 0 SÉCURITÉ (2026-12) : la lecture publique `USING (true)` est remplacée
-- par une lecture réservée au rôle `authenticated`. Les lectures dashboard
-- passent par le client Supabase connecté (JWT) ou par la route serveur
-- protégée /api/ia/apprentissage-status (service_role). AUCUNE politique
-- d'écriture publique : seules les routes/crons service_role écrivent.
DO $$ BEGIN
  ALTER TABLE ia_langage_clair ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ia_training_dataset ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ia_training_logs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ml_samples ENABLE ROW LEVEL SECURITY;
END $$;

DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_langage_clair;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_langage_clair;
CREATE POLICY "ia_lecture_authentifiee" ON ia_langage_clair FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_training_dataset;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_training_dataset;
CREATE POLICY "ia_lecture_authentifiee" ON ia_training_dataset FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_publique" ON ia_training_logs;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ia_training_logs;
CREATE POLICY "ia_lecture_authentifiee" ON ia_training_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ia_lecture_publique" ON ml_samples;
DROP POLICY IF EXISTS "ia_lecture_authentifiee" ON ml_samples;
CREATE POLICY "ia_lecture_authentifiee" ON ml_samples FOR SELECT TO authenticated USING (true);

-- ============================================================
-- SECTION 22 — INSPECTEUR VIRTUEL : SUIVI ML (2026-08-04)
-- Suivi acceptation / correction / rejet par capacité + maturité
-- ============================================================

CREATE TABLE IF NOT EXISTS inspecteur_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Capacité de l'inspecteur virtuel qui a produit la suggestion
  capacite      TEXT NOT NULL CHECK (capacite IN ('checklist','ecart','rapport','certification','evenement')),

  -- Décision utilisateur sur la suggestion
  action        TEXT NOT NULL CHECK (action IN ('acceptee','corrigee','rejetee')),

  -- Contexte
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  surveillance_id UUID REFERENCES surveillances(id) ON DELETE SET NULL,
  user_id       UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- qui a réagi

  -- Confiance affichée au moment de la suggestion
  confiance     NUMERIC,

  -- Flag de synchro
  synced_at     TIMESTAMPTZ
);

-- Index pour les requêtes par aérodrome + capacité
CREATE INDEX IF NOT EXISTS idx_inspecteur_feedback_aerodrome ON inspecteur_feedback(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_inspecteur_feedback_capacite ON inspecteur_feedback(capacite);
CREATE INDEX IF NOT EXISTS idx_inspecteur_feedback_user ON inspecteur_feedback(user_id);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION trigger_inspecteur_feedback_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inspecteur_feedback_updated_at ON inspecteur_feedback;
CREATE TRIGGER trg_inspecteur_feedback_updated_at
  BEFORE UPDATE ON inspecteur_feedback
  FOR EACH ROW EXECUTE FUNCTION trigger_inspecteur_feedback_updated_at();

-- RLS
ALTER TABLE inspecteur_feedback ENABLE ROW LEVEL SECURITY;

-- Lecture : admin, dg_anacim et inspecteurs voient tout, opérateurs leur aérodrome
DROP POLICY IF EXISTS inspecteur_feedback_select_all ON inspecteur_feedback;
CREATE POLICY inspecteur_feedback_select_all ON inspecteur_feedback
  FOR SELECT USING (
    get_user_role() IN ('admin','dg_anacim','inspector')
    OR (
      get_user_role() IN ('dg_operator','focal_operator')
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Écriture : tout utilisateur authentifié peut créer un retour
DROP POLICY IF EXISTS inspecteur_feedback_insert_all ON inspecteur_feedback;
CREATE POLICY inspecteur_feedback_insert_all ON inspecteur_feedback
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Mise à jour : seul l'auteur (id interne) ou admin peut modifier
DROP POLICY IF EXISTS inspecteur_feedback_update_owner ON inspecteur_feedback;
CREATE POLICY inspecteur_feedback_update_owner ON inspecteur_feedback
  FOR UPDATE USING (
    user_id = get_user_internal_id()
    OR get_user_role() IN ('admin','dg_anacim')
  );

-- Vue agrégée pour le tableau de bord Inspecteur Virtuel
CREATE OR REPLACE VIEW v_inspecteur_feedback_stats AS
SELECT
  aerodrome_id,
  capacite,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE action = 'acceptee') AS acceptees,
  COUNT(*) FILTER (WHERE action = 'corrigee') AS corrigees,
  COUNT(*) FILTER (WHERE action = 'rejetee') AS rejetees,
  ROUND(AVG(confiance) FILTER (WHERE confiance IS NOT NULL)) AS confiance_moyenne,
  MAX(created_at) AS dernier_retour
FROM inspecteur_feedback
GROUP BY aerodrome_id, capacite;

GRANT SELECT ON inspecteur_feedback TO authenticated;
GRANT INSERT, UPDATE ON inspecteur_feedback TO authenticated;

-- ============================================================
-- FIN SECTION 22 — INSPECTEUR VIRTUEL
-- ============================================================

-- ============================================================
-- SECTION 23 — DEMANDES D'ACCÈS PORTAIL PUBLIC
-- Table utilisée par le bouton "Demander un accès au système"
-- du dashboard Invité. Un visiteur (anonyme ou guest) soumet une
-- demande ; l'admin la consulte et la traite (création de compte)
-- depuis le module Utilisateurs.
-- ============================================================

CREATE TABLE IF NOT EXISTS demandes_acces (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Coordonnées du demandeur
  nom           TEXT NOT NULL,
  email         TEXT NOT NULL,
  structure     TEXT,          -- exploitant, société, administration…
  type_demande  TEXT NOT NULL DEFAULT 'compte' CHECK (type_demande IN ('compte','assistance','autre')),
  message       TEXT,

  -- Traitement
  statut        TEXT NOT NULL DEFAULT 'nouveau' CHECK (statut IN ('nouveau','en_traitement','traitee','rejetee')),
  traitee_par   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  traitee_le    TIMESTAMPTZ,
  note_traitement TEXT
);

-- Index pour le tri par statut / date
CREATE INDEX IF NOT EXISTS idx_demandes_acces_statut ON demandes_acces(statut);
CREATE INDEX IF NOT EXISTS idx_demandes_acces_created ON demandes_acces(created_at);

-- Trigger updated_at
CREATE OR REPLACE FUNCTION trigger_demandes_acces_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_demandes_acces_updated_at ON demandes_acces;
CREATE TRIGGER trg_demandes_acces_updated_at
  BEFORE UPDATE ON demandes_acces
  FOR EACH ROW EXECUTE FUNCTION trigger_demandes_acces_updated_at();

-- RLS
ALTER TABLE demandes_acces ENABLE ROW LEVEL SECURITY;

-- Lecture : admin, dg_anacim, inspector voient toutes les demandes
DROP POLICY IF EXISTS demandes_acces_select ON demandes_acces;
CREATE POLICY demandes_acces_select ON demandes_acces
  FOR SELECT USING (
    get_user_role() IN ('admin','dg_anacim','inspector')
  );

-- Insertion : tout visiteur (anonyme ou authentifié) peut soumettre une demande
DROP POLICY IF EXISTS demandes_acces_insert ON demandes_acces;
CREATE POLICY demandes_acces_insert ON demandes_acces
  FOR INSERT WITH CHECK (
    auth.role() IN ('authenticated','anon','service_role')
  );

-- Mise à jour : admin / dg_anacim peuvent traiter
DROP POLICY IF EXISTS demandes_acces_update ON demandes_acces;
CREATE POLICY demandes_acces_update ON demandes_acces
  FOR UPDATE USING (
    get_user_role() IN ('admin','dg_anacim')
  );

GRANT SELECT ON demandes_acces TO authenticated;
GRANT INSERT ON demandes_acces TO authenticated, anon;

-- ============================================================
-- FIN SECTION 23 — DEMANDES D'ACCÈS PORTEIL PUBLIC
-- ============================================================

-- ╔══════════════════════════════════════════════════════════╗

-- ============================================================
-- SOURCE: supabase/sql/14_boucle_apprentissage.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 14/18 : Boucle d?apprentissage AERORISQ (section 24)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- ║  SECTION 24 — BOUCLE D'APPRENTISSAGE AERORISQ            ║
-- ║  Rattrapage des migrations 2026-07-08 → 2026-08-25       ║
-- ║                                                          ║
-- ║  24.A  ia_model_state        — poids des modèles ML      ║
-- ║  24.B  ia_feedback           — votes utilisateurs         ║
-- ║  24.C  ia_thresholds         — seuils dynamiques          ║
-- ║  24.D  ia_decisions          — historique décisions       ║
-- ║  24.E  decision outcomes     — évaluation auto 6 mois     ║
-- ║  24.F  ia_bayes_network_state— réseau bayésien causal    ║
-- ║  24.G  ml_samples            — échantillons ML terrain    ║
-- ╚══════════════════════════════════════════════════════════╝

-- ------------------------------------------------------------
-- 24.A — TABLE ia_model_state
-- Persistance durable des modèles entraînés (Bayesian, LSTM, XGBoost, RF, Ensemble)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_model_state (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Clé unique : modèle + aérodrome (optionnel)
  model_name    TEXT NOT NULL,
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,

  -- Version du modèle
  version       INTEGER NOT NULL DEFAULT 1,

  -- Poids et paramètres (JSON)
  weights       JSONB NOT NULL DEFAULT '{}',
  biases        JSONB NOT NULL DEFAULT '{}',

  -- Métriques
  total_feedbacks  INTEGER NOT NULL DEFAULT 0,
  accuracy_history  JSONB NOT NULL DEFAULT '[]',
  learning_rate    NUMERIC NOT NULL DEFAULT 0.05,

  -- Données spécifiques au modèle (ex: aerodrome_specific pour Bayesian)
  model_data    JSONB NOT NULL DEFAULT '{}',

  -- Flag actif
  actif         BOOLEAN NOT NULL DEFAULT true,

  UNIQUE(model_name, aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_ia_model_state_model ON ia_model_state(model_name);
CREATE INDEX IF NOT EXISTS idx_ia_model_state_aerodrome ON ia_model_state(aerodrome_id);

CREATE OR REPLACE FUNCTION trigger_ia_model_state_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_model_state_updated_at ON ia_model_state;
CREATE TRIGGER trg_ia_model_state_updated_at
  BEFORE UPDATE ON ia_model_state
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_model_state_updated_at();

ALTER TABLE ia_model_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_model_state_select_all ON ia_model_state;
CREATE POLICY ia_model_state_select_all ON ia_model_state
  FOR SELECT USING (get_user_role() IN ('admin','super_admin','inspector','focal_operator'));

DROP POLICY IF EXISTS ia_model_state_insert_admin ON ia_model_state;
CREATE POLICY ia_model_state_insert_admin ON ia_model_state
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','super_admin'));

DROP POLICY IF EXISTS ia_model_state_update_admin ON ia_model_state;
CREATE POLICY ia_model_state_update_admin ON ia_model_state
  FOR UPDATE USING (get_user_role() IN ('admin','super_admin'));

-- ------------------------------------------------------------
-- 24.B — TABLE ia_feedback + vue d'agrégation
-- Apprentissage continu AERORISQ : votes des engines décisionnels
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Engine qui a produit la décision
  engine_type   TEXT NOT NULL CHECK (engine_type IN ('riskProfile','compliance','recommendation','certificate','team')),

  -- Contexte
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  planning_id   UUID REFERENCES plannings(id) ON DELETE SET NULL,
  surveillance_id UUID REFERENCES surveillances(id) ON DELETE SET NULL,
  user_id       UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,  -- qui a voté

  -- Décision originale
  decision_type TEXT NOT NULL,
  decision_data JSONB DEFAULT '{}',

  -- Feedback
  vote          TEXT NOT NULL CHECK (vote IN ('pertinent','non_pertinent','partiellement')),
  commentaire   TEXT,

  -- Flag de synchro
  synced_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ia_feedback_aerodrome ON ia_feedback(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_ia_feedback_engine ON ia_feedback(engine_type);
CREATE INDEX IF NOT EXISTS idx_ia_feedback_user ON ia_feedback(user_id);

-- 2026-10-08 — engine_type 'aerodromeEnrichment' manquant : le code
-- (EngineType, engineFeedback) l'émet depuis le formulaire aérodrome mais le
-- CHECK le rejetait, tuant tout le batch syncIAFeedbacks (upsert atomique).
-- À appliquer dans Supabase.
ALTER TABLE ia_feedback DROP CONSTRAINT IF EXISTS ia_feedback_engine_type_check;
ALTER TABLE ia_feedback ADD CONSTRAINT ia_feedback_engine_type_check CHECK (engine_type IN (
  'riskProfile','compliance','recommendation','certificate','team','aerodromeEnrichment'
));

CREATE OR REPLACE FUNCTION trigger_ia_feedback_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_feedback_updated_at ON ia_feedback;
CREATE TRIGGER trg_ia_feedback_updated_at
  BEFORE UPDATE ON ia_feedback
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_feedback_updated_at();

ALTER TABLE ia_feedback ENABLE ROW LEVEL SECURITY;

-- Lecture : admin et inspecteurs voient tout, operateurs voient leur aérodrome
DROP POLICY IF EXISTS ia_feedback_select_all ON ia_feedback;
CREATE POLICY ia_feedback_select_all ON ia_feedback
  FOR SELECT USING (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Écriture : tout utilisateur authentifié peut créer un feedback
DROP POLICY IF EXISTS ia_feedback_insert_all ON ia_feedback;
CREATE POLICY ia_feedback_insert_all ON ia_feedback
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Mise à jour : seul l'auteur ou admin peut modifier
DROP POLICY IF EXISTS ia_feedback_update_owner ON ia_feedback;
CREATE POLICY ia_feedback_update_owner ON ia_feedback
  FOR UPDATE USING (
    user_id = auth.uid()
    OR get_user_role() IN ('admin','super_admin')
  );

-- Vue aggrégée pour le tableau de bord AERORISQ
CREATE OR REPLACE VIEW v_ia_feedback_stats AS
SELECT
  aerodrome_id,
  engine_type,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE vote = 'pertinent') AS pertinents,
  CASE WHEN COUNT(*) > 0
    THEN ROUND(COUNT(*) FILTER (WHERE vote = 'pertinent')::numeric / COUNT(*) * 100)
    ELSE 0
  END AS taux_pertinence,
  MAX(created_at) AS dernier_feedback
FROM ia_feedback
GROUP BY aerodrome_id, engine_type;

-- ------------------------------------------------------------
-- 24.C — TABLE ia_thresholds — seuils dynamiques persistés
-- Chargés par le cron recalculate-risk avant calculateGlobalScore()
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_thresholds (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  parametre     TEXT NOT NULL UNIQUE,
  valeur        NUMERIC NOT NULL,
  engine        TEXT NOT NULL DEFAULT 'recommendation',
  raison        TEXT,
  actif         BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS idx_ia_thresholds_engine ON ia_thresholds(engine);
CREATE INDEX IF NOT EXISTS idx_ia_thresholds_actif ON ia_thresholds(actif);

CREATE OR REPLACE FUNCTION trigger_ia_thresholds_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_thresholds_updated_at ON ia_thresholds;
CREATE TRIGGER trg_ia_thresholds_updated_at
  BEFORE UPDATE ON ia_thresholds
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_thresholds_updated_at();

ALTER TABLE ia_thresholds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_thresholds_select_all ON ia_thresholds;
CREATE POLICY ia_thresholds_select_all ON ia_thresholds
  FOR SELECT USING (get_user_role() IN ('admin','super_admin','inspector','focal_operator'));

DROP POLICY IF EXISTS ia_thresholds_insert_admin ON ia_thresholds;
CREATE POLICY ia_thresholds_insert_admin ON ia_thresholds
  FOR INSERT WITH CHECK (get_user_role() IN ('admin','super_admin'));

DROP POLICY IF EXISTS ia_thresholds_update_admin ON ia_thresholds;
CREATE POLICY ia_thresholds_update_admin ON ia_thresholds
  FOR UPDATE USING (get_user_role() IN ('admin','super_admin'));

-- ------------------------------------------------------------
-- 24.D — TABLE ia_decisions — historique des décisions AERORISQ
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_decisions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  type          TEXT NOT NULL CHECK (type IN ('recommendation','certificat','declencheur','type_suggestion')),
  date_decision TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Décision originale
  recommendation_action TEXT,
  recommendation_type   TEXT,
  recommendation_urgence TEXT,
  certificat_action     TEXT,
  declencheur_type      TEXT,
  suggestion_type       TEXT,
  suggestion_confiance  NUMERIC,

  -- Suivi
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','applied','dismissed','expired')),
  effectiveness TEXT NOT NULL DEFAULT 'non_evalue' CHECK (effectiveness IN ('efficace','partiel','inefficace','non_evalue')),
  applied_at    TIMESTAMPTZ,
  commentaire   TEXT,

  -- Confiance mesurée à l'instant de la décision
  confiance     NUMERIC DEFAULT 50
);

CREATE INDEX IF NOT EXISTS idx_ia_decisions_aerodrome ON ia_decisions(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_ia_decisions_status ON ia_decisions(status);
CREATE INDEX IF NOT EXISTS idx_ia_decisions_type ON ia_decisions(type);

CREATE OR REPLACE FUNCTION trigger_ia_decisions_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ia_decisions_updated_at ON ia_decisions;
CREATE TRIGGER trg_ia_decisions_updated_at
  BEFORE UPDATE ON ia_decisions
  FOR EACH ROW EXECUTE FUNCTION trigger_ia_decisions_updated_at();

ALTER TABLE ia_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ia_decisions_select_all ON ia_decisions;
CREATE POLICY ia_decisions_select_all ON ia_decisions
  FOR SELECT USING (
    -- Rôles réels en base : 'inspector' / 'focal_operator' (jamais 'inspecteur',
    -- qui ne matchait aucune ligne). Les inspecteurs sont nationaux ; un
    -- exploitant ne voit que son aérodrome (via auth_id, jamais id = auth.uid()).
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS ia_decisions_insert_all ON ia_decisions;
CREATE POLICY ia_decisions_insert_all ON ia_decisions
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS ia_decisions_update_owner ON ia_decisions;
CREATE POLICY ia_decisions_update_owner ON ia_decisions
  FOR UPDATE
  USING (
    -- Sans ce droit, checklistFeedbackEngine (créer → appliquer → évaluer)
    -- voyait ses UPDATE ignorés en silence quand la checklist était signée
    -- par un inspecteur : aucune décision n'était évaluée.
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  )
  WITH CHECK (
    get_user_role() IN ('admin','super_admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Vue agrégée : taux d'application et d'efficacité par aérodrome
CREATE OR REPLACE VIEW v_ia_decision_stats AS
SELECT
  aerodrome_id,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE status = 'applied') AS appliquees,
  COUNT(*) FILTER (WHERE effectiveness = 'efficace') AS efficaces,
  CASE WHEN COUNT(*) > 0
    THEN ROUND(COUNT(*) FILTER (WHERE status = 'applied')::numeric / COUNT(*) * 100)
    ELSE 0
  END AS taux_application,
  CASE WHEN COUNT(*) FILTER (WHERE status = 'applied') > 0
    THEN ROUND(COUNT(*) FILTER (WHERE effectiveness = 'efficace')::numeric / COUNT(*) FILTER (WHERE status = 'applied') * 100)
    ELSE 0
  END AS taux_efficacite,
  MAX(created_at) AS derniere_decision
FROM ia_decisions
GROUP BY aerodrome_id;

-- ------------------------------------------------------------
-- 24.E — DECISION OUTCOMES : évaluation automatique des décisions
-- Relie chaque décision → évolution du score 6 mois après
-- Boucle d'apprentissage décision → outcome
-- ------------------------------------------------------------

-- Colonnes de suivi d'évolution à ia_decisions
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_before       NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_after_3m     NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_after_6m     NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_delta_6m     NUMERIC;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS score_tendance_at_outcome TEXT;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS evaluated_at       TIMESTAMPTZ;
ALTER TABLE ia_decisions ADD COLUMN IF NOT EXISTS auto_evaluated     BOOLEAN DEFAULT false;

-- TABLE score_history (si pas déjà créée ailleurs)
CREATE TABLE IF NOT EXISTS score_history (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id  UUID REFERENCES aerodromes(id) ON DELETE CASCADE,
  score_global  NUMERIC NOT NULL,
  c1            NUMERIC,
  c2            NUMERIC,
  c3            NUMERIC,
  c4            NUMERIC,
  c5            NUMERIC,
  niveau        TEXT,
  tendance      TEXT,
  computed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_score_history_aerodrome ON score_history(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_score_history_computed ON score_history(aerodrome_id, computed_at);

-- RLS score_history — sans policy d'écriture, tout insert client renvoie 403
-- et l'historique n'est alimenté que par le cron (service_role).
ALTER TABLE score_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "score_history_select" ON score_history;
CREATE POLICY "score_history_select" ON score_history
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','inspector','dg_anacim','dg_operator')
      OR aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "score_history_write" ON score_history;
CREATE POLICY "score_history_write" ON score_history
  FOR ALL USING (
    get_user_role() IN ('admin','inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

-- Fonction d'évaluation automatique
CREATE OR REPLACE FUNCTION evaluate_decision_outcomes()
RETURNS TABLE (
  decision_id       UUID,
  aerodrome_id      UUID,
  score_before      NUMERIC,
  score_after_6m    NUMERIC,
  delta             NUMERIC,
  effectiveness     TEXT
) AS $$
DECLARE
  rec RECORD;
  v_score_before NUMERIC;
  v_score_after_6m NUMERIC;
  v_score_after_3m NUMERIC;
  v_tendance TEXT;
  v_delta NUMERIC;
  v_effectiveness TEXT;
BEGIN
  FOR rec IN
    SELECT d.id, d.aerodrome_id, d.date_decision
    FROM ia_decisions d
    WHERE d.evaluated_at IS NULL
      AND d.date_decision <= NOW() - INTERVAL '6 months'
      AND d.status IN ('applied', 'pending')
    ORDER BY d.date_decision
  LOOP
    -- Score à la date de la décision (score_history le plus proche avant la décision)
    SELECT sh.score_global INTO v_score_before
    FROM score_history sh
    WHERE sh.aerodrome_id = rec.aerodrome_id
      AND sh.computed_at <= rec.date_decision
    ORDER BY sh.computed_at DESC
    LIMIT 1;

    -- Score 3 mois après la décision
    SELECT sh.score_global INTO v_score_after_3m
    FROM score_history sh
    WHERE sh.aerodrome_id = rec.aerodrome_id
      AND sh.computed_at >= rec.date_decision + INTERVAL '3 months'
      AND sh.computed_at <= rec.date_decision + INTERVAL '4 months'
    ORDER BY sh.computed_at ASC
    LIMIT 1;

    -- Score 6 mois après la décision (fenêtre 5-8 mois)
    SELECT sh.score_global, sh.tendance INTO v_score_after_6m, v_tendance
    FROM score_history sh
    WHERE sh.aerodrome_id = rec.aerodrome_id
      AND sh.computed_at >= rec.date_decision + INTERVAL '5 months'
      AND sh.computed_at <= rec.date_decision + INTERVAL '8 months'
    ORDER BY sh.computed_at ASC
    LIMIT 1;

    -- Si pas de score 6 mois après, prendre le dernier score disponible
    IF v_score_after_6m IS NULL THEN
      SELECT sh.score_global, sh.tendance INTO v_score_after_6m, v_tendance
      FROM score_history sh
      WHERE sh.aerodrome_id = rec.aerodrome_id
      ORDER BY sh.computed_at DESC
      LIMIT 1;
    END IF;

    -- Calculer le delta et l'effectiveness
    IF v_score_before IS NOT NULL AND v_score_after_6m IS NOT NULL THEN
      v_delta := v_score_after_6m - v_score_before;

      IF v_delta > 5 THEN
        v_effectiveness := 'efficace';
      ELSIF v_delta >= -5 THEN
        v_effectiveness := 'partiel';
      ELSE
        v_effectiveness := 'inefficace';
      END IF;

      -- Mettre à jour la décision
      UPDATE ia_decisions
      SET
        score_before = v_score_before,
        score_after_3m = v_score_after_3m,
        score_after_6m = v_score_after_6m,
        score_delta_6m = v_delta,
        score_tendance_at_outcome = v_tendance,
        effectiveness = v_effectiveness,
        evaluated_at = NOW(),
        auto_evaluated = true
      WHERE id = rec.id;

      decision_id := rec.id;
      aerodrome_id := rec.aerodrome_id;
      score_before := v_score_before;
      score_after_6m := v_score_after_6m;
      delta := v_delta;
      effectiveness := v_effectiveness;
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Vue : bilan des outcomes par aérodrome
CREATE OR REPLACE VIEW v_decision_outcome_stats AS
SELECT
  d.aerodrome_id,
  COUNT(*) AS total_evaluees,
  COUNT(*) FILTER (WHERE d.effectiveness = 'efficace') AS efficaces,
  COUNT(*) FILTER (WHERE d.effectiveness = 'partiel') AS partielles,
  COUNT(*) FILTER (WHERE d.effectiveness = 'inefficace') AS inefficaces,
  ROUND(AVG(d.score_delta_6m) FILTER (WHERE d.score_delta_6m IS NOT NULL), 1) AS delta_moyen,
  MAX(d.evaluated_at) AS derniere_evaluation
FROM ia_decisions d
WHERE d.auto_evaluated = true
GROUP BY d.aerodrome_id;

-- ------------------------------------------------------------
-- 24.F — TABLE ia_bayes_network_state
-- État du réseau bayésien causal par aérodrome et domaine bow-tie.
-- Supabase est l'autorité unique. IndexedDB sert de cache de lecture.
-- Chaque ligne = les CPT (observations incluses) d'un réseau pour un couple.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ia_bayes_network_state (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  bow_tie_domaine TEXT NOT NULL,
  noeuds JSONB NOT NULL DEFAULT '[]'::jsonb,
  nb_observations_total INTEGER NOT NULL DEFAULT 0,
  derniere_maj TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Une seule ligne par couple (aerodrome, domaine)
  CONSTRAINT uq_aerodrome_domaine UNIQUE (aerodrome_id, bow_tie_domaine)
);

-- Index pour chargement rapide par aérodrome
CREATE INDEX IF NOT EXISTS idx_bayes_network_aerodrome ON ia_bayes_network_state(aerodrome_id);

-- Index pour les mises à jour récentes
CREATE INDEX IF NOT EXISTS idx_bayes_network_maj ON ia_bayes_network_state(derniere_maj DESC);

COMMENT ON TABLE ia_bayes_network_state IS 'État persistant du réseau bayésien causal (CPT + observations) par aérodrome/domaine';
COMMENT ON COLUMN ia_bayes_network_state.noeuds IS 'JSON : tableau BayesNode[] avec les CPT complètes (table + observations)';
COMMENT ON COLUMN ia_bayes_network_state.nb_observations_total IS 'Somme de toutes les observations sur tous les nœuds, utilisée pour calculer la confiance';

-- ------------------------------------------------------------
-- 24.G — TABLE ml_samples — échantillons ML labellisés terrain
-- Chaque signature de checklist crée un échantillon :
--   features = profil de risque AVANT inspection (prédiction formule)
--   label    = conformité réellement constatée (taux SA/NS → niveau)
-- Matière première des modèles ML (Random Forest navigateur aujourd'hui,
-- XGBoost/fine-tuning serveur demain).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_samples (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    text NOT NULL,
  surveillance_id text NOT NULL,
  features        jsonb NOT NULL,
  label           text NOT NULL CHECK (label IN ('critique', 'eleve', 'moyen', 'faible')),
  label_source    text NOT NULL DEFAULT 'terrain',
  contexte        jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (surveillance_id, aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_ml_samples_aero    ON ml_samples (aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_ml_samples_created ON ml_samples (created_at);

-- ------------------------------------------------------------
-- 24.H — TABLE prediction_suivi — prédictions 3m/6m à vérifier
-- Chaque recalcul (cron recalculate-risk) enregistre ses prédictions ;
-- le cron evaluer-predictions compare au score réel (score_history) une fois
-- l'horizon atteint et publie MAE/biais dans ia_thresholds (pred_mae_3m,
-- pred_biais_3m, pred_mae_6m, pred_biais_6m). Mesure d'abord, correction ensuite.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prediction_suivi (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id    uuid REFERENCES aerodromes(id) ON DELETE CASCADE,
  predicted_at    timestamptz NOT NULL DEFAULT now(),
  pred_3m         numeric NOT NULL,
  pred_6m         numeric NOT NULL,
  verifie_3m      boolean NOT NULL DEFAULT false,
  verifie_6m      boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prediction_suivi_aero ON prediction_suivi (aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_prediction_suivi_date ON prediction_suivi (predicted_at);

-- RLS + lecture authentifiée (LOT 0 SÉCURITÉ 2026-12) : le tableau de bord
-- d'apprentissage lit via /api/ia/apprentissage-status (serveur protégé).
ALTER TABLE prediction_suivi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "prediction_suivi_lecture_publique" ON prediction_suivi;
DROP POLICY IF EXISTS "prediction_suivi_lecture_authentifiee" ON prediction_suivi;
CREATE POLICY "prediction_suivi_lecture_authentifiee" ON prediction_suivi
  FOR SELECT TO authenticated USING (true);

-- ============================================================
-- FIN SECTION 24 — BOUCLE D'APPRENTISSAGE AERORISQ
-- ============================================================

-- ╔════════════════════════════════════════════════════════════════════════════╗
-- ║  NOTE : Fichiers migrations archivés (2026-08-25)                         ║
-- ║                                                                           ║
-- ║  Les fichiers migrations/ étaient des patches incrémentaux.               ║
-- ║  Tout est désormais consolidé dans ce fichier unique.                     ║
-- ║  → Archivés dans _archived_migrations/ (à supprimer après validation)    ║
-- ╚════════════════════════════════════════════════════════════════════════════╝


-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/15_persistance_serveur.sql
-- ============================================================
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

-- ============================================================
-- SOURCE: supabase/sql/16_calibration_parametres_carriere.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 16/18 : Feedback inspecteur, param?tres, modules, carri?re et domaines (sections 29 ? 33)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 29 — FEEDBACK INSPECTEUR & CALIBRATION DES MODÈLES (2026-12-19)
-- Remplace le stockage 100 % localStorage du Profil de Risque par une
-- persistance serveur partagée (cache local conservé hors-ligne).
--   feedback_inspecteur : précision des prédictions évaluée par les inspecteurs
--   correction_modele   : corrections de calibration appliquées par l'admin
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================

CREATE TABLE IF NOT EXISTS feedback_inspecteur (
  id              TEXT PRIMARY KEY,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id    UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  domaine         TEXT,
  type            TEXT NOT NULL DEFAULT 'prediction_3m'
                  CHECK (type IN ('prediction_3m','prediction_6m','alerte','recommandation')),
  valeur_predite  NUMERIC,
  valeur_reelle   NUMERIC,
  erreur          NUMERIC,
  commentaire     TEXT,
  inspecteur_id   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,
  submitted_at    TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS aerodrome_id UUID;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS domaine TEXT;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'prediction_3m';
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS valeur_predite NUMERIC;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS valeur_reelle NUMERIC;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS erreur NUMERIC;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS commentaire TEXT;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS inspecteur_id UUID;
ALTER TABLE feedback_inspecteur ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_feedback_inspecteur_aerodrome ON feedback_inspecteur(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_feedback_inspecteur_inspecteur ON feedback_inspecteur(inspecteur_id);
CREATE INDEX IF NOT EXISTS idx_feedback_inspecteur_submitted ON feedback_inspecteur(submitted_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_feedback_inspecteur_updated_at') THEN
    CREATE TRIGGER trg_feedback_inspecteur_updated_at
      BEFORE UPDATE ON feedback_inspecteur
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE feedback_inspecteur ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON feedback_inspecteur TO authenticated;

DROP POLICY IF EXISTS "feedback_inspecteur_select" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_select" ON feedback_inspecteur
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND (
      get_user_role() IN ('admin','super_admin','inspector','dg_anacim')
      OR (
        get_user_role() IN ('focal_operator','dg_operator','staff_operator')
        AND aerodrome_id = get_user_aerodrome_id()
      )
    )
  );

DROP POLICY IF EXISTS "feedback_inspecteur_insert" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_insert" ON feedback_inspecteur
  FOR INSERT WITH CHECK (
    get_user_role() IN ('admin','super_admin','inspector')
    AND (inspecteur_id IS NULL OR inspecteur_id = get_user_internal_id())
  );

DROP POLICY IF EXISTS "feedback_inspecteur_update" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_update" ON feedback_inspecteur
  FOR UPDATE USING (
    get_user_role() IN ('admin','super_admin')
    OR inspecteur_id = get_user_internal_id()
  );

DROP POLICY IF EXISTS "feedback_inspecteur_delete" ON feedback_inspecteur;
CREATE POLICY "feedback_inspecteur_delete" ON feedback_inspecteur
  FOR DELETE USING (get_user_role() IN ('admin','super_admin'));

CREATE TABLE IF NOT EXISTS correction_modele (
  id                TEXT PRIMARY KEY,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  aerodrome_id      UUID NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  modele            TEXT NOT NULL
                    CHECK (modele IN ('matrix','bayesian','triggers','aggravators','frequency')),
  type_correction   TEXT NOT NULL
                    CHECK (type_correction IN ('seuil','poids','vraisemblance')),
  ancienne_valeur   NUMERIC,
  nouvelle_valeur   NUMERIC,
  raison            TEXT,
  appliquee_le      TIMESTAMPTZ NOT NULL DEFAULT now(),
  appliquee_par     TEXT NOT NULL DEFAULT 'auto'
                    CHECK (appliquee_par IN ('auto','admin'))
);

ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS aerodrome_id UUID;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS modele TEXT;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS type_correction TEXT;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS ancienne_valeur NUMERIC;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS nouvelle_valeur NUMERIC;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS raison TEXT;
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS appliquee_le TIMESTAMPTZ DEFAULT now();
ALTER TABLE correction_modele ADD COLUMN IF NOT EXISTS appliquee_par TEXT DEFAULT 'auto';

CREATE INDEX IF NOT EXISTS idx_correction_modele_aerodrome ON correction_modele(aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_correction_modele_appliquee ON correction_modele(appliquee_le DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_correction_modele_updated_at') THEN
    CREATE TRIGGER trg_correction_modele_updated_at
      BEFORE UPDATE ON correction_modele
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE correction_modele ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON correction_modele TO authenticated;

DROP POLICY IF EXISTS "correction_modele_select" ON correction_modele;
CREATE POLICY "correction_modele_select" ON correction_modele
  FOR SELECT USING (get_user_role() IN ('admin','super_admin','inspector'));

DROP POLICY IF EXISTS "correction_modele_write" ON correction_modele;
CREATE POLICY "correction_modele_write" ON correction_modele
  FOR ALL USING (get_user_role() IN ('admin','super_admin'));

-- ============================================================
-- SECTION 30 — PARAMÈTRES SYSTÈME & PRÉFÉRENCES D'AFFICHAGE (2026-12-19)
--   app_settings      : réglages d'organisation (apparence, marque…),
--                        clé/valeur JSON, lecture authentifiée, écriture admin.
--   user_preferences  : préférences d'affichage par utilisateur (thème,
--                        taille, densité, animations réduites).
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================

CREATE TABLE IF NOT EXISTS app_settings (
  key          TEXT PRIMARY KEY,
  value        JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL
);

ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS value JSONB DEFAULT '{}'::jsonb;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS updated_by UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_app_settings_updated_at') THEN
    CREATE TRIGGER trg_app_settings_updated_at
      BEFORE UPDATE ON app_settings
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON app_settings TO authenticated;

DROP POLICY IF EXISTS "app_settings_select_auth" ON app_settings;
CREATE POLICY "app_settings_select_auth" ON app_settings
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "app_settings_write_admin" ON app_settings;
CREATE POLICY "app_settings_write_admin" ON app_settings
  FOR ALL USING (get_user_role() IN ('admin','super_admin'))
  WITH CHECK (get_user_role() IN ('admin','super_admin'));

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id       UUID PRIMARY KEY REFERENCES utilisateurs(id) ON DELETE CASCADE,
  preferences   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferences JSONB DEFAULT '{}'::jsonb;
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_user_preferences_updated_at') THEN
    CREATE TRIGGER trg_user_preferences_updated_at
      BEFORE UPDATE ON user_preferences
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_preferences TO authenticated;

DROP POLICY IF EXISTS "user_preferences_owner" ON user_preferences;
CREATE POLICY "user_preferences_owner" ON user_preferences
  FOR ALL USING (user_id = get_user_internal_id())
  WITH CHECK (user_id = get_user_internal_id());

-- ============================================================
-- SECTION 31 — MODULES PAR UTILISATEUR (2026-12-19)
-- Restriction des modules autorisés par le rôle d'un compte.
-- Écriture réservée à l'admin ; lecture admin ou propriétaire.
-- Tout en IF NOT EXISTS : réexécutable sans risque.
-- ============================================================

CREATE TABLE IF NOT EXISTS user_modules (
  user_id             UUID PRIMARY KEY REFERENCES utilisateurs(id) ON DELETE CASCADE,
  modules_desactives  JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by          UUID REFERENCES utilisateurs(id) ON DELETE SET NULL
);

ALTER TABLE user_modules ADD COLUMN IF NOT EXISTS modules_desactives JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE user_modules ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE user_modules ADD COLUMN IF NOT EXISTS updated_by UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_user_modules_updated_at') THEN
    CREATE TRIGGER trg_user_modules_updated_at
      BEFORE UPDATE ON user_modules
      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE user_modules ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_modules TO authenticated;

DROP POLICY IF EXISTS "user_modules_select" ON user_modules;
CREATE POLICY "user_modules_select" ON user_modules
  FOR SELECT USING (
    user_id = get_user_internal_id()
    OR get_user_role() IN ('admin','super_admin')
  );

DROP POLICY IF EXISTS "user_modules_write_admin" ON user_modules;
CREATE POLICY "user_modules_write_admin" ON user_modules
  FOR ALL USING (get_user_role() IN ('admin','super_admin'))
  WITH CHECK (get_user_role() IN ('admin','super_admin'));

-- ============================================================
-- SECTION 32 — PARCOURS DE CARRIÈRE DES INSPECTEURS (2026-12-19)
-- Historisation de la date de nomination au grade actuel et des
-- nominations successives (parcours : Cadre technique → Stagiaire →
-- Titulaire → Principal). Le référentiel des règles de nomination et
-- de maintien des compétences est stocké dans app_settings, clé
-- `carriere_inspecteur` (aucune table supplémentaire nécessaire).
-- Idempotent : réexécutable sans risque.
-- ============================================================

ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS date_nomination_grade DATE;
ALTER TABLE inspecteurs ADD COLUMN IF NOT EXISTS historique_carriere JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Les politiques RLS existantes sur inspecteurs (lecture connectée,
-- écriture admin/inspector) couvrent automatiquement ces colonnes.

-- ============================================================
-- SECTION 33 — DOMAINES D'INSPECTION DES INSPECTEURS (2026-12-19)
-- Un inspecteur a un domaine fixe parmi 4 : exploitation, sli (SLI-RA),
-- genie_civil, genie_electrique. L'ancien domaine séparé
-- « risque_animalier » est rattaché à SLI-RA.
-- Backfill : les fiches inspecteurs créées automatiquement depuis un
-- compte avaient toutes domaine_principal = 'exploitation'. On les
-- réaligne sur la première spécialité renseignée du compte
-- (EXPL, SLI_RA, GC, GE). Idempotent.
-- ============================================================

UPDATE inspecteurs
SET domaine_principal = 'sli'
WHERE domaine_principal = 'risque_animalier';

-- La table utilisateurs n'a pas de colonne inspecteur_id : le lien est
-- inspecteurs.user_id -> utilisateurs.id (ou, à défaut, l'email du compte).
UPDATE inspecteurs i
SET user_id = u.id
FROM utilisateurs u
WHERE u.role = 'inspector'
  AND i.user_id IS NULL
  AND u.email IS NOT NULL
  AND lower(u.email) = lower(i.email);

UPDATE inspecteurs i
SET domaine_principal = CASE (u.specialites->>0)
  WHEN 'GC'     THEN 'genie_civil'
  WHEN 'GE'     THEN 'genie_electrique'
  WHEN 'SLI_RA' THEN 'sli'
  WHEN 'EXPL'   THEN 'exploitation'
  ELSE i.domaine_principal
END
FROM utilisateurs u
WHERE u.id = i.user_id
  AND jsonb_typeof(u.specialites) = 'array'
  AND jsonb_array_length(u.specialites) > 0
  AND i.domaine_principal IN ('exploitation', 'risque_animalier')
  AND (u.specialites->>0) IN ('EXPL', 'SLI_RA', 'GC', 'GE');

-- ╔══════════════════════════════════════════════════════════╗
-- ║  PARTIE C — VÉRIFICATIONS POST-EXÉCUTION                 ║
-- ╚══════════════════════════════════════════════════════════╝

-- Nettoyage : le helper de conversion n'a plus d'utilité après la PARTIE B.
-- On le supprime pour ne pas laisser de fonction exécutable en RPC.
DROP FUNCTION IF EXISTS public.sgda_alter_column_type(text, text, text, text, text);

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/17_verifications_et_annexes.sql
-- ============================================================
-- ============================================================
-- SGDA V5 ? Partie 17/18 : V?rifications post-ex?cution et annexes manuelles (sections 10, 1, 11)
-- Fichier idempotent ? ex?cuter les parties dans l?ordre num?rique.
-- ============================================================
-- SECTION 10 — VÉRIFICATIONS POST-EXÉCUTION
-- ============================================================

-- 10.A Tables avec RLS activé mais AUCUNE policy
-- → DOIT retourner 0 ligne après exécution de ce fichier
SELECT relname AS table_sans_policy
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relrowsecurity = true
  AND c.relname NOT IN (
    SELECT tablename FROM pg_policies WHERE schemaname = 'public'
  );

-- 10.B Compter les policies par table
SELECT tablename, count(*) AS nb_policies
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;

-- 10.C Vérifier que l'admin est bien en base
SELECT id, email, "role", "statut", auth_id,
       CASE WHEN auth_id IS NULL THEN '⚠ auth_id manquant' ELSE '✅ OK' END AS etat_auth
FROM utilisateurs
WHERE email = 'admin@anacim.sn';


-- ╔══════════════════════════════════════════════════════════╗
-- ║  ANNEXES — OPÉRATIONS MANUELLES                          ║
-- ╚══════════════════════════════════════════════════════════╝

-- ============================================================
-- SECTION 1 — RÉPARATION MANUELLE (auth_id / doublons ghost)
-- Opérations ponctuelles à exécuter manuellement si nécessaire.
-- Lie les auth_id manquants aux utilisateurs existants.
-- ============================================================

-- 1.A Réparer l'admin et tout utilisateur dont auth_id = null
-- Dès qu'un utilisateur se reconnecte après ce fix, le trigger
-- correct va lier son auth_id automatiquement.
-- En attendant, forcer la liaison pour l'admin si vous connaissez
-- son UUID Supabase Auth (cherchez dans Authentication > Users) :

-- REMPLACER 'VOTRE-AUTH-UUID-ICI' par l'UUID réel de l'admin
-- dans Supabase Dashboard → Authentication → Users
-- Puis décommenter :
-- UPDATE utilisateurs
-- SET auth_id = 'VOTRE-AUTH-UUID-ICI'::uuid
-- WHERE email = 'admin@anacim.sn' AND auth_id IS NULL;

-- 1.B Supprimer les doublons ghost créés par le mauvais trigger
-- (utilisateurs role='guest' créés automatiquement qui doublonnent)
-- Attention : vérifier d'abord avec le SELECT en commentaire
-- SELECT id, email, role, auth_id, created_at FROM utilisateurs
-- WHERE role = 'guest' AND auth_id IS NOT NULL
-- ORDER BY created_at;
-- Puis si ces lignes sont bien des fantômes :
-- DELETE FROM utilisateurs
-- WHERE role = 'guest'
--   AND auth_id IS NOT NULL
--   AND email LIKE '%@anacim.sn'
--   AND created_at > now() - interval '30 days';

-- ============================================================
-- ⚠  SECTION 11 — MODIFICATION REQUISE DANS auth.ts
-- CE PROBLÈME NE PEUT PAS ÊTRE RÉSOLU EN SQL SEUL
-- ============================================================
--
-- PROBLÈME : loginWithCode() ne crée pas de session Supabase Auth.
-- Les opérateurs (focal_operator, staff_operator, dg_operator)
-- ont auth.uid() = null → toutes les policies RLS les bloquent.
--
-- SOLUTION : Ajouter signInAnonymously() dans loginWithCode()
-- APRÈS avoir trouvé/créé l'utilisateur :
--
--   // Créer une session Supabase Auth anonyme
--   const { data: anonData, error: anonError } =
--     await supabase.auth.signInAnonymously()
--
--   if (!anonError && anonData?.user) {
--     // Lier cet auth_id à l'utilisateur
--     // (utiliser service_role ou une Edge Function)
--     await supabase
--       .from('utilisateurs')
--       .update({ auth_id: anonData.user.id })
--       .eq('id', utilisateur.id)
--       .eq('statut', 'actif')
--   }
--
-- PRÉREQUIS Supabase : activer "Anonymous sign-ins" dans
-- Dashboard → Authentication → Providers → Anonymous
--
-- ALTERNATIVE (plus robuste) :
-- Créer une Supabase Edge Function "login-with-code" qui
-- utilise le service_role pour lier l'auth_id, puis retourne
-- un custom JWT. Cela évite d'accumuler des sessions anonymes.
--
-- ============================================================

-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/18_ai_gateway_et_knowledge.sql
-- ============================================================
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

-- ============================================================
-- SOURCE: supabase/sql/19_aerorisq_skills.sql
-- ============================================================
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

-- ============================================================
-- SOURCE: supabase/sql/20_aerorisq_skills_evaluation.sql
-- ============================================================
-- ============================================================
-- SGDA V5 — Partie 20 : AERORISQ Skills — Évaluation (L1-Éval)
-- Fichier idempotent — exécuter après 19_aerorisq_skills.sql.
-- ============================================================
-- SECTION 37 — AERORISQ SKILLS : JEUX DE TESTS INSPECTEURS ET ÉVALUATION
--
-- Un jeu de tests regroupe des cas rédigés par les inspecteurs (demande,
-- contexte, points attendus, références attendues, sections attendues,
-- éléments interdits). Une exécution évalue UNE version de Skill sur les cas
-- actifs du jeu via l'AI Gateway, puis note chaque réponse sur 5 critères :
-- pertinence, complétude, exactitude, structure, prudence.
--
-- Aucune permutation de périmètre : l'évaluation ne modifie pas le Skill, ne
-- l'active pas et ne contourne pas l'AI Gateway. Les résultats contiennent la
-- réponse produite pour revue par l'admin : accès RLS admin uniquement, aucune
-- copie dans les journaux techniques (ia_gateway_logs / ia_skill_audit).
-- ============================================================

-- Jeux de tests inspecteurs.
CREATE TABLE IF NOT EXISTS ia_eval_sets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom         text NOT NULL CHECK (char_length(nom) BETWEEN 3 AND 120),
  description text NOT NULL DEFAULT '',
  domaine     text NOT NULL DEFAULT '',
  cree_par    uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Cas de test d'un jeu. Les listes sont normalisées côté application.
CREATE TABLE IF NOT EXISTS ia_eval_cases (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id                 uuid NOT NULL REFERENCES ia_eval_sets(id) ON DELETE CASCADE,
  titre                  text NOT NULL CHECK (char_length(titre) BETWEEN 3 AND 160),
  demande                text NOT NULL CHECK (char_length(demande) BETWEEN 5 AND 4000),
  contexte               text NOT NULL DEFAULT '',
  attendus               jsonb NOT NULL DEFAULT '[]'::jsonb,
  references_attendues   jsonb NOT NULL DEFAULT '[]'::jsonb,
  interdits              jsonb NOT NULL DEFAULT '[]'::jsonb,
  sections_attendues     jsonb NOT NULL DEFAULT '[]'::jsonb,
  mots_cles_sujet        jsonb NOT NULL DEFAULT '[]'::jsonb,
  actif                  boolean NOT NULL DEFAULT true,
  ordre                  integer NOT NULL DEFAULT 0 CHECK (ordre >= 0),
  cree_par               uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_cases_set
  ON ia_eval_cases (set_id, ordre, created_at);

-- Exécutions d'évaluation (historique). ON DELETE RESTRICT sur le jeu car un
-- jeu déjà évalué ne doit pas disparaître avec son historique.
CREATE TABLE IF NOT EXISTS ia_eval_runs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id         uuid NOT NULL REFERENCES ia_eval_sets(id) ON DELETE RESTRICT,
  skill_id       text NOT NULL REFERENCES ia_skills(id) ON DELETE CASCADE,
  skill_version  integer NOT NULL CHECK (skill_version >= 1),
  empreinte      text NOT NULL DEFAULT '',
  statut         text NOT NULL DEFAULT 'termine'
                 CHECK (statut IN ('en_cours', 'termine', 'echec')),
  score_global   integer CHECK (score_global BETWEEN 0 AND 100),
  scores         jsonb NOT NULL DEFAULT '{}'::jsonb,
  modele         text,
  fournisseur    text,
  execution      text CHECK (execution IN ('local', 'cloud')),
  duree_ms       integer,
  nb_cas         integer NOT NULL DEFAULT 0,
  nb_succes      integer NOT NULL DEFAULT 0,
  nb_echecs      integer NOT NULL DEFAULT 0,
  erreur         text,
  cree_par       uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  terminee_le    timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_runs_set
  ON ia_eval_runs (set_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_eval_runs_skill
  ON ia_eval_runs (skill_id, skill_version, created_at DESC);

-- Résultats détaillés par cas. ON DELETE RESTRICT sur le cas : un cas déjà
-- évalué ne peut pas être supprimé (intégrité de l'historique).
CREATE TABLE IF NOT EXISTS ia_eval_results (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id       uuid NOT NULL REFERENCES ia_eval_runs(id) ON DELETE CASCADE,
  case_id      uuid NOT NULL REFERENCES ia_eval_cases(id) ON DELETE RESTRICT,
  statut       text NOT NULL CHECK (statut IN ('succes', 'echec')),
  reponse      text,
  scores       jsonb,
  score_global integer CHECK (score_global BETWEEN 0 AND 100),
  details      jsonb,
  fournisseur  text,
  modele       text,
  execution    text CHECK (execution IN ('local', 'cloud')),
  duree_ms     integer,
  erreur       text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_results_run
  ON ia_eval_results (run_id);
CREATE INDEX IF NOT EXISTS idx_ia_eval_results_case
  ON ia_eval_results (case_id);

-- Audit des actions d'administration de l'évaluation (métadonnées seulement :
-- jamais la demande, la réponse ni les instructions du Skill).
CREATE TABLE IF NOT EXISTS ia_eval_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acteur     uuid,
  role       text,
  action     text NOT NULL CHECK (action IN (
               'creation_jeu', 'edition_jeu', 'suppression_jeu',
               'creation_cas', 'edition_cas', 'suppression_cas',
               'execution_evaluation'
             )),
  set_id     uuid,
  case_id    uuid,
  run_id     uuid,
  metadata   jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ia_eval_audit_set
  ON ia_eval_audit (set_id, created_at DESC);

-- Mise à jour automatique de updated_at.
CREATE OR REPLACE FUNCTION ia_eval_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ia_eval_sets_updated_at ON ia_eval_sets;
CREATE TRIGGER trg_ia_eval_sets_updated_at
  BEFORE UPDATE ON ia_eval_sets
  FOR EACH ROW EXECUTE FUNCTION ia_eval_touch_updated_at();

DROP TRIGGER IF EXISTS trg_ia_eval_cases_updated_at ON ia_eval_cases;
CREATE TRIGGER trg_ia_eval_cases_updated_at
  BEFORE UPDATE ON ia_eval_cases
  FOR EACH ROW EXECUTE FUNCTION ia_eval_touch_updated_at();

-- RLS : accès réservé aux administrateurs (le Studio passe par service_role).
ALTER TABLE ia_eval_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_eval_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ia_eval_sets_admin" ON ia_eval_sets;
CREATE POLICY "ia_eval_sets_admin" ON ia_eval_sets
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_cases_admin" ON ia_eval_cases;
CREATE POLICY "ia_eval_cases_admin" ON ia_eval_cases
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_runs_admin" ON ia_eval_runs;
CREATE POLICY "ia_eval_runs_admin" ON ia_eval_runs
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_results_admin" ON ia_eval_results;
CREATE POLICY "ia_eval_results_admin" ON ia_eval_results
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS "ia_eval_audit_admin" ON ia_eval_audit;
CREATE POLICY "ia_eval_audit_admin" ON ia_eval_audit
  FOR ALL TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

-- ============================================================
-- FIN SECTION 37 — AERORISQ SKILLS ÉVALUATION
-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/21_aerorisq_agents_mcp.sql
-- ============================================================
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

-- ============================================================
-- SOURCE: supabase/sql/22_aerorisq_corrections.sql
-- ============================================================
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

-- ============================================================
-- SOURCE: supabase/sql/23_aerorisq_preparation_exploitant.sql
-- ============================================================
-- ============================================================
-- SGDA V5 — Partie 23 : auto-évaluation exploitant (colonnes séparées)
-- et progression de préparation des surveillances
-- Fichier idempotent — exécuter après 22_aerorisq_corrections.sql.
-- ============================================================
-- SECTION 40 — AUTO-ÉVALUATION & PRÉPARATION EXPLOITANT
--
-- 1. self_assessments : sépare les réponses standard/SGS (OperatorSelfAssessment)
--    de l'auto-évaluation Bow-Tie (colonne historique `reponses`) pour éviter
--    que les deux écrans s'écrasent mutuellement.
-- 2. preparation_exploitant : progression de l'exploitant sur la checklist de
--    préparation envoyée par l'inspecteur (une ligne par planning et par
--    utilisateur exploitant). Le serveur reste juge de la visibilité : chaque
--    exploitant ne lit/écrit que sa propre ligne ; les rôles ANACIM peuvent
--    consulter la progression en lecture seule.
-- ============================================================

ALTER TABLE self_assessments
  ADD COLUMN IF NOT EXISTS reponses_standard jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE self_assessments
  ADD COLUMN IF NOT EXISTS sgs_reponses jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS preparation_exploitant (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  planning_id   uuid NOT NULL REFERENCES plannings(id) ON DELETE CASCADE,
  aerodrome_id  uuid NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
  items_coches  jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (planning_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_preparation_exploitant_planning
  ON preparation_exploitant (planning_id);
CREATE INDEX IF NOT EXISTS idx_preparation_exploitant_aerodrome
  ON preparation_exploitant (aerodrome_id);
CREATE INDEX IF NOT EXISTS idx_preparation_exploitant_user
  ON preparation_exploitant (user_id);

ALTER TABLE preparation_exploitant ENABLE ROW LEVEL SECURITY;

-- L'exploitant ne voit et ne modifie que sa propre progression.
DROP POLICY IF EXISTS "preparation_exploitant_owner" ON preparation_exploitant;
CREATE POLICY "preparation_exploitant_owner" ON preparation_exploitant
  FOR ALL TO authenticated
  USING (user_id = get_user_internal_id())
  WITH CHECK (user_id = get_user_internal_id());

-- Les rôles ANACIM peuvent consulter la progression (préparation ciblée).
DROP POLICY IF EXISTS "preparation_exploitant_anacim" ON preparation_exploitant;
CREATE POLICY "preparation_exploitant_anacim" ON preparation_exploitant
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector', 'dg_anacim'));

GRANT SELECT, INSERT, UPDATE ON preparation_exploitant TO authenticated;

-- ============================================================
-- FIN SECTION 40 — AUTO-ÉVALUATION & PRÉPARATION EXPLOITANT
-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/24_aerorisq_campagnes_auto_evaluation.sql
-- ============================================================
-- ============================================================
-- SGDA V5 — Partie 24 : campagnes d'auto-évaluation exploitant
-- Fichier idempotent — exécuter après 23_aerorisq_preparation_exploitant.sql.
-- ============================================================
-- SECTION 41 — CAMPAGNES D'AUTO-ÉVALUATION PLANIFIÉES
--
-- Une campagne est rattachée à un aérodrome et, en général, à un planning de
-- surveillance. Elle porte une date cible (proposée par l'ANACIM, confirmable
-- ou reportable par l'exploitant), un périmètre, et les réponses standard/SGS
-- ainsi que les scores figés lors de la transmission.
--
-- Accès :
--   - lecture : rôles ANACIM + rôles exploitants de leur aérodrome ;
--   - écriture : admin/inspector + point focal de son aérodrome ;
--   - le DG exploitant et le personnel exploitant restent en lecture seule.
-- ============================================================

CREATE TABLE IF NOT EXISTS self_assessment_campaigns (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aerodrome_id             uuid NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  planning_id              uuid REFERENCES plannings(id) ON DELETE SET NULL,
  surveillance_id          uuid REFERENCES surveillances(id) ON DELETE SET NULL,
  type                     text NOT NULL DEFAULT 'preparation'
                           CHECK (type IN ('preparation', 'periodique', 'ciblee', 'reglementaire', 'pac', 'post_surveillance')),
  titre                    text NOT NULL,
  portee                   jsonb NOT NULL DEFAULT '[]'::jsonb,
  date_cible               timestamptz NOT NULL,
  date_confirmee           timestamptz,
  statut                   text NOT NULL DEFAULT 'planifiee'
                           CHECK (statut IN ('planifiee', 'confirmee', 'report_demandee', 'en_cours', 'transmise', 'cloturee', 'annulee')),
  report_demande_le        timestamptz,
  report_demande_par       uuid,
  report_motif             text,
  report_date_proposee     timestamptz,
  report_decision          text CHECK (report_decision IN ('acceptee', 'refusee')),
  report_decide_le         timestamptz,
  report_decide_par        uuid,
  reponses_standard        jsonb NOT NULL DEFAULT '{}'::jsonb,
  sgs_reponses             jsonb NOT NULL DEFAULT '{}'::jsonb,
  progression              integer NOT NULL DEFAULT 0,
  score_standard           integer,
  score_sgs                integer,
  transmise_le             timestamptz,
  transmise_par            uuid,
  rappels_envoyes          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by               uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_aerodrome
  ON self_assessment_campaigns (aerodrome_id, date_cible DESC);
CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_planning
  ON self_assessment_campaigns (planning_id) WHERE planning_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_campagnes_auto_eval_statut
  ON self_assessment_campaigns (statut, date_cible);

-- Une seule campagne de préparation active par planning.
CREATE UNIQUE INDEX IF NOT EXISTS uq_campagne_preparation_planning
  ON self_assessment_campaigns (planning_id, type)
  WHERE planning_id IS NOT NULL AND statut <> 'annulee';

ALTER TABLE self_assessment_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campagnes_auto_eval_select" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_select" ON self_assessment_campaigns
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector', 'dg_anacim')
    OR (
      get_user_role() IN ('dg_operator', 'focal_operator', 'staff_operator')
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "campagnes_auto_eval_insert" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_insert" ON self_assessment_campaigns
  FOR INSERT TO authenticated
  WITH CHECK (
    get_user_role() IN ('admin', 'inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "campagnes_auto_eval_update" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_update" ON self_assessment_campaigns
  FOR UPDATE TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  )
  WITH CHECK (
    get_user_role() IN ('admin', 'inspector')
    OR (
      get_user_role() = 'focal_operator'
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "campagnes_auto_eval_delete" ON self_assessment_campaigns;
CREATE POLICY "campagnes_auto_eval_delete" ON self_assessment_campaigns
  FOR DELETE TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'));

GRANT SELECT, INSERT, UPDATE ON self_assessment_campaigns TO authenticated;

-- ============================================================
-- FIN SECTION 41 — CAMPAGNES D'AUTO-ÉVALUATION PLANIFIÉES
-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/25_aerorisq_mises_a_jour_reglementaires.sql
-- ============================================================
-- ============================================================
-- SGDA V5 — Partie 25 : mises à jour réglementaires & formations
-- Fichier idempotent — exécuter après 24_aerorisq_campagnes_auto_evaluation.sql.
-- ============================================================
-- SECTION 42 — VEILLE RÉGLEMENTAIRE DIFFUSÉE AUX EXPLOITANTS
--
-- L'ANACIM publie une mise à jour liée à un document du Kit (ex. nouveau RAS
-- remplaçant un RAS existant) avec :
--   - les parties amendées (référence, titre, contenu) ;
--   - l'impact et l'échéance de mise en conformité ;
--   - une formation requise éventuelle sur les nouvelles exigences ;
--   - les aérodromes ciblés (vide = tous les exploitants ayant accès au doc).
--
-- L'exploitant (point focal) accuse lecture, marque les amendements appliqués
-- et planifie / réalise la formation. Le DG exploitant et le personnel sont en
-- lecture seule. L'ANACIM consulte le suivi de tous les aérodromes.
-- ============================================================

CREATE TABLE IF NOT EXISTS regulatory_updates (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id            uuid NOT NULL REFERENCES kit_documents(id) ON DELETE CASCADE,
  titre                  text NOT NULL,
  version_precedente     text,
  version_nouvelle       text,
  impact                 text NOT NULL DEFAULT 'modere'
                         CHECK (impact IN ('majeur', 'modere', 'mineur')),
  resume                 text NOT NULL DEFAULT '',
  parties_amendees       jsonb NOT NULL DEFAULT '[]'::jsonb,
  date_publication       timestamptz NOT NULL DEFAULT now(),
  echeance               timestamptz,
  shared_aerodrome_ids   jsonb NOT NULL DEFAULT '[]'::jsonb,
  formation_requise      boolean NOT NULL DEFAULT false,
  formation_titre        text,
  formation_description  text,
  formation_duree_heures integer,
  statut                 text NOT NULL DEFAULT 'publie'
                         CHECK (statut IN ('publie', 'archive')),
  created_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_regulatory_updates_document
  ON regulatory_updates (document_id, date_publication DESC);
CREATE INDEX IF NOT EXISTS idx_regulatory_updates_statut
  ON regulatory_updates (statut, date_publication DESC);

CREATE TABLE IF NOT EXISTS regulatory_update_suivi (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  update_id              uuid NOT NULL REFERENCES regulatory_updates(id) ON DELETE CASCADE,
  aerodrome_id           uuid NOT NULL REFERENCES aerodromes(id) ON DELETE CASCADE,
  statut                 text NOT NULL DEFAULT 'a_traiter'
                         CHECK (statut IN ('a_traiter', 'lu', 'amendements_appliques')),
  formation_statut       text NOT NULL DEFAULT 'non_requise'
                         CHECK (formation_statut IN ('non_requise', 'a_planifier', 'planifiee', 'realisee')),
  lu_par                 uuid,
  lu_le                  timestamptz,
  formation_date_prevue  date,
  formation_date_realisee date,
  formation_participants text,
  commentaire            text,
  updated_by             uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (update_id, aerodrome_id)
);

CREATE INDEX IF NOT EXISTS idx_regulatory_suivi_update
  ON regulatory_update_suivi (update_id);
CREATE INDEX IF NOT EXISTS idx_regulatory_suivi_aerodrome
  ON regulatory_update_suivi (aerodrome_id);

ALTER TABLE regulatory_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulatory_update_suivi ENABLE ROW LEVEL SECURITY;

-- Lecture des mises à jour : rôles ANACIM + exploitants dont le document est
-- accessible et l'aérodrome ciblé (liste vide = tous les exploitants du doc).
DROP POLICY IF EXISTS "regulatory_updates_select" ON regulatory_updates;
CREATE POLICY "regulatory_updates_select" ON regulatory_updates
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector', 'dg_anacim')
    OR (
      get_user_role() IN ('dg_operator', 'focal_operator', 'staff_operator')
      AND (
        jsonb_array_length(COALESCE(shared_aerodrome_ids, '[]'::jsonb)) = 0
        OR shared_aerodrome_ids ? get_user_aerodrome_id()::text
      )
      AND EXISTS (
        SELECT 1 FROM kit_documents k
        WHERE k.id = regulatory_updates.document_id
          AND k.accessible_exploitant = true
          AND (
            jsonb_array_length(COALESCE(k.shared_aerodrome_ids, '[]'::jsonb)) = 0
            OR k.shared_aerodrome_ids ? get_user_aerodrome_id()::text
          )
      )
    )
  );

DROP POLICY IF EXISTS "regulatory_updates_write" ON regulatory_updates;
CREATE POLICY "regulatory_updates_write" ON regulatory_updates
  FOR ALL TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'))
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

-- Suivi par aérodrome : lecture ANACIM + exploitants de l'aérodrome ;
-- écriture admin/inspector + point focal de l'aérodrome.
DROP POLICY IF EXISTS "regulatory_suivi_select" ON regulatory_update_suivi;
CREATE POLICY "regulatory_suivi_select" ON regulatory_update_suivi
  FOR SELECT TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector', 'dg_anacim')
    OR (
      get_user_role() IN ('dg_operator', 'focal_operator', 'staff_operator')
      AND aerodrome_id = get_user_aerodrome_id()
    )
  );

DROP POLICY IF EXISTS "regulatory_suivi_write" ON regulatory_update_suivi;
CREATE POLICY "regulatory_suivi_write" ON regulatory_update_suivi
  FOR ALL TO authenticated
  USING (
    get_user_role() IN ('admin', 'inspector')
    OR (get_user_role() = 'focal_operator' AND aerodrome_id = get_user_aerodrome_id())
  )
  WITH CHECK (
    get_user_role() IN ('admin', 'inspector')
    OR (get_user_role() = 'focal_operator' AND aerodrome_id = get_user_aerodrome_id())
  );

GRANT SELECT, INSERT, UPDATE ON regulatory_updates TO authenticated;
GRANT SELECT, INSERT, UPDATE ON regulatory_update_suivi TO authenticated;

-- ============================================================
-- FIN SECTION 42 — VEILLE RÉGLEMENTAIRE DIFFUSÉE AUX EXPLOITANTS
-- ============================================================

-- ============================================================
-- SOURCE: supabase/sql/26_aerorisq_phase3_interop_performance.sql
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
-- SOURCE: supabase/sql/27_exemptions_liees_ecarts.sql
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
-- SOURCE: supabase/sql/28_groupes_verification.sql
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
-- SOURCE: supabase/sql/29_plan_annuel_pertinence.sql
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
-- SOURCE: supabase/sql/30_usoap_referentiel.sql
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
-- SOURCE: supabase/sql/31_usoap_cycles_missions.sql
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
-- SOURCE: supabase/sql/32_usoap_documents_preuves.sql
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
-- SOURCE: supabase/sql/33_usoap_evaluations_ei.sql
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

-- ============================================================
-- SOURCE: supabase/sql/34_usoap_pac.sql
-- ============================================================
-- SGDA V5 — Partie 34 : USOAP CMA AGA — PAC OACI (Corrective Action Plans)
-- multi-PQ, multi-déficiences, multi-structures et 6 étapes contrôlées (section 51)
--
-- Un PAC couvre une ou plusieurs PQ, déficiences et structures. La soumission
-- OACI et la mise en œuvre sont deux axes distincts. Les 6 étapes sont
-- ordonnées et validées par un humain ; les étapes 4, 5 et 6 exigent des
-- preuves validées. Aucune étape PAC ne modifie l'EI (interne ou officiel).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 51.1 — STRUCTURES DE L'ÉTAT (DESCRIPTIF, SANS DROIT)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_structures (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom        text NOT NULL,
  code       text UNIQUE,
  type       text NOT NULL DEFAULT 'service'
             CHECK (type IN ('direction', 'service', 'bureau', 'exploitant', 'autre')),
  parent_id  uuid REFERENCES usoap_structures(id) ON DELETE SET NULL,
  actif      boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO usoap_structures (nom, code, type) VALUES
  ('Direction Générale ANACIM', 'ANACIM-DG', 'direction'),
  ('Direction de la Navigation Aérienne et des Aérodromes', 'DNAA', 'direction')
ON CONFLICT (code) DO NOTHING;

DROP TRIGGER IF EXISTS trg_usoap_structures_touch ON usoap_structures;
CREATE TRIGGER trg_usoap_structures_touch
  BEFORE UPDATE ON usoap_structures
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- ============================================================
-- SECTION 51.2 — PAC OACI
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pac (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id               uuid NOT NULL REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  reference              text NOT NULL UNIQUE,
  titre                  text NOT NULL,
  description            text,
  origine                text NOT NULL DEFAULT 'audit_oaci'
                         CHECK (origine IN ('evaluation_interne', 'audit_oaci',
                           'mission_icvm', 'revue_documentaire', 'autre')),
  statut_soumission_oaci text NOT NULL DEFAULT 'non_soumis'
                         CHECK (statut_soumission_oaci IN (
                           'non_soumis', 'soumis_en_attente', 'accepte',
                           'retourne_complement', 'rejete')),
  date_soumission        date,
  date_evaluation_oaci   date,
  date_acceptation       date,
  reference_oaci         text,
  document_soumission_id uuid REFERENCES usoap_documents(id) ON DELETE SET NULL,
  statut_mise_en_oeuvre  text NOT NULL DEFAULT 'planifie'
                         CHECK (statut_mise_en_oeuvre IN (
                           'planifie', 'en_cours', 'declare_realise',
                           'mise_en_oeuvre_demontree', 'efficacite_verifiee',
                           'deficience_resolue', 'annule')),
  etape_courante         text NOT NULL DEFAULT 'planifiee',
  ec_principal           text NOT NULL REFERENCES usoap_ec(code),
  echeance_cible         date,
  responsable_structure_id uuid REFERENCES usoap_structures(id) ON DELETE SET NULL,
  responsable_id         uuid,
  created_by             uuid,
  valide_par             uuid,
  valide_le              timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  deleted_at             timestamptz
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_cycle ON usoap_pac (cycle_id, statut_soumission_oaci, statut_mise_en_oeuvre);
CREATE INDEX IF NOT EXISTS idx_usoap_pac_ec ON usoap_pac (cycle_id, ec_principal);
CREATE INDEX IF NOT EXISTS idx_usoap_pac_structure ON usoap_pac (responsable_structure_id);
CREATE INDEX IF NOT EXISTS idx_usoap_pac_echeance ON usoap_pac (echeance_cible);

DROP TRIGGER IF EXISTS trg_usoap_pac_touch ON usoap_pac;
CREATE TRIGGER trg_usoap_pac_touch
  BEFORE UPDATE ON usoap_pac
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Couverture multi-PQ.
CREATE TABLE IF NOT EXISTS usoap_pac_pq (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id        uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  pq_id         uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id uuid REFERENCES usoap_pq_versions(id) ON DELETE SET NULL,
  commentaire   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, pq_id)
);

-- Couverture multi-déficiences.
CREATE TABLE IF NOT EXISTS usoap_pac_deficiences (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id         uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  deficience_id  uuid NOT NULL REFERENCES usoap_deficiences(id) ON DELETE CASCADE,
  role           text NOT NULL DEFAULT 'principale'
                 CHECK (role IN ('principale', 'complementaire')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, deficience_id)
);

-- Couverture multi-structures.
CREATE TABLE IF NOT EXISTS usoap_pac_structures (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id       uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  structure_id uuid NOT NULL REFERENCES usoap_structures(id) ON DELETE CASCADE,
  role         text NOT NULL DEFAULT 'concernee'
               CHECK (role IN ('responsable', 'appui', 'concernee')),
  commentaire  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, structure_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_pac_structure_responsable_unique
  ON usoap_pac_structures (pac_id)
  WHERE role = 'responsable';

-- Décomposition optionnelle en actions.
CREATE TABLE IF NOT EXISTS usoap_pac_actions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id             uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  ordre              integer NOT NULL DEFAULT 0,
  libelle            text NOT NULL,
  description        text,
  responsable_id     uuid,
  structure_id       uuid REFERENCES usoap_structures(id) ON DELETE SET NULL,
  date_debut_prevue  date,
  date_fin_prevue    date,
  date_fin_reelle    date,
  statut             text NOT NULL DEFAULT 'planifiee'
                     CHECK (statut IN ('planifiee', 'en_cours', 'realisee', 'verifiee')),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_actions_pac ON usoap_pac_actions (pac_id, ordre);

-- ============================================================
-- SECTION 51.3 — LES 6 ÉTAPES CONTRÔLÉES
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pac_etapes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id           uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  etape            text NOT NULL CHECK (etape IN (
                     'planifiee', 'en_cours', 'declaree_realisee',
                     'mise_en_oeuvre_demontree', 'efficacite_verifiee',
                     'deficience_resolue')),
  ordre            integer NOT NULL CHECK (ordre BETWEEN 1 AND 6),
  statut           text NOT NULL DEFAULT 'a_faire'
                   CHECK (statut IN ('a_faire', 'en_cours', 'atteinte', 'non_atteinte', 'non_applicable')),
  date_prevue      date,
  date_atteinte    date,
  declaree_par     uuid,
  realisee_par     uuid,
  validee_par      uuid,
  validee_le       timestamptz,
  niveau_validation text NOT NULL DEFAULT 'interne'
                    CHECK (niveau_validation IN ('interne', 'officielle_oaci')),
  reference_oaci   text,
  commentaire      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, etape),
  UNIQUE (pac_id, ordre),
  CHECK (statut <> 'atteinte' OR validee_par IS NOT NULL),
  CHECK (niveau_validation <> 'officielle_oaci' OR length(btrim(coalesce(reference_oaci, ''))) > 0),
  CHECK (statut <> 'non_applicable' OR length(btrim(coalesce(commentaire, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_etapes_pac ON usoap_pac_etapes (pac_id, ordre);

DROP TRIGGER IF EXISTS trg_usoap_pac_etapes_touch ON usoap_pac_etapes;
CREATE TRIGGER trg_usoap_pac_etapes_touch
  BEFORE UPDATE ON usoap_pac_etapes
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE OR REPLACE FUNCTION fn_usoap_pac_etape_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_precedent text;
  v_nb_preuves integer;
BEGIN
  IF NEW.statut IN ('atteinte', 'en_cours') THEN
    IF NEW.ordre > 1 THEN
      SELECT statut INTO v_precedent
      FROM usoap_pac_etapes
      WHERE pac_id = NEW.pac_id AND ordre = NEW.ordre - 1;
      IF v_precedent IS NULL OR v_precedent NOT IN ('atteinte', 'non_applicable') THEN
        RAISE EXCEPTION 'L''étape % ne peut être activée/atteinte avant l''étape précédente (statut: %)',
          NEW.etape, COALESCE(v_precedent, 'absente');
      END IF;
    END IF;
  END IF;
  IF NEW.statut = 'atteinte' AND NEW.etape IN (
       'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue') THEN
    SELECT count(*) INTO v_nb_preuves
    FROM usoap_pac_preuves pp
    JOIN usoap_preuves p ON p.id = pp.preuve_id
    WHERE pp.pac_id = NEW.pac_id
      AND pp.etape = NEW.etape
      AND p.etat_validation = 'validee'
      AND p.deleted_at IS NULL;
    IF v_nb_preuves = 0 THEN
      RAISE EXCEPTION 'L''étape % exige au moins une preuve validée liée', NEW.etape;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Preuves liées aux étapes PAC.
CREATE TABLE IF NOT EXISTS usoap_pac_preuves (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id      uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  etape       text NOT NULL CHECK (etape IN (
                'planifiee', 'en_cours', 'declaree_realisee',
                'mise_en_oeuvre_demontree', 'efficacite_verifiee',
                'deficience_resolue')),
  preuve_id   uuid NOT NULL REFERENCES usoap_preuves(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'preuve_principale'
              CHECK (role IN ('preuve_principale', 'preuve_complementaire')),
  commentaire text,
  ajoute_par  uuid,
  ajoute_le   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, etape, preuve_id)
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_preuves_pac ON usoap_pac_preuves (pac_id, etape);

DROP TRIGGER IF EXISTS trg_usoap_pac_etapes_guard ON usoap_pac_etapes;
CREATE TRIGGER trg_usoap_pac_etapes_guard
  BEFORE INSERT OR UPDATE ON usoap_pac_etapes
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_pac_etape_guard();

-- Mise à jour dérivée du PAC et des déficiences liées après changement d'étape.
CREATE OR REPLACE FUNCTION fn_usoap_pac_maj_statut(p_pac_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_etape text;
  v_ordre integer;
  v_statut text;
  v_statut_def text;
BEGIN
  SELECT e.etape, e.ordre INTO v_etape, v_ordre
  FROM usoap_pac_etapes e
  WHERE e.pac_id = p_pac_id AND e.statut = 'atteinte'
  ORDER BY e.ordre DESC
  LIMIT 1;

  v_statut := CASE COALESCE(v_etape, '')
    WHEN 'deficience_resolue' THEN 'deficience_resolue'
    WHEN 'efficacite_verifiee' THEN 'efficacite_verifiee'
    WHEN 'mise_en_oeuvre_demontree' THEN 'mise_en_oeuvre_demontree'
    WHEN 'declaree_realisee' THEN 'declare_realise'
    WHEN 'en_cours' THEN 'en_cours'
    WHEN 'planifiee' THEN 'planifie'
    ELSE 'planifie'
  END;

  UPDATE usoap_pac
  SET statut_mise_en_oeuvre = v_statut,
      etape_courante = COALESCE(v_etape, 'planifiee')
  WHERE id = p_pac_id AND statut_mise_en_oeuvre <> 'annule';

  v_statut_def := CASE COALESCE(v_etape, '')
    WHEN 'deficience_resolue' THEN 'resolue_interne'
    WHEN 'efficacite_verifiee' THEN 'efficacite_verifiee'
    WHEN 'mise_en_oeuvre_demontree' THEN 'mise_en_oeuvre_demontree'
    WHEN 'declaree_realisee' THEN 'en_traitement'
    WHEN 'en_cours' THEN 'en_traitement'
    ELSE 'ouverte'
  END;

  UPDATE usoap_deficiences d
  SET statut_interne = v_statut_def,
      date_resolution_interne = CASE WHEN v_statut_def = 'resolue_interne'
                                     THEN COALESCE(d.date_resolution_interne, CURRENT_DATE)
                                     ELSE NULL END
  WHERE d.id IN (SELECT deficience_id FROM usoap_pac_deficiences WHERE pac_id = p_pac_id)
    AND d.statut_interne IS DISTINCT FROM v_statut_def;
END;
$$;

CREATE OR REPLACE FUNCTION fn_usoap_pac_etape_after()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM fn_usoap_pac_maj_statut(OLD.pac_id);
  ELSE
    PERFORM fn_usoap_pac_maj_statut(NEW.pac_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_pac_etape_after ON usoap_pac_etapes;
CREATE TRIGGER trg_usoap_pac_etape_after
  AFTER INSERT OR UPDATE OR DELETE ON usoap_pac_etapes
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_pac_etape_after();

-- ============================================================
-- SECTION 51.4 — HISTORIQUE, ÉVÉNEMENTS ET LIEN ÉCARTS EXISTANTS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_pac_evenements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id      uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  type_evenement text NOT NULL,
  acteur_id   uuid,
  acteur_role text,
  avant       jsonb,
  apres       jsonb,
  motif       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_pac_evenements_pac ON usoap_pac_evenements (pac_id, created_at DESC);

CREATE OR REPLACE FUNCTION fn_usoap_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table d''historique USOAP en insertion seule';
END;
$$;

DROP TRIGGER IF EXISTS trg_usoap_pac_evenements_guard ON usoap_pac_evenements;
CREATE TRIGGER trg_usoap_pac_evenements_guard
  BEFORE UPDATE OR DELETE ON usoap_pac_evenements
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- Lien optionnel vers les écarts existants (lecture seule côté écart).
CREATE TABLE IF NOT EXISTS usoap_pac_liens_ecarts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pac_id     uuid NOT NULL REFERENCES usoap_pac(id) ON DELETE CASCADE,
  ecart_id   uuid NOT NULL REFERENCES ecarts(id) ON DELETE CASCADE,
  commentaire text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pac_id, ecart_id)
);

-- Contraintes différées (tables créées dans une partie antérieure).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_usoap_deficiences_pac_principal'
  ) THEN
    ALTER TABLE usoap_deficiences
      ADD CONSTRAINT fk_usoap_deficiences_pac_principal
      FOREIGN KEY (pac_principal_id) REFERENCES usoap_pac(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_usoap_missions_document_rapport'
  ) THEN
    ALTER TABLE usoap_missions
      ADD CONSTRAINT fk_usoap_missions_document_rapport
      FOREIGN KEY (document_rapport_id) REFERENCES usoap_documents(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- ============================================================
-- SOURCE: supabase/sql/35_usoap_cockpit_alertes_jobs.sql
-- ============================================================
-- SGDA V5 — Partie 35 : USOAP CMA AGA — Cockpit, alertes, événements,
-- audit, préparation de missions, simulations, exports et file de jobs (section 52)
--
-- Les alertes sont déterministes et dérivées des mêmes tables que le cockpit
-- et le portail DG. Les snapshots d'indicateurs de préparation sont des
-- historiques dérivés ; aucune table d'indicateurs n'est saisie manuellement.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 52.1 — ÉVÉNEMENTS ET AUDIT (INSERTION SEULE)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_evenements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id     uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  type_evenement text NOT NULL,
  entite_type  text NOT NULL,
  entite_id    uuid,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  acteur_id    uuid,
  acteur_role  text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_evenements_cycle ON usoap_evenements (cycle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usoap_evenements_entite ON usoap_evenements (entite_type, entite_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_evenements_guard ON usoap_evenements;
CREATE TRIGGER trg_usoap_evenements_guard
  BEFORE UPDATE OR DELETE ON usoap_evenements
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

CREATE TABLE IF NOT EXISTS usoap_audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acteur_id   uuid,
  acteur_role text,
  action      text NOT NULL,
  entite_type text NOT NULL,
  entite_id   uuid,
  avant       jsonb,
  apres       jsonb,
  motif       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_audit_entite ON usoap_audit_log (entite_type, entite_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usoap_audit_acteur ON usoap_audit_log (acteur_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_audit_guard ON usoap_audit_log;
CREATE TRIGGER trg_usoap_audit_guard
  BEFORE UPDATE OR DELETE ON usoap_audit_log
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- ============================================================
-- SECTION 52.2 — ALERTES ET PARAMÈTRES
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_parametres (
  cle         text PRIMARY KEY,
  valeur      jsonb NOT NULL,
  description text,
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO usoap_parametres (cle, valeur, description) VALUES
  ('seuils_alertes', '{"ei_ec_bas":60,"baisse_ei_points":5,"jours_retard":0}'::jsonb,
   'Seuils stratégiques USOAP (EI par EC bas, baisse EI, jours de retard)')
ON CONFLICT (cle) DO NOTHING;

CREATE TABLE IF NOT EXISTS usoap_alertes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id           uuid REFERENCES usoap_cycles(id) ON DELETE CASCADE,
  pq_id              uuid REFERENCES usoap_pq(id) ON DELETE SET NULL,
  ec_code            text REFERENCES usoap_ec(code),
  type_alerte        text NOT NULL CHECK (type_alerte IN (
                       'pac_retard', 'pac_non_accepte', 'deficience_persistante',
                       'ec_difficulte', 'ppq_non_satisfaisante', 'preuve_efficacite_manquante',
                       'evolution_ei_defavorable', 'nouvelle_preuve', 'contradiction_potentielle',
                       'preuve_obsolete', 'evaluation_a_revoir', 'changement_referentiel',
                       'couverture_insuffisante', 'autre')),
  gravite            text NOT NULL DEFAULT 'avertissement'
                     CHECK (gravite IN ('info', 'avertissement', 'majeure', 'critique')),
  niveau_strategique boolean NOT NULL DEFAULT false,
  titre              text NOT NULL,
  detail             text,
  source_type        text,
  source_id          uuid,
  origine            text NOT NULL DEFAULT 'systeme'
                     CHECK (origine IN ('systeme', 'ia', 'humain')),
  statut             text NOT NULL DEFAULT 'nouvelle'
                     CHECK (statut IN ('nouvelle', 'en_revue', 'resolue', 'ignoree')),
  traite_par         uuid,
  traite_le          timestamptz,
  decision           text,
  commentaire        text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_alertes_cycle ON usoap_alertes (cycle_id, statut, gravite);
CREATE INDEX IF NOT EXISTS idx_usoap_alertes_dg ON usoap_alertes (cycle_id, niveau_strategique, statut);

-- ============================================================
-- SECTION 52.3 — PRÉPARATIONS INTERNES, SIMULATIONS, SUGGESTIONS IA
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_preparations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_cible_id   uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  titre            text NOT NULL,
  type_preparation text NOT NULL DEFAULT 'full_scope_blanc'
                   CHECK (type_preparation IN ('full_scope_blanc', 'icvm_blanche', 'revue_interne')),
  statut           text NOT NULL DEFAULT 'brouillon'
                   CHECK (statut IN ('brouillon', 'en_preparation', 'terminee', 'archivee')),
  edition_id       uuid NOT NULL REFERENCES usoap_editions(id) ON DELETE RESTRICT,
  perimetre        jsonb NOT NULL DEFAULT '{}'::jsonb,
  date_cible       date,
  objectifs        text,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_usoap_preparations_touch ON usoap_preparations;
CREATE TRIGGER trg_usoap_preparations_touch
  BEFORE UPDATE ON usoap_preparations
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

CREATE TABLE IF NOT EXISTS usoap_preparation_pq (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparation_id uuid NOT NULL REFERENCES usoap_preparations(id) ON DELETE CASCADE,
  pq_id          uuid NOT NULL REFERENCES usoap_pq(id) ON DELETE RESTRICT,
  pq_version_id  uuid NOT NULL REFERENCES usoap_pq_versions(id) ON DELETE RESTRICT,
  incluse        boolean NOT NULL DEFAULT true,
  priorite       integer NOT NULL DEFAULT 3,
  commentaire    text,
  UNIQUE (preparation_id, pq_id)
);

CREATE TABLE IF NOT EXISTS usoap_preparation_indicateurs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparation_id uuid NOT NULL REFERENCES usoap_preparations(id) ON DELETE CASCADE,
  calcule_le     timestamptz NOT NULL DEFAULT now(),
  donnees        jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS usoap_simulations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparation_id uuid REFERENCES usoap_preparations(id) ON DELETE CASCADE,
  mission_id     uuid REFERENCES usoap_missions(id) ON DELETE SET NULL,
  type_simulation text NOT NULL DEFAULT 'auditeur_oaci',
  perimetre      jsonb NOT NULL DEFAULT '{}'::jsonb,
  resultat       jsonb NOT NULL DEFAULT '{}'::jsonb,
  sources        jsonb NOT NULL DEFAULT '[]'::jsonb,
  modele         text,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS usoap_suggestions_ia (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cible_type     text NOT NULL CHECK (cible_type IN (
                   'preuve', 'evaluation', 'lien_pq', 'impact', 'pac', 'simulation')),
  cible_id       uuid,
  type_suggestion text NOT NULL,
  contenu        jsonb NOT NULL DEFAULT '{}'::jsonb,
  sources        jsonb NOT NULL DEFAULT '[]'::jsonb,
  modele         text,
  tache          text,
  statut         text NOT NULL DEFAULT 'proposee'
                 CHECK (statut IN ('proposee', 'acceptee', 'rejetee', 'expiree')),
  traite_par     uuid,
  traite_le      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- SECTION 52.4 — EXPORTS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_exports (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type_export  text NOT NULL CHECK (type_export IN (
                 'dossier_pq', 'dossier_cycle', 'synthese_pac', 'rapport_evaluation',
                 'archive_preuves', 'tableau_bord')),
  format       text NOT NULL CHECK (format IN ('pdf', 'docx', 'xlsx', 'zip')),
  mode         text NOT NULL DEFAULT 'travail' CHECK (mode IN ('travail', 'valide')),
  perimetre    jsonb NOT NULL DEFAULT '{}'::jsonb,
  statut       text NOT NULL DEFAULT 'en_attente'
               CHECK (statut IN ('en_attente', 'en_cours', 'termine', 'echec')),
  fichier_path text,
  fichier_nom  text,
  taille       integer,
  sha256       text,
  genere_par   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  termine_le   timestamptz,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_usoap_exports_date ON usoap_exports (created_at DESC);

-- ============================================================
-- SECTION 52.5 — FILE DE JOBS PERSISTANTE
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_jobs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type_job       text NOT NULL CHECK (type_job IN (
                   'import_referentiel', 'comparer_referentiel',
                   'analyser_impact_referentiel', 'extraire_document',
                   'indexer_document', 'analyser_impact_document',
                   'suggestion_ia', 'simulation_auditeur', 'export_dossier',
                   'recalcul_ei', 'controle_alertes')),
  statut         text NOT NULL DEFAULT 'en_attente'
                 CHECK (statut IN ('en_attente', 'en_cours', 'termine', 'echec', 'annule')),
  priorite       integer NOT NULL DEFAULT 5,
  dedupe_key     text,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  resultat       jsonb NOT NULL DEFAULT '{}'::jsonb,
  etape          text,
  progression    integer NOT NULL DEFAULT 0 CHECK (progression BETWEEN 0 AND 100),
  erreur         text,
  tentatives      integer NOT NULL DEFAULT 0,
  max_tentatives integer NOT NULL DEFAULT 3,
  verrou_par     text,
  verrou_le      timestamptz,
  demarre_le     timestamptz,
  termine_le     timestamptz,
  cree_par       uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usoap_jobs_dedupe_actif
  ON usoap_jobs (dedupe_key)
  WHERE dedupe_key IS NOT NULL AND statut IN ('en_attente', 'en_cours');

CREATE INDEX IF NOT EXISTS idx_usoap_jobs_file ON usoap_jobs (statut, priorite DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_usoap_jobs_type ON usoap_jobs (type_job, statut);

DROP TRIGGER IF EXISTS trg_usoap_jobs_touch ON usoap_jobs;
CREATE TRIGGER trg_usoap_jobs_touch
  BEFORE UPDATE ON usoap_jobs
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- Réserve atomique de jobs (FOR UPDATE SKIP LOCKED), reprise par bail expiré.
CREATE OR REPLACE FUNCTION fn_usoap_claim_jobs(p_type text DEFAULT NULL, p_limit integer DEFAULT 5)
RETURNS SETOF usoap_jobs
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidats AS (
    SELECT id
    FROM usoap_jobs
    WHERE statut = 'en_attente'
      AND (p_type IS NULL OR type_job = p_type)
    ORDER BY priorite DESC, created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(coalesce(p_limit, 5), 50))
  )
  UPDATE usoap_jobs j
  SET statut = 'en_cours',
      verrou_le = now(),
      verrou_par = 'cron/usoap-jobs',
      demarre_le = coalesce(j.demarre_le, now()),
      tentatives = j.tentatives + 1
  FROM candidats c
  WHERE j.id = c.id
  RETURNING j.*;
$$;

CREATE OR REPLACE FUNCTION fn_usoap_requeue_baux_expires(p_bail_minutes integer DEFAULT 15)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nb integer;
BEGIN
  UPDATE usoap_jobs
  SET statut = 'en_attente',
      verrou_par = NULL,
      verrou_le = NULL,
      erreur = COALESCE(erreur, 'Bail expiré — reprise automatique')
  WHERE statut = 'en_cours'
    AND verrou_le IS NOT NULL
    AND verrou_le < now() - make_interval(mins => GREATEST(1, p_bail_minutes))
    AND tentatives < max_tentatives;
  GET DIAGNOSTICS v_nb = ROW_COUNT;

  UPDATE usoap_jobs
  SET statut = 'echec',
      termine_le = now(),
      erreur = COALESCE(erreur, 'Tentatives maximales atteintes')
  WHERE statut = 'en_cours'
    AND verrou_le IS NOT NULL
    AND verrou_le < now() - make_interval(mins => GREATEST(1, p_bail_minutes))
    AND tentatives >= max_tentatives;
  RETURN v_nb;
END;
$$;

-- Vue de synthèse des indicateurs PAC par cycle et EC (source unique cockpit/DG).
CREATE OR REPLACE VIEW v_usoap_pac_synthese AS
SELECT
  p.cycle_id,
  p.ec_principal AS ec_code,
  count(*) AS total_pac,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'non_soumis') AS non_soumis,
  count(*) FILTER (WHERE p.date_soumission IS NOT NULL OR p.statut_soumission_oaci <> 'non_soumis') AS soumis,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'soumis_en_attente') AS en_attente_evaluation,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'accepte') AS acceptes,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'retourne_complement') AS retournes_complement,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'rejete') AS rejetes,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'en_cours', 'declare_realise', 'mise_en_oeuvre_demontree',
    'efficacite_verifiee', 'deficience_resolue')) AS en_cours_mise_en_oeuvre,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'declare_realise', 'mise_en_oeuvre_demontree',
    'efficacite_verifiee', 'deficience_resolue')) AS declares_realises,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS mise_en_oeuvre_demontree,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN (
    'efficacite_verifiee', 'deficience_resolue')) AS efficacite_verifiee,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre = 'deficience_resolue') AS deficience_resolue,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre <> 'deficience_resolue'
    AND p.echeance_cible IS NOT NULL
    AND p.echeance_cible < CURRENT_DATE) AS en_retard
FROM usoap_pac p
WHERE p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
GROUP BY p.cycle_id, p.ec_principal;

-- ============================================================
-- SOURCE: supabase/sql/36_usoap_rls.sql
-- ============================================================
-- SGDA V5 — Partie 36 : USOAP CMA AGA — RLS, gouvernance et stockage (section 53)
--
-- Règle : admin et inspector écrivent les données opérationnelles ; dg_anacim
-- est strictement en lecture seule sur les données USOAP ; les exploitants et
-- invités n'ont aucun accès USOAP. Les tables d'historique/audit/snapshots sont
-- en lecture et insertion seule (écriture via service_role/triggers serveur).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 53.1 — RLS DES TABLES USOAP
-- ============================================================

DO $$
DECLARE
  t text;
  tables_operationnelles text[] := ARRAY[
    'usoap_editions', 'usoap_ec', 'usoap_pq', 'usoap_pq_versions',
    'usoap_pq_lignage', 'usoap_referentiel_imports', 'usoap_referentiel_amendements',
    'usoap_analyses_impact_referentiel', 'usoap_analyses_impact_lignes',
    'usoap_cycles', 'usoap_missions', 'usoap_mission_pq',
    'usoap_resultats_officiels', 'usoap_deficiences', 'usoap_resultats_officiels_liens',
    'usoap_documents', 'usoap_document_versions', 'usoap_document_extractions',
    'usoap_document_chunks', 'usoap_chunk_embeddings',
    'usoap_rubriques', 'usoap_preuves', 'usoap_pq_preuves',
    'usoap_evaluations', 'usoap_structures', 'usoap_pac', 'usoap_pac_pq',
    'usoap_pac_deficiences', 'usoap_pac_structures', 'usoap_pac_actions',
    'usoap_pac_etapes', 'usoap_pac_preuves', 'usoap_pac_liens_ecarts',
    'usoap_parametres', 'usoap_alertes', 'usoap_preparations',
    'usoap_preparation_pq', 'usoap_preparation_indicateurs', 'usoap_simulations',
    'usoap_suggestions_ia', 'usoap_exports', 'usoap_jobs'
  ];
  tables_historique text[] := ARRAY[
    'usoap_evaluation_historique', 'usoap_ei_snapshots',
    'usoap_pac_evenements', 'usoap_evenements', 'usoap_audit_log'
  ];
BEGIN
  FOREACH t IN ARRAY tables_operationnelles LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_user_role() IN (''admin'', ''inspector'', ''dg_anacim''))',
      t || '_select', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_insert', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (get_user_role() IN (''admin'', ''inspector'')) WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_update', t
    );
  END LOOP;

  FOREACH t IN ARRAY tables_historique LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (get_user_role() IN (''admin'', ''inspector'', ''dg_anacim''))',
      t || '_select', t
    );

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (get_user_role() IN (''admin'', ''inspector''))',
      t || '_insert', t
    );
  END LOOP;
END;
$$;

-- ============================================================
-- SECTION 53.2 — STOCKAGE PRIVÉ DES PREUVES
-- ============================================================

DROP POLICY IF EXISTS "usoap_evidence_lecture" ON storage.objects;
CREATE POLICY "usoap_evidence_lecture" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'usoap-evidence'
    AND get_user_role() IN ('admin', 'inspector', 'dg_anacim')
  );

DROP POLICY IF EXISTS "usoap_evidence_insert" ON storage.objects;
CREATE POLICY "usoap_evidence_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'usoap-evidence'
    AND get_user_role() IN ('admin', 'inspector')
  );

-- Aucune politique UPDATE/DELETE : les originaux sont immuables.
-- Les corrections/versions créent un nouvel objet et une nouvelle version.

-- ============================================================
-- SOURCE: supabase/sql/37_usoap_vues.sql
-- ============================================================
-- SGDA V5 — Partie 37 : USOAP CMA AGA — Vues agrégées, séries et vues
-- partagées entre le module USOAP et l'espace DG (section 54)
--
-- Ces vues ne stockent aucune donnée : elles agrègent à la volée les tables
-- sources uniques. Le module USOAP et le portail DG lisent les mêmes vues.
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 54.1 — SÉRIES EI (HISTORIQUE)
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ei_series AS
SELECT
  s.id,
  s.cycle_id,
  s.edition_id,
  s.mission_id,
  s.type_ei,
  s.portee,
  s.ec_code,
  s.ppq_only,
  s.portee_calcul,
  s.nb_satisfaisantes,
  s.nb_non_satisfaisantes,
  s.nb_non_applicables,
  s.nb_non_evaluees,
  s.nb_applicables,
  s.valeur,
  s.taux_couverture,
  s.formule_version,
  s.declencheur,
  s.source_evenement_id,
  s.calcule_le,
  s.calcule_par,
  s.details,
  CASE
    WHEN s.valeur IS NULL OR LAG(s.valeur) OVER (
      PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                   COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
      ORDER BY s.calcule_le, s.id
    ) IS NULL THEN NULL
    ELSE round(
      s.valeur - LAG(s.valeur) OVER (
        PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                     COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
        ORDER BY s.calcule_le, s.id
      ), 2)
  END AS variation_points,
  LAG(s.valeur) OVER (
    PARTITION BY s.cycle_id, s.edition_id, s.type_ei, s.portee,
                 COALESCE(s.ec_code, ''), s.ppq_only, s.portee_calcul
    ORDER BY s.calcule_le, s.id
  ) AS valeur_precedente
FROM usoap_ei_snapshots s;

-- ============================================================
-- SECTION 54.2 — SYNTHÈSE PAR ÉLÉMENT CRITIQUE (EC) ET CYCLE
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ec_synthese AS
SELECT
  c.id AS cycle_id,
  c.edition_id,
  ec.code AS ec_code,
  ec.libelle AS ec_libelle,
  ec.ordre AS ec_ordre,
  (
    SELECT count(*)
    FROM usoap_pq_versions v
    WHERE v.edition_id = c.edition_id
      AND v.ec_code = ec.code
      AND v.statut_ligne = 'active'
  ) AS nb_pq,
  (
    SELECT count(*)
    FROM usoap_pq_versions v
    WHERE v.edition_id = c.edition_id
      AND v.ec_code = ec.code
      AND v.statut_ligne = 'active'
      AND v.ppq = true
  ) AS nb_ppq,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
  ) AS nb_deficiences,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
      AND d.statut_interne = 'resolue_interne'
  ) AS nb_deficiences_resolues_internes,
  (
    SELECT count(*)
    FROM usoap_deficiences d
    WHERE d.cycle_id = c.id AND d.ec_code = ec.code
      AND d.statut_officiel = 'resolue_oaci'
  ) AS nb_deficiences_resolues_officielles,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
  ) AS nb_pac,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.statut_mise_en_oeuvre = 'deficience_resolue'
  ) AS nb_pac_resolues,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.statut_soumission_oaci <> 'accepte'
  ) AS nb_pac_non_acceptes,
  (
    SELECT count(*)
    FROM usoap_pac p
    WHERE p.cycle_id = c.id AND p.ec_principal = ec.code
      AND p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
      AND p.echeance_cible IS NOT NULL AND p.echeance_cible < CURRENT_DATE
      AND p.statut_mise_en_oeuvre <> 'deficience_resolue'
  ) AS nb_pac_en_retard,
  (
    SELECT count(*)
    FROM usoap_alertes a
    WHERE a.cycle_id = c.id AND a.ec_code = ec.code AND a.statut = 'nouvelle'
  ) AS nb_alertes_ouvertes
FROM usoap_cycles c
CROSS JOIN usoap_ec ec
WHERE ec.actif = true;

-- ============================================================
-- SECTION 54.3 — VUE ALERTES ACTIVES ET SITUATION CYCLES
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_alertes_actives AS
SELECT a.*
FROM usoap_alertes a
WHERE a.statut IN ('nouvelle', 'en_revue');

CREATE OR REPLACE VIEW v_usoap_cycles_situation AS
SELECT
  c.id,
  c.domaine_code,
  c.code,
  c.libelle,
  c.statut,
  c.date_ouverture,
  c.date_cloture,
  c.edition_id,
  e.code_edition,
  e.revision,
  e.libelle AS edition_libelle,
  (
    SELECT count(*)
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
  ) AS nb_icvm_realisees,
  (
    SELECT m.date_fin
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_derniere_icvm,
  (
    SELECT m.date_fin
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_dernier_full_scope,
  (
    SELECT m.code_oaci
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS reference_dernier_full_scope,
  (
    SELECT m.date_debut
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS date_prochaine_mission_confirmee,
  (
    SELECT m.titre
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS libelle_prochaine_mission_confirmee,
  (
    SELECT m.reference_oaci
    FROM usoap_missions m
    WHERE m.cycle_id = c.id
      AND m.statut = 'confirmee_oaci'
      AND m.date_debut IS NOT NULL
      AND m.date_debut >= CURRENT_DATE
    ORDER BY m.date_debut ASC
    LIMIT 1
  ) AS reference_prochaine_mission_confirmee,
  c.created_at,
  c.updated_at,
  (
    SELECT m.date_debut
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'icvm'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_debut_derniere_icvm,
  (
    SELECT m.date_debut
    FROM usoap_missions m
      JOIN usoap_cycles mc ON mc.id = m.cycle_id
    WHERE mc.domaine_code = c.domaine_code AND m.type_mission = 'full_scope'
      AND m.statut = 'realisee'
    ORDER BY m.date_fin DESC NULLS LAST, m.date_debut DESC NULLS LAST, m.ordre_sequence DESC
    LIMIT 1
  ) AS date_debut_dernier_full_scope
FROM usoap_cycles c
LEFT JOIN usoap_editions e ON e.id = c.edition_id;

-- ============================================================
-- SECTION 54.4 — SYNTHÈSE PAC GLOBALE PAR CYCLE
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_pac_synthese_cycle AS
SELECT
  p.cycle_id,
  count(*) AS total_pac,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'non_soumis') AS non_soumis,
  count(*) FILTER (WHERE p.date_soumission IS NOT NULL OR p.statut_soumission_oaci <> 'non_soumis') AS soumis,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'soumis_en_attente') AS en_attente_evaluation,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'accepte') AS acceptes,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'retourne_complement') AS retournes_complement,
  count(*) FILTER (WHERE p.statut_soumission_oaci = 'rejete') AS rejetes,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('en_cours', 'declare_realise', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS en_cours_mise_en_oeuvre,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('declare_realise', 'mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS declares_realises,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('mise_en_oeuvre_demontree', 'efficacite_verifiee', 'deficience_resolue')) AS mise_en_oeuvre_demontree,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre IN ('efficacite_verifiee', 'deficience_resolue')) AS efficacite_verifiee,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre = 'deficience_resolue') AS deficience_resolue,
  count(*) FILTER (WHERE p.statut_mise_en_oeuvre <> 'deficience_resolue' AND p.echeance_cible IS NOT NULL AND p.echeance_cible < CURRENT_DATE) AS en_retard
FROM usoap_pac p
WHERE p.deleted_at IS NULL AND p.statut_mise_en_oeuvre <> 'annule'
GROUP BY p.cycle_id;

-- ============================================================
-- SECTION 54.5 — DERNIERS SNAPSHOTS EI PAR PORTÉE (VUE PARTAGÉE)
-- ============================================================

CREATE OR REPLACE VIEW v_usoap_ei_courant AS
SELECT DISTINCT ON (
  cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only, portee_calcul
)
  *
FROM usoap_ei_snapshots
ORDER BY cycle_id, edition_id, type_ei, portee, COALESCE(ec_code, ''), ppq_only,
         portee_calcul, calcule_le DESC, id DESC;

-- ============================================================
-- SOURCE: supabase/sql/38_usoap_contributions.sql
-- ============================================================
-- SGDA V5 — Partie 38 : USOAP CMA AGA — Contributions humaines,
-- demandes de preuves/corrections, traçabilité et leçons apprises (section 55)
--
-- Les inspecteurs et l'admin peuvent créer des demandes de correction, des
-- suggestions ou des demandes de preuves ciblées (notamment par PQ). L'admin
-- contrôle, accepte/refuse et clôture ; chaque transition est tracée dans un
-- journal d'événements append-only et dans le journal d'audit USOAP.
-- Les leçons apprises validées alimentent l'assistant AERORISQ et le retour
-- d'expérience (aucune écriture automatique de statut officiel).
--
-- Idempotent : peut être rejoué sans détruire les données existantes.

-- ============================================================
-- SECTION 55.1 — CONTRIBUTIONS (CORRECTIONS, SUGGESTIONS, PREUVES)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_contributions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id        uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  cible_type      text NOT NULL CHECK (cible_type IN (
                    'pq', 'preuve', 'evaluation', 'document', 'pac',
                    'resultat_officiel', 'deficience', 'referentiel', 'autre')),
  cible_id        uuid,
  cible_libelle   text,
  type_demande    text NOT NULL CHECK (type_demande IN (
                    'correction', 'suggestion', 'demande_preuve', 'demande_evaluation')),
  titre           text NOT NULL,
  motif           text,
  proposition     jsonb NOT NULL DEFAULT '{}'::jsonb,
  priorite        text NOT NULL DEFAULT 'moyenne'
                  CHECK (priorite IN ('basse', 'moyenne', 'haute', 'critique')),
  echeance        date,
  statut          text NOT NULL DEFAULT 'ouverte'
                  CHECK (statut IN ('ouverte', 'en_revue', 'acceptee', 'refusee', 'appliquee', 'cloturee')),
  origine         text NOT NULL DEFAULT 'humain'
                  CHECK (origine IN ('humain', 'ia', 'import_oaci')),
  source_reference text,
  cle_externe     text UNIQUE,
  demandeur_id    uuid,
  demandeur_role  text,
  traite_par      uuid,
  traite_le       timestamptz,
  decision_motif  text,
  lecon_apprise   text,
  applique_par    uuid,
  applique_le     timestamptz,
  note_application text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_contrib_cycle
  ON usoap_contributions (cycle_id, statut, priorite);
CREATE INDEX IF NOT EXISTS idx_usoap_contrib_cible
  ON usoap_contributions (cible_type, cible_id);
CREATE INDEX IF NOT EXISTS idx_usoap_contrib_demandeur
  ON usoap_contributions (demandeur_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_contributions_touch ON usoap_contributions;
CREATE TRIGGER trg_usoap_contributions_touch
  BEFORE UPDATE ON usoap_contributions
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_touch_updated_at();

-- ============================================================
-- SECTION 55.2 — HISTORIQUE APPEND-ONLY DES CONTRIBUTIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_contribution_evenements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id uuid NOT NULL REFERENCES usoap_contributions(id) ON DELETE CASCADE,
  type_evenement  text NOT NULL,
  acteur_id       uuid,
  acteur_role     text,
  avant           jsonb,
  apres           jsonb,
  message         text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_contrib_evt
  ON usoap_contribution_evenements (contribution_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_contribution_evt_guard ON usoap_contribution_evenements;
CREATE TRIGGER trg_usoap_contribution_evt_guard
  BEFORE UPDATE OR DELETE ON usoap_contribution_evenements
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- ============================================================
-- SECTION 55.3 — LEÇONS APPRISES (RETOUR D'EXPÉRIENCE AERORISQ)
-- ============================================================

CREATE TABLE IF NOT EXISTS usoap_lecons_apprises (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id            uuid REFERENCES usoap_cycles(id) ON DELETE SET NULL,
  contribution_id     uuid UNIQUE REFERENCES usoap_contributions(id) ON DELETE SET NULL,
  cible_type          text,
  cible_id            uuid,
  cible_libelle       text,
  contexte            text,
  erreur_constatee    text,
  correction_appliquee text,
  regle_a_appliquer   text,
  origine             text NOT NULL DEFAULT 'correction_humaine'
                      CHECK (origine IN ('correction_humaine', 'import_oaci', 'suggestion')),
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usoap_lecons_cycle
  ON usoap_lecons_apprises (cycle_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_usoap_lecons_guard ON usoap_lecons_apprises;
CREATE TRIGGER trg_usoap_lecons_guard
  BEFORE UPDATE OR DELETE ON usoap_lecons_apprises
  FOR EACH ROW EXECUTE FUNCTION fn_usoap_append_only();

-- ============================================================
-- SECTION 55.4 — RLS DES CONTRIBUTIONS ET LEÇONS APPRISES
-- ============================================================

ALTER TABLE usoap_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE usoap_contribution_evenements ENABLE ROW LEVEL SECURITY;
ALTER TABLE usoap_lecons_apprises ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS usoap_contributions_select ON usoap_contributions;
CREATE POLICY usoap_contributions_select ON usoap_contributions
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_contributions_insert ON usoap_contributions;
CREATE POLICY usoap_contributions_insert ON usoap_contributions
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_contributions_update ON usoap_contributions;
CREATE POLICY usoap_contributions_update ON usoap_contributions
  FOR UPDATE TO authenticated
  USING (get_user_role() = 'admin')
  WITH CHECK (get_user_role() = 'admin');

DROP POLICY IF EXISTS usoap_contrib_evt_select ON usoap_contribution_evenements;
CREATE POLICY usoap_contrib_evt_select ON usoap_contribution_evenements
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_contrib_evt_insert ON usoap_contribution_evenements;
CREATE POLICY usoap_contrib_evt_insert ON usoap_contribution_evenements
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

DROP POLICY IF EXISTS usoap_lecons_select ON usoap_lecons_apprises;
CREATE POLICY usoap_lecons_select ON usoap_lecons_apprises
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin', 'inspector', 'dg_anacim'));

DROP POLICY IF EXISTS usoap_lecons_insert ON usoap_lecons_apprises;
CREATE POLICY usoap_lecons_insert ON usoap_lecons_apprises
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin', 'inspector'));

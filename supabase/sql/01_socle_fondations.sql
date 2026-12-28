-- ============================================================
-- SGDA V5 ? Sch?ma SQL : lot 01/08
-- Socle, fonctions/triggers IA, activation RLS et policies 1/3
-- Regroupe les anciennes parties : 01_socle_et_preamble, 02_fonctions_triggers_tables_ia, 03_rls_activation, 04_rls_policies_1
-- Idempotent ? ex?cuter les lots 01 ? 08 dans l'ordre dans Supabase SQL Editor.
-- ============================================================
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
-- SOURCE: ancienne partie supabase/sql/02_fonctions_triggers_tables_ia.sql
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
-- SOURCE: ancienne partie supabase/sql/03_rls_activation.sql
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
-- SOURCE: ancienne partie supabase/sql/04_rls_policies_1.sql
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
  -- Empreintes d'ingestion (Phase 0) : détection fiable des fichiers/contenus
  -- modifiés même à version inchangée, et invalidation des dérivés (extraits,
  -- items générés) sur changement réel de texte.
  ADD COLUMN IF NOT EXISTS fichier_empreinte        text,
  ADD COLUMN IF NOT EXISTS extraction_empreinte     text,
  ADD COLUMN IF NOT EXISTS extraits_empreinte       text,
  ADD COLUMN IF NOT EXISTS items_generes_empreinte  text,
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

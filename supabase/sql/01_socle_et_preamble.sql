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

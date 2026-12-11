-- ═══════════════════════════════════════════════════════════════════════
-- SGDA V5 — Migration 2026-12-10
-- Workflow événement (instruction / validation) + évaluation des enquêtes
-- À exécuter dans Supabase → SQL Editor. Idempotent (ADD COLUMN IF NOT EXISTS).
-- ═══════════════════════════════════════════════════════════════════════

-- 1) EVENEMENTS_SECURITE — champs du workflow d'instruction / validation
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
  ALTER TABLE evenements_securite ADD COLUMN IF NOT EXISTS declarant_nom text;
END $$;

-- 2) ENQUETES — évaluation de l'inspecteur responsable & retour à l'admin
DO $$ BEGIN
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evaluation_inspecteur text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS avis_inspecteur text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evaluation_statut varchar(20) DEFAULT 'en_attente';
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evalue_le timestamptz;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS evalue_par uuid;
END $$;

-- 2.b) ENQUETES — champs saisis à la création (perdus silencieusement avant
-- cette migration : date de début, criticité, contexte, impact, objectif).
DO $$ BEGIN
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS date_debut timestamptz;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS criticite varchar(20) DEFAULT 'moyenne';
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS contexte_securite text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS impact_securite text;
  ALTER TABLE enquetes ADD COLUMN IF NOT EXISTS objectif_strategique text;
END $$;

ALTER TABLE enquetes DROP CONSTRAINT IF EXISTS enquetes_criticite_check;
ALTER TABLE enquetes ADD CONSTRAINT enquetes_criticite_check
  CHECK (criticite IN ('basse', 'moyenne', 'haute', 'critique'));

UPDATE enquetes SET evaluation_statut = 'en_attente' WHERE evaluation_statut IS NULL;

ALTER TABLE enquetes DROP CONSTRAINT IF EXISTS enquetes_evaluation_statut_check;
ALTER TABLE enquetes ADD CONSTRAINT enquetes_evaluation_statut_check
  CHECK (evaluation_statut IN ('en_attente', 'retournee'));

-- 3) Vérification (optionnel) : les colonnes doivent apparaître.
-- SELECT column_name, data_type FROM information_schema.columns
-- WHERE table_name IN ('evenements_securite','enquetes')
--   AND column_name IN ('analyse_preliminaire','date_acceptation','validation_admin',
--                       'declarant_nom','evaluation_inspecteur','evaluation_statut')
-- ORDER BY table_name, column_name;

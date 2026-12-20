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

-- ============================================================
-- SGDA V5 ? Sch?ma SQL : lot 04/08
-- ?volutions m?tier, AMDEC/FTA et langage AERORISQ
-- Regroupe les anciennes parties : 11_evolutions_metier, 12_analyses_amdec_fta, 13_aerorisq_langage_suivi
-- Idempotent ? ex?cuter les lots 01 ? 08 dans l'ordre dans Supabase SQL Editor.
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
-- SOURCE: ancienne partie supabase/sql/12_analyses_amdec_fta.sql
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
-- SOURCE: ancienne partie supabase/sql/13_aerorisq_langage_suivi.sql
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
-- MODE FINALISATION WORD ONLYOFFICE (edition avancee du rapport)
-- ============================================================
-- DOCX de travail edites dans ONLYOFFICE : une ligne par version, le fichier
-- binaire vit dans le bucket prive `rapport-documents`. Aucune ecriture directe
-- navigateur : les routes API serveur utilisent service_role (jamais expose).

INSERT INTO storage.buckets (id, name, public)
VALUES ('rapport-documents', 'rapport-documents', false)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.rapport_documents_word (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  surveillance_id uuid NOT NULL REFERENCES public.surveillances(id) ON DELETE CASCADE,
  version         integer NOT NULL,
  storage_path    text NOT NULL,
  nom_fichier     text NOT NULL DEFAULT 'Rapport_surveillance.docx',
  taille_octets   bigint NOT NULL DEFAULT 0,
  sha256          text,
  auteur_id       text,
  auteur_nom      text,
  source          varchar(20) NOT NULL DEFAULT 'aerorisq',
  statut          varchar(20) NOT NULL DEFAULT 'brouillon',
  cle_onlyoffice  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rapport_documents_word_surv_version_unique UNIQUE (surveillance_id, version)
);

CREATE INDEX IF NOT EXISTS idx_rapport_documents_word_surv
  ON public.rapport_documents_word (surveillance_id, version DESC);

COMMENT ON TABLE public.rapport_documents_word IS 'Versions DOCX du rapport de surveillance (generees par AERORISQ ou editees dans ONLYOFFICE)';
COMMENT ON COLUMN public.rapport_documents_word.source IS 'aerorisq = genere par AERORISQ ; onlyoffice = sauvegarde callback ONLYOFFICE';
COMMENT ON COLUMN public.rapport_documents_word.sha256 IS 'Empreinte SHA-256 du fichier DOCX stocke (integrite et idempotence callback)';

ALTER TABLE public.rapport_documents_word ENABLE ROW LEVEL SECURITY;

-- Lecture seule pour les roles habilities (ecriture via service_role uniquement).
DROP POLICY IF EXISTS rapport_documents_word_select ON public.rapport_documents_word;
CREATE POLICY rapport_documents_word_select ON public.rapport_documents_word
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin','inspector','dg_anacim'));

GRANT SELECT ON public.rapport_documents_word TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rapport_documents_word TO service_role;

-- ============================================================
-- CONFORMITE CONTINUE PAR DOMAINE (surveillances)
-- ============================================================
-- Résumé de conformité par domaine calculé à la signature de la checklist
-- standard : { CODE: { total, termines, sa, ns, nv, na, progression, taux, score } }.
-- Utilisé par le moteur C3 (conformité glissante par domaine) et le profil.
ALTER TABLE public.surveillances
  ADD COLUMN IF NOT EXISTS conformite_domaines jsonb;

COMMENT ON COLUMN public.surveillances.conformite_domaines IS
  'Conformité par domaine calculée à la signature standard (SA/NS/NV/NA, progression, score 0-100)';

-- Conformité glissante persistée sur le profil (C3 + détail par domaine).
ALTER TABLE public.profils_risque
  ADD COLUMN IF NOT EXISTS conformite_continue jsonb;

COMMENT ON COLUMN public.profils_risque.conformite_continue IS
  'Conformité glissante : score C3 pondéré (5 dernières) et détail par domaine';

-- ============================================================
-- AUDIT DE CONFORMITE DES CHECKLISTS (Lot 4)
-- ============================================================
-- Propositions issues de l'audit deterministe des templates (temporalite
-- reglementaire, qualite des questions, directives SA/NS, couverture
-- documentaire). Aucun ecrasement automatique : chaque proposition est
-- examinee par l'inspecteur (acceptee / ajustee / refusee), puis appliquee a
-- une nouvelle version brouillon du template (l'ancienne est archivee).

CREATE TABLE IF NOT EXISTS public.checklist_audit_propositions (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposition_id             TEXT NOT NULL,
  empreinte                  TEXT NOT NULL,
  template_id                TEXT NOT NULL,
  template_type              TEXT,
  template_code              TEXT,
  item_id                    TEXT,
  item_numero                TEXT,
  champ                      TEXT NOT NULL,
  avant                      TEXT,
  apres                      TEXT,
  apres_ajuste               TEXT,
  type_proposition           TEXT NOT NULL,
  type_constat               TEXT,
  gravite                    TEXT NOT NULL DEFAULT 'moyenne'
                              CHECK (gravite IN ('critique','haute','moyenne','basse')),
  motif                      TEXT,
  source                     JSONB NOT NULL DEFAULT '{}'::jsonb,
  origine                    TEXT NOT NULL DEFAULT 'regle'
                              CHECK (origine IN ('regle','ia')),
  statut                     TEXT NOT NULL DEFAULT 'a_examiner'
                              CHECK (statut IN ('a_examiner','acceptee','ajustee','refusee','appliquee','obsolete')),
  date_reference             DATE,
  motif_decision             TEXT,
  decide_par                 UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  decide_par_nom             TEXT,
  decide_le                  TIMESTAMPTZ,
  version_template_appliquee TEXT,
  applique_par               TEXT,
  applique_le                TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_checklist_audit_proposition_empreinte UNIQUE (proposition_id, empreinte)
);

CREATE INDEX IF NOT EXISTS idx_checklist_audit_propositions_template
  ON public.checklist_audit_propositions (template_id, statut);
CREATE INDEX IF NOT EXISTS idx_checklist_audit_propositions_statut
  ON public.checklist_audit_propositions (statut, decide_le DESC);

COMMENT ON TABLE public.checklist_audit_propositions IS
  'Propositions et décisions d''audit des checklists (Lot 4) : traçabilité des acceptations, ajustements et refus';
COMMENT ON COLUMN public.checklist_audit_propositions.proposition_id IS
  'Identifiant stable de la proposition (template + item + champ + type + cible)';
COMMENT ON COLUMN public.checklist_audit_propositions.empreinte IS
  'Empreinte du contenu avant/après/motif : une décision mémorisée vaut pour cette empreinte précise';
COMMENT ON COLUMN public.checklist_audit_propositions.statut IS
  'a_examiner | acceptee | ajustee | refusee | appliquee | obsolete';

CREATE OR REPLACE FUNCTION update_checklist_audit_propositions_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_checklist_audit_propositions_updated_at ON public.checklist_audit_propositions;
CREATE TRIGGER trg_checklist_audit_propositions_updated_at
  BEFORE UPDATE ON public.checklist_audit_propositions
  FOR EACH ROW EXECUTE FUNCTION update_checklist_audit_propositions_updated_at();

ALTER TABLE public.checklist_audit_propositions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS checklist_audit_propositions_select ON public.checklist_audit_propositions;
CREATE POLICY checklist_audit_propositions_select ON public.checklist_audit_propositions
  FOR SELECT TO authenticated
  USING (get_user_role() IN ('admin','inspector','dg_anacim'));

DROP POLICY IF EXISTS checklist_audit_propositions_insert ON public.checklist_audit_propositions;
CREATE POLICY checklist_audit_propositions_insert ON public.checklist_audit_propositions
  FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('admin','inspector'));

DROP POLICY IF EXISTS checklist_audit_propositions_update ON public.checklist_audit_propositions;
CREATE POLICY checklist_audit_propositions_update ON public.checklist_audit_propositions
  FOR UPDATE TO authenticated
  USING (get_user_role() IN ('admin','inspector'))
  WITH CHECK (get_user_role() IN ('admin','inspector'));

GRANT SELECT, INSERT, UPDATE ON public.checklist_audit_propositions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.checklist_audit_propositions TO service_role;
